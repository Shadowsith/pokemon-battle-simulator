import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import { DamageCalcService } from '../../src/app/core/services/damage-calc.service';
import { StatusService } from '../../src/app/core/services/status.service';
import { StatChangeService } from '../../src/app/core/services/stat-change.service';
import type { LobbyEvents } from '../src/contracts';
import { RoomManager, type RoomManagerOptions } from '../src/room-manager';
import { FakeConnection } from './helpers/fake-connection';
import { createRoom, learnsetTable, legalMon, scriptClient, until } from './helpers/fixtures';

const LIMITS = { idleRoomMs: 600_000, finishedRoomMs: 120_000, maxRooms: 100 };

class EventSpy implements LobbyEvents {
  readonly removed: string[] = [];
  roomAdded(): void {}
  roomChanged(): void {}
  roomRemoved(code: string): void {
    this.removed.push(code);
  }
  playerChanged(): void {}
  playerRemoved(): void {}
}

/** A manager with scripted clients wired to its router. */
function setup(opts: Partial<RoomManagerOptions> = {}) {
  const spy = new EventSpy();
  const manager = new RoomManager({ limits: LIMITS, events: spy, ...opts });
  const route = manager.route.bind(manager);
  const client = (name: string): FakeConnection => {
    const conn = new FakeConnection(name);
    scriptClient(conn, route);
    return conn;
  };
  return { manager, spy, client, route };
}

/** Two scripted players in a fresh room, both with a validated team. */
async function filledRoom(
  manager: RoomManager,
  client: (name: string) => FakeConnection,
  mode: 'pvp-1v1' | 'coop',
  species: [string, string],
) {
  const owner = client('Anna');
  const guest = client('Ben');
  const code = await createRoom(manager, owner, { mode });
  manager.route(guest, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
  await until(() => guest.saw('welcome'));
  const table = await learnsetTable();
  for (const [conn, id] of [
    [owner, species[0]],
    [guest, species[1]],
  ] as const) {
    manager.route(conn, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, id)] });
  }
  await until(() =>
    (owner.last('lobby') as { seats: { seat: number; teamPreview: unknown }[] }).seats.every(
      (s) => s.seat === 0 || s.teamPreview !== null,
    ),
  );
  return { owner, guest, code };
}

