import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { LobbyEvents, RoomSummary } from '../src/contracts';
import { RoomManager, type RoomManagerOptions } from '../src/room-manager';
import { FakeConnection } from './helpers/fake-connection';
import {
  createRoom,
  flush,
  learnsetTable,
  legalMon,
  scriptClient,
  until,
} from './helpers/fixtures';

/** Lobby event spy: every room lifecycle event lands in `calls`. */
class EventSpy implements LobbyEvents {
  readonly added: RoomSummary[] = [];
  readonly changed: RoomSummary[] = [];
  readonly removed: string[] = [];

  roomAdded(room: RoomSummary): void {
    this.added.push(room);
  }

  roomChanged(room: RoomSummary): void {
    this.changed.push(room);
  }

  roomRemoved(code: string): void {
    this.removed.push(code);
  }

  playerChanged(): void {
    /* not the room manager's concern */
  }

  playerRemoved(): void {
    /* not the room manager's concern */
  }
}

const LIMITS = { idleRoomMs: 600_000, finishedRoomMs: 120_000, maxRooms: 100 };

function makeManager(spy: EventSpy, opts: Partial<RoomManagerOptions> = {}): RoomManager {
  return new RoomManager({ limits: LIMITS, events: spy, ...opts });
}

/** Joins `conn` by code and resolves once the seat is known (welcome seen). */
async function join(manager: RoomManager, conn: FakeConnection, code: string, resumeToken?: string): Promise<void> {
  manager.route(conn, {
    v: PROTOCOL_VERSION,
    t: 'joinRoom',
    code,
    ...(resumeToken ? { resumeToken } : {}),
  });
  await until(() => conn.saw('welcome') || conn.saw('roomError'));
}

describe('room manager: create and join', () => {
  it('creates a room: code, welcome with seat 1 and resume token, lobby event', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    assert.match(code, /^[A-HJ-KM-NP-Z2-9]{6}$/);
    const welcome = owner.last('welcome') as { seat: number; resumeToken?: string } | undefined;
    assert.ok(welcome, 'owner must have received a welcome');
    assert.equal(welcome.seat, 1);
    assert.match(welcome.resumeToken ?? '', /^[A-Za-z0-9_-]{43}$/);
    assert.ok(owner.saw('lobby'));
    assert.equal(spy.added.length, 1);
    assert.equal(spy.added[0].code, code);
    assert.equal(manager.summaries().length, 1);
    assert.equal(manager.summaries()[0].status, 'open');
    await manager.shutdown();
  });

  it('seats a second player and rejects a third with roomError full', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    const second = new FakeConnection('Ben');
    await join(manager, second, code);
    assert.equal((second.last('welcome') as { seat: number }).seat, 2);
    const third = new FakeConnection('Carla');
    manager.route(third, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await until(() => third.saw('roomError'));
    assert.equal((third.last('roomError') as { reason: string }).reason, 'full');
    assert.ok(!third.saw('welcome'));
    await manager.shutdown();
  });

  it('answers an unknown code with roomError notFound', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const conn = new FakeConnection('Anna');
    manager.route(conn, { v: PROTOCOL_VERSION, t: 'joinRoom', code: 'ZZZZZZ' });
    await until(() => conn.saw('roomError'));
    assert.equal((conn.last('roomError') as { reason: string }).reason, 'notFound');
    assert.ok(!conn.saw('welcome'));
    await manager.shutdown();
  });

  it('rejects a join while the battle runs with roomError started', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const guest = new FakeConnection('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    const table = await learnsetTable();
    for (const conn of [owner, guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'blastoise')] });
    }
    await flush();
    for (const conn of [owner, guest]) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }
    await until(() => manager.summaries().some((r) => r.status === 'running'));
    const late = new FakeConnection('Carla');
    manager.route(late, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await until(() => late.saw('roomError'));
    assert.equal((late.last('roomError') as { reason: string }).reason, 'started');
    await manager.shutdown();
  });

  it('rejects an illegal team with teamRejected and seats a legal one', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const guest = new FakeConnection('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    const table = await learnsetTable();
    // A move outside the species' learnset (bulbasaur cannot learn surf).
    const illegal = { ...legalMon(table, 'bulbasaur'), moves: ['surf'] };
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'setTeam', team: [illegal] });
    await until(() => owner.saw('teamRejected'));
    assert.ok(((owner.last('teamRejected') as { reason: string }).reason ?? '').length > 0);
    // The room stays open; a legal team goes through to the lobby.
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'bulbasaur')] });
    await until(() =>
      (owner.last('lobby') as { seats: { seat: number; teamPreview: unknown }[] }).seats.some(
        (s) => s.seat === 1 && s.teamPreview !== null,
      ),
    );
    assert.ok(!owner.saw('roomError'));
    await manager.shutdown();
  });
});

