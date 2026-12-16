import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { LobbyEvents, RoomSummary } from '../src/contracts';
import { RoomManager } from '../src/room-manager';
import { FakeConnection } from './helpers/fake-connection';
import { createRoom, learnsetTable, legalMon, scriptClient, until } from './helpers/fixtures';

const LIMITS = { idleRoomMs: 600_000, finishedRoomMs: 120_000, maxRooms: 100 };

class EventSpy implements LobbyEvents {
  readonly changed: RoomSummary[] = [];
  roomAdded(): void {}
  roomChanged(room: RoomSummary): void {
    this.changed.push(room);
  }
  roomRemoved(): void {}
  playerChanged(): void {}
  playerRemoved(): void {}
}

interface StartSeat {
  seat: number;
  side: 'player' | 'opponent';
  pos: number | null;
}

/** A manager with scripted clients wired to its router. */
function setup() {
  const spy = new EventSpy();
  const manager = new RoomManager({ limits: LIMITS, events: spy });
  const client = (name: string, scripted = true): FakeConnection => {
    const conn = new FakeConnection(name);
    if (scripted) scriptClient(conn, manager.route.bind(manager));
    return conn;
  };
  return { manager, spy, client };
}

/** Four players in a fresh 2 vs 2 room, each with a validated two-Pokémon team. */
async function fullRoom(manager: RoomManager, client: (name: string, scripted?: boolean) => FakeConnection, scripted = [true, true, true, true]) {
  const names = ['Anna', 'Ben', 'Cleo', 'Dan'];
  const players = names.map((n, i) => client(n, scripted[i]));
  const code = await createRoom(manager, players[0]!, { mode: 'pvp-2v2', format: 'singles' });
  for (const conn of players.slice(1)) {
    manager.route(conn, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await until(() => conn.saw('welcome'));
  }
  const table = await learnsetTable();
  const species = ['blastoise', 'charizard', 'venusaur', 'pikachu'];
  players.forEach((conn, i) => {
    manager.route(conn, {
      v: PROTOCOL_VERSION,
      t: 'setTeam',
      team: [legalMon(table, species[i]!), legalMon(table, species[(i + 1) % 4]!)],
    });
  });
  await until(() =>
    (players[0]!.last('lobby') as { seats: { seat: number; teamPreview: unknown }[] }).seats.every(
      (s) => s.seat === 0 || s.teamPreview !== null,
    ),
  );
  return { players, code };
}

describe('a 2 vs 2 room', () => {
  it('seats four players and refuses a fifth', async () => {
    const { manager, client } = setup();
    const { code } = await fullRoom(manager, client);
    const summary = manager.summaries()[0]!;
    assert.equal(summary.seatsTotal, 4);
    assert.equal(summary.seatsTaken, 4);
    assert.equal(summary.format, 'doubles', '2 vs 2 always runs doubles');
    const late = client('Eve');
    manager.route(late, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await until(() => late.saw('roomError'));
    assert.equal((late.last('roomError') as { reason: string }).reason, 'full');
    await manager.shutdown();
  });

  it('waits for all four before it starts', async () => {
    const { manager, client } = setup();
    const { players } = await fullRoom(manager, client);
    for (const conn of players.slice(0, 3)) manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(manager.summaries()[0]!.status, 'open', 'three ready players are not enough');
    manager.route(players[3]!, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    await until(() => manager.summaries()[0]!.status === 'running', 20_000);
    await manager.shutdown();
  });

  it('plays guests 1+2 against 3+4, each on their own position, to a result', async () => {
    const { manager, client } = setup();
    const { players } = await fullRoom(manager, client);
    for (const conn of players) manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    await until(() => manager.summaries()[0]!.status === 'running', 20_000);
    const start = players[0]!.last('start') as { config: { mode: string; format: string; seats: StartSeat[] } };
    assert.equal(start.config.mode, 'pvp-2v2');
    assert.equal(start.config.format, 'doubles');
    const seats = [...start.config.seats].sort((a, b) => a.seat - b.seat);
    assert.deepEqual(
      seats.map((s) => [s.seat, s.side, s.pos]),
      [
        [1, 'player', 0],
        [2, 'player', 1],
        [3, 'opponent', 0],
        [4, 'opponent', 1],
      ],
    );
    for (const conn of players) assert.ok(conn.saw('start'), 'every player got the start');
    await until(() => manager.summaries()[0]!.status === 'finished', 30_000);
    for (const conn of players) {
      assert.ok(conn.of('request').length > 0, `${conn.profile.name} was asked to decide`);
      assert.ok(conn.of('events').length > 0, `${conn.profile.name} saw the battle`);
    }
    await manager.shutdown();
  });

  it('ends the battle for the whole team when one player forfeits', async () => {
    const { manager, client } = setup();
    // Dan (seat 4) answers by hand: his first request is a forfeit.
    const { players } = await fullRoom(manager, client, [true, true, true, false]);
    const dan = players[3]!;
    dan.onServer = (msg) => {
      if (msg.t === 'ping') manager.route(dan, { v: PROTOCOL_VERSION, t: 'pong' });
      if (msg.t !== 'request') return;
      manager.route(dan, {
        v: PROTOCOL_VERSION,
        t: 'command',
        battle: msg.battle,
        requestId: msg.request.requestId,
        answer: { kind: 'forfeit' },
      });
    };
    for (const conn of players) manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    await until(() => manager.summaries()[0]!.status === 'finished', 20_000);
    const patches = players[0]!
      .of('events')
      .flatMap((m) => (m as { events: { patch?: { log?: { key?: string; params?: Record<string, unknown> }; outcome?: string } }[] }).events)
      .map((e) => e.patch)
      .filter((p) => p !== undefined);
    const forfeit = patches.find((p) => p!.log?.key === 'battle.log.forfeitBy');
    assert.ok(forfeit, 'the forfeit is told by name');
    assert.equal(forfeit!.log!.params?.['name'], 'Dan');
    assert.ok(patches.some((p) => p!.outcome === 'win'), 'Anna and Ben (player side) win');
    await manager.shutdown();
  });
});
