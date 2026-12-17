/**
 * Lobby flows of a room that the live deployment got wrong (seen with test
 * clients against the server): a `ready` right behind `setTeam`, a guest
 * leaving a waiting room, joiners that were turned away, switching rooms and
 * the ids the room reports to the lobby.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { LobbyEvents, RoomSummary } from '../src/contracts';
import { RoomManager } from '../src/room-manager';
import { FakeConnection } from './helpers/fake-connection';
import { createRoom, learnsetTable, legalMon, scriptClient, until } from './helpers/fixtures';

class EventSpy implements LobbyEvents {
  readonly changed: RoomSummary[] = [];
  readonly removed: string[] = [];
  roomAdded(): void {}
  roomChanged(room: RoomSummary): void {
    this.changed.push(room);
  }
  roomRemoved(code: string): void {
    this.removed.push(code);
  }
  playerChanged(): void {}
  playerRemoved(): void {}
}

const LIMITS = { idleRoomMs: 600_000, finishedRoomMs: 120_000, maxRooms: 100 };

function setup() {
  const spy = new EventSpy();
  const manager = new RoomManager({ limits: LIMITS, events: spy });
  const route = manager.route.bind(manager);
  const client = (name: string) => {
    const conn = new FakeConnection(name);
    scriptClient(conn, route);
    return conn;
  };
  return { spy, manager, route, client };
}

async function join(manager: RoomManager, conn: FakeConnection, code: string): Promise<void> {
  const before = conn.received.length;
  manager.route(conn, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
  await until(() => conn.received.slice(before).some((m) => m.t === 'welcome' || m.t === 'roomError'));
}

function summaryOf(manager: RoomManager, code: string): RoomSummary | undefined {
  return manager.summaries().find((s) => s.code === code);
}

describe('room lobby: setTeam and ready in one burst', () => {
  it('starts the battle when both seats send setTeam and ready back to back (what the app does)', async () => {
    const { manager, client } = setup();
    const table = await learnsetTable();
    const owner = client('Anna');
    const guest = client('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    // No await in between: the strict validation of the team is still running
    // when `ready` arrives; storing the team must not unready the seat again.
    for (const [conn, species] of [
      [owner, 'blastoise'],
      [guest, 'charizard'],
    ] as const) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, species)] });
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }
    await until(() => owner.saw('start') && guest.saw('start'));
    assert.notEqual(summaryOf(manager, code)?.status, 'open', 'the room left the waiting state');
    await manager.shutdown();
  });

  it('puts the two PvP seats on opposite sides in the start config (the engine runs seat 1 as player)', async () => {
    const { manager, client } = setup();
    const table = await learnsetTable();
    const owner = client('Anna');
    const guest = client('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    for (const [conn, species] of [
      [owner, 'blastoise'],
      [guest, 'charizard'],
    ] as const) {
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, species)] });
      manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    }
    await until(() => owner.saw('start'));
    const start = owner.received.find((m) => m.t === 'start') as unknown as {
      config: { seats: { seat: number; side: string }[] };
    };
    const sides = Object.fromEntries(start.config.seats.map((s) => [s.seat, s.side]));
    assert.deepEqual(sides, { 1: 'player', 2: 'opponent' });
    await manager.shutdown();
  });
});

describe('room lobby: leaving a waiting room', () => {
  it('frees the guest seat at once: the room is no longer full, a newcomer and the guest can join', async () => {
    const { manager, route, client } = setup();
    const owner = client('Anna');
    const guest = client('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    assert.equal(summaryOf(manager, code)?.seatsTaken, 2);

    route(guest, { v: PROTOCOL_VERSION, t: 'leave' });
    const afterLeave = summaryOf(manager, code)!;
    assert.equal(afterLeave.seatsTaken, 1, 'the guest seat is free again');
    assert.deepEqual(afterLeave.seats.map((s) => s.name), ['Anna']);

    const newcomer = client('Carla');
    await join(manager, newcomer, code);
    assert.ok(!newcomer.saw('roomError'), 'the newcomer is not told the room is full');
    assert.equal((newcomer.last('welcome') as { seat: number }).seat, 2, 'the freed seat number is reused');

    // The guest that left can come back once a seat is free again.
    route(newcomer, { v: PROTOCOL_VERSION, t: 'leave' });
    await join(manager, guest, code);
    assert.equal(guest.of('roomError').length, 0, 'the guest may rejoin');
    assert.equal(summaryOf(manager, code)?.seatsTaken, 2);
    await manager.shutdown();
  });

  it('closes the waiting room once its last player left, and the lobby drops it', async () => {
    const { spy, manager, route, client } = setup();
    const owner = client('Anna');
    const guest = client('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    route(owner, { v: PROTOCOL_VERSION, t: 'leave' });
    assert.equal(summaryOf(manager, code)?.seatsTaken, 1, 'the owner seat is released');
    route(guest, { v: PROTOCOL_VERSION, t: 'leave' });
    assert.equal(summaryOf(manager, code), undefined, 'the empty room is gone');
    assert.ok(spy.removed.includes(code));
    await manager.shutdown();
  });

  it('voids the resume token of a released seat', async () => {
    const { manager, route, client } = setup();
    const owner = client('Anna');
    const guest = client('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    const token = (guest.last('welcome') as { resumeToken: string }).resumeToken;
    route(guest, { v: PROTOCOL_VERSION, t: 'leave' });
    const newcomer = client('Carla');
    await join(manager, newcomer, code);
    const thief = client('Ben');
    route(thief, { v: PROTOCOL_VERSION, t: 'joinRoom', code, resumeToken: token });
    await until(() => thief.saw('roomError') || thief.saw('welcome'));
    assert.ok(!thief.saw('welcome'), 'the old token does not take the newcomer\'s seat');
    assert.deepEqual(summaryOf(manager, code)?.seats.map((s) => s.name), ['Anna', 'Carla']);
    await manager.shutdown();
  });
});

describe('room lobby: switching rooms', () => {
  it('creating a room leaves the room the player sat in', async () => {
    const { manager, client } = setup();
    const owner = client('Anna');
    const guest = client('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    const own = await createRoom(manager, guest, { mode: 'pvp-1v1' });
    assert.notEqual(own, code);
    assert.equal(summaryOf(manager, code)?.seatsTaken, 1, 'the old room freed the seat');
    assert.equal(summaryOf(manager, own)?.seatsTaken, 1);
    await manager.shutdown();
  });
});

describe('room lobby: turned-away joiners', () => {
  it('a joiner refused as full gets no room traffic afterwards', async () => {
    const { manager, client } = setup();
    const owner = client('Anna');
    const guest = client('Ben');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    await join(manager, guest, code);
    const third = new FakeConnection('Carla');
    await join(manager, third, code);
    assert.equal((third.last('roomError') as { reason: string }).reason, 'full');
    const seen = third.received.length;
    const pings = owner.of('ping').length;
    manager.route(owner, { v: PROTOCOL_VERSION, t: 'ready', on: true }); // a lobby broadcast
    await until(() => owner.of('ping').length > pings); // and the next keepalive round
    assert.equal(third.received.length, seen, 'no lobby / ping / battle traffic for a refused joiner');
    await manager.shutdown();
  });
});

describe('room lobby: player ids', () => {
  it('reports the seats with the connection ids the lobby lists the players by', async () => {
    const { manager, client } = setup();
    const owner = client('Anna');
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    assert.equal(summaryOf(manager, code)?.seats[0]?.playerId, owner.id);
    await manager.shutdown();
  });
});

describe('room lobby: matchmaking while waiting in an own room', () => {
  it('a matched player gives up the waiting room instead of failing the match on every tick', async () => {
    const { spy, manager, client } = setup();
    const anna = client('Anna');
    const ben = client('Ben');
    const waiting = await createRoom(manager, anna, { mode: 'pvp-1v1' });
    const match = await manager.createPrivateMatch(anna, ben, { mode: 'pvp-1v1', format: 'singles' });
    assert.notEqual(match.code, waiting);
    assert.ok(spy.removed.includes(waiting), 'the emptied waiting room closed');
    assert.deepEqual(match.summary().seats.map((s) => s.name), ['Anna', 'Ben']);
    await manager.shutdown();
  });
});

describe('room lobby: a lobby rename reaches the seat', () => {
  it('seats a player renamed in the lobby (setProfile) under the new name and sprite, not the hello one', async () => {
    const { LobbyService } = await import('../src/lobby-service');
    const { ManualScheduler } = await import('./support/fakes');
    const { manager, client } = setup();
    const lobby = new LobbyService({}, new ManualScheduler());
    const owner = client('Anna');
    const guest = client('Red');
    try {
      lobby.addPlayer(guest);
      const renamed = lobby.setProfile(guest, 'Leaf', 'leaf-gen3');
      assert.ok(renamed.ok, 'the rename is accepted');
      const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
      await join(manager, guest, code);
      const seats = summaryOf(manager, code)?.seats ?? [];
      const names = seats.map((s) => s.name);
      assert.ok(names.includes('Leaf'), `the guest sits as Leaf (seats: ${names.join(', ')})`);
      assert.ok(!names.includes('Red'), 'no seat under the old name');
      assert.equal(seats.find((s) => s.name === 'Leaf')?.avatarId, 'leaf-gen3');
    } finally {
      lobby.dispose();
      await manager.shutdown();
    }
  });
});