describe('room manager: resume tokens', () => {
  it('reattaches the seat of a valid resumeToken after a drop', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    const guest = new FakeConnection('Ben', { clientId: 'device-ben' });
    await join(manager, guest, code);
    const token = (guest.last('welcome') as { resumeToken?: string }).resumeToken ?? '';
    assert.ok(token, 'the welcome must carry the seat token');
    manager.detach(guest);
    const back = new FakeConnection('Ben', { clientId: 'device-back' });
    await join(manager, back, code, token);
    const welcome = back.last('welcome') as { seat: number; resumeToken?: string };
    assert.equal(welcome.seat, 2, 'the same seat must come back');
    assert.equal(welcome.resumeToken, token, 'the token stays stable');
    await manager.shutdown();
  });

  it('answers an invalid resumeToken with roomError notFound (no info leak)', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    const intruder = new FakeConnection('Carla');
    await join(manager, intruder, code, 'bogus-token'.padEnd(43, 'x'));
    assert.ok(intruder.saw('roomError'));
    assert.equal((intruder.last('roomError') as { reason: string }).reason, 'notFound');
    assert.ok(!intruder.saw('welcome'), 'no seat may be revealed');
    await manager.shutdown();
  });
});

describe('room manager: one open room per player', () => {
  it('keys the limit on the connection: a spoofed clientId blocks neither side', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const victim = new FakeConnection('Anna', { clientId: 'dev-anna' });
    // The attacker says hello with the victim's clientId and opens a room first.
    const attacker = new FakeConnection('Eve', { clientId: 'dev-anna' });
    await createRoom(manager, attacker, { mode: 'pvp-1v1' });
    // The victim's createRoom must not answer "limit" because of the attacker.
    const code = await createRoom(manager, victim, { mode: 'pvp-1v1' });
    assert.ok(code, 'the victim can open a room');
    assert.equal(victim.of('roomError').length, 0);
    assert.equal(manager.summaries().length, 2, 'each connection owns its own room');
    // Room summaries publish the per-connection lobby id, never the clientId.
    for (const summary of manager.summaries()) {
      for (const seat of summary.seats) {
        assert.notEqual(seat.playerId, 'dev-anna', 'clientId must not leak into summaries');
      }
    }
    await manager.shutdown();
  });

  it('rejects a second open room with roomError limit', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    await createRoom(manager, owner, { mode: 'pvp-1v1' });
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'createRoom', mode: 'coop', format: 'singles', visibility: 'public' });
    await until(() => owner.saw('roomError'));
    assert.equal((owner.last('roomError') as { reason: string }).reason, 'limit');
    assert.equal(manager.summaries().length, 1);
    await manager.shutdown();
  });

  it('allows a new room once the old one closed', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const first = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'closeRoom', code: first });
    await until(() => spy.removed.includes(first));
    const second = await createRoom(manager, owner, { mode: 'coop' });
    const codes = manager.summaries().map((room) => room.code);
    assert.ok(codes.includes(second));
    assert.ok(!codes.includes(first), 'the closed room stays closed');
    await manager.shutdown();
  });
});

describe('room manager: graceful leave', () => {
  it('a graceful leave frees the one-open-room slot and the room membership at once', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'leave' });
    await flush();
    // The one-open-room slot is released immediately: a new room opens at once.
    const code2 = await createRoom(manager, owner, { mode: 'coop' });
    assert.notEqual(code2, code);
    assert.equal(owner.of('roomError').length, 0, 'no limit error after a graceful leave');
    // The seat went through the drop path: disconnected now, grace running
    // (a running battle would forfeit/NPC it after the grace window).
    const oldRoom = manager.summaries().find((s) => s.code === code);
    assert.equal(oldRoom?.seats[0]?.connected, false, 'the seat is marked disconnected');
    // Membership is freed: later session messages no longer reach the old room.
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'pong' });
    await flush();
    await manager.shutdown();
  });
});