describe('a full seeded PvP battle through the room', () => {
  it('drives two scripted guests to a result', async () => {
    const { manager, spy, client } = setup();
    const { owner, guest } = await filledRoom(manager, client, 'pvp-1v1', ['blastoise', 'charizard']);
    for (const conn of [owner, guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }
    await until(() => manager.summaries().some((room) => room.status === 'running'), 20_000);
    const start = owner.last('start') as { config: { seed: string; mode: string } } | undefined;
    assert.ok(start, 'the owner must have received the start');
    assert.ok(start.config.seed.length > 0, 'the battle is seeded');
    assert.equal(start.config.mode, 'pvp-1v1');
    assert.ok(guest.saw('start'), 'both players got the start');
    await until(() => manager.summaries().some((room) => room.status === 'finished'), 20_000);
    assert.ok(owner.of('events').length > 0, 'the players saw the battle events');
    assert.ok(guest.of('events').length > 0);
    assert.ok(owner.of('request').length > 0, 'the players were asked to decide');
    const code = manager.summaries()[0].code;
    assert.ok(spy.removed.length === 0, 'the finished room waits out its cleanup window');
    void code;
    await manager.shutdown();
  });

  it('puts each guest on the engine side whose requests it gets (no mirrored own team)', async () => {
    const { manager, client } = setup();
    const { owner, guest } = await filledRoom(manager, client, 'pvp-1v1', ['blastoise', 'charizard']);
    for (const conn of [owner, guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }
    await until(() => owner.saw('request') && guest.saw('request'), 20_000);
    type Start = { config: { seats: { seat: number; side: string }[]; teams: Record<string, { moves: string[] }[]> } };
    type Req = { request: { kind: string; requests?: { slot: string }[]; slot?: string } };
    const sideOfRef = (ref: string) => (ref.startsWith('p') ? 'player' : 'opponent');
    const sides = new Set<string>();
    for (const conn of [owner, guest]) {
      const seat = (conn.last('welcome') as { seat: number }).seat;
      const start = conn.last('start') as Start;
      const mine = start.config.seats.find((s) => s.seat === seat);
      assert.ok(mine, `seat ${seat} is in its start config`);
      sides.add(mine.side);
      const foe = start.config.seats.find((s) => s.seat !== seat)!;
      assert.ok(start.config.teams[seat][0].moves.length > 0, 'the own team arrives whole');
      assert.deepEqual(start.config.teams[foe.seat][0].moves, [], "the foe's moves stay hidden");
      const req = (conn.of('request') as unknown as Req[])[0].request;
      const asked = sideOfRef(req.kind === 'commands' ? req.requests![0].slot : req.slot!);
      assert.equal(asked, mine.side, `seat ${seat} is asked for the side its start config names`);
    }
    assert.equal(sides.size, 2, 'the two guests stand on different sides');
    await manager.shutdown();
  });

  it('starts a rematch once both seats confirmed it', async () => {
    const { manager, client } = setup();
    const { owner, guest } = await filledRoom(manager, client, 'pvp-1v1', ['blastoise', 'charizard']);
    for (const conn of [owner, guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }
    await until(() => manager.summaries().some((room) => room.status === 'finished'), 20_000);
    assert.equal(owner.of('start').length, 1);
    for (const conn of [owner, guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'rematch', on: true });
    }
    await until(() => owner.of('start').length === 2, 20_000);
    assert.equal(manager.summaries()[0].status, 'running');
    await until(() => manager.summaries().some((room) => room.status === 'finished'), 20_000);
    const second = owner.of('start')[1] as { config: { seed: string } };
    assert.ok(second.config.seed.length > 0, 'the rematch is a fresh seeded battle');
    await manager.shutdown();
  });
});

describe('a coop battle against the server-rolled NPC', () => {
  it('runs both guests on one side through the SplitController to a result', async () => {
    const { manager, client } = setup();
    const { owner, guest } = await filledRoom(manager, client, 'coop', ['blastoise', 'charizard']);
    for (const conn of [owner, guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }
    await until(() => manager.summaries().some((room) => room.status === 'running'), 20_000);
    const start = owner.last('start') as { config: { mode: string; npc?: unknown; format: string } } | undefined;
    assert.ok(start, 'coop must start');
    assert.equal(start.config.mode, 'coop');
    assert.equal(start.config.format, 'doubles', 'coop always runs doubles');
    assert.ok(start.config.npc, 'the server rolled the NPC');
    await until(() => manager.summaries().some((room) => room.status === 'finished'), 30_000);
    assert.ok(owner.of('request').length > 0, 'both players were asked');
    assert.ok(guest.of('request').length > 0);
    await manager.shutdown();
  });
});

describe('engine errors end only their own room', () => {
  it('a throwing battle service kills room A while room B finishes', async () => {
    let armBoom = false;
    const goodDeps = () => ({
      calc: new DamageCalcService(),
      status: new StatusService(),
      statChange: new StatChangeService(),
    });
    // Any member access on the calc service explodes: the battle cannot even
    // build its state, exactly like a broken engine dependency would.
    const explodingCalc = new Proxy(
      {},
      { get(): never {
        throw new Error('boom');
      } },
    ) as unknown as DamageCalcService;
    const exploding = { calc: explodingCalc, status: new StatusService(), statChange: new StatChangeService() };
    const { manager, client } = setup({
      deps: () => (armBoom ? exploding : goodDeps()),
    });

    armBoom = true;
    const roomA = await filledRoom(manager, client, 'pvp-1v1', ['blastoise', 'charizard']);
    armBoom = false;
    const roomB = await filledRoom(manager, client, 'pvp-1v1', ['blastoise', 'charizard']);

    for (const conn of [roomA.owner, roomA.guest, roomB.owner, roomB.guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }

    await until(() => roomA.owner.saw('roomError') && roomA.guest.saw('roomError'), 20_000);
    await until(() => manager.summaries().some((room) => room.status === 'finished'), 30_000);
    const codes = manager.summaries().map((room) => room.code);
    assert.ok(!codes.includes(roomA.code), 'room A is gone');
    assert.ok(codes.includes(roomB.code), 'room B lives on');
    assert.ok(!roomB.owner.saw('roomError'), 'room B saw no error');
    assert.ok(roomB.owner.of('events').length > 0, 'room B played its battle');
    await manager.shutdown();
  });
});