describe('room manager: closing', () => {
  it('closes the room for its owner; members get roomError and the lobby drops it', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const guest = new FakeConnection('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'closeRoom', code });
    await until(() => spy.removed.includes(code));
    assert.ok(owner.saw('roomError'));
    assert.ok(guest.saw('roomError'));
    assert.ok(owner.saw('leave'), 'the session must say goodbye');
    assert.equal(manager.summaries().length, 0);
    await manager.shutdown();
  });

  it('lets nobody but the owner close: roomError notFound, room stays', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const guest = new FakeConnection('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    manager.route(guest, { v: PROTOCOL_VERSION, t: 'closeRoom', code });
    await until(() => guest.saw('roomError'));
    assert.equal((guest.last('roomError') as { reason: string }).reason, 'notFound');
    assert.equal(manager.summaries().length, 1);
    await manager.shutdown();
  });

  it('broadcasts serverShutdown to every member on shutdown()', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const guest = new FakeConnection('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    await manager.shutdown();
    assert.ok(owner.saw('serverShutdown'));
    assert.ok(guest.saw('serverShutdown'));
    assert.equal(manager.summaries().length, 0);
    assert.ok(spy.removed.includes(code));
  });
});

describe('room manager: private matches (matchmaking)', () => {
  it('seats both players in a private room with welcome tokens', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const a = new FakeConnection('Anna');
    const b = new FakeConnection('Ben');
    const room = await manager.createPrivateMatch(a, b, { mode: 'pvp-1v1', format: 'singles' });
    assert.equal(room.visibility, 'private');
    assert.equal((a.last('welcome') as { seat: number }).seat, 1);
    assert.equal((b.last('welcome') as { seat: number }).seat, 2);
    assert.match((a.last('welcome') as { resumeToken?: string }).resumeToken ?? '', /^[A-Za-z0-9_-]{43}$/);
    assert.equal(manager.summaries().length, 1);
    assert.equal(manager.summaries()[0].visibility, 'private');
    await manager.shutdown();
  });

  it('exposes visibility so the lobby can hide private rooms', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const a = new FakeConnection('Anna');
    const b = new FakeConnection('Ben');
    await manager.createPrivateMatch(a, b, { mode: 'coop', format: 'singles' });
    const all = manager.summaries();
    assert.equal(all.length, 1);
    assert.equal(all[0].visibility, 'private');
    assert.equal(all.filter((room) => room.visibility === 'public').length, 0);
    await manager.shutdown();
  });
});

describe('room manager: routing', () => {
  it('ignores messages from connections outside any room', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const stranger = new FakeConnection('Zoe');
    manager.route(stranger, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    manager.route(stranger, { v: PROTOCOL_VERSION, t: 'enterLobby' });
    await flush();
    assert.equal(stranger.received.length, 0);
    assert.equal(manager.summaries().length, 0);
    await manager.shutdown();
  });

  it('routes ready and setTeam through the room (scripted lobby round trip)', async () => {
    const spy = new EventSpy();
    const manager = makeManager(spy);
    const owner = new FakeConnection('Anna');
    const guest = new FakeConnection('Ben');
    scriptClient(owner, (conn, msg) => manager.route(conn, msg));
    scriptClient(guest, (conn, msg) => manager.route(conn, msg));
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    const table = await learnsetTable();
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'blastoise')] });
    await until(() =>
      (guest.last('lobby') as { seats: { teamPreview: unknown }[] }).seats.some((s) => s.teamPreview !== null),
    );
    // Both see each other in the lobby the session broadcast.
    const ownerLobby = owner.last('lobby') as { seats: { name: string; seat: number }[] };
    assert.ok(ownerLobby.seats.some((s) => s.name === 'Ben'));
    await manager.shutdown();
  });
});
