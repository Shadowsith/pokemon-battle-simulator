import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { LobbyEvents, RoomSummary } from '../src/contracts';
import { RoomManager } from '../src/room-manager';
import { FakeConnection } from './helpers/fake-connection';
import { flush, learnsetTable, legalMon, scriptClient } from './helpers/fixtures';

/**
 * Cleanup timers (plan online-server.md, W2-B AC) with `node:test` fake
 * timers: the rooms run on the injectable `SystemClock`, which resolves the
 * global timer functions at call time, so `mock.timers` controls them.
 */

const IDLE_ROOM_MS = 600_000;
const FINISHED_ROOM_MS = 120_000;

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

/**
 * Polls `predicate` by draining microtasks only — the battle engine is
 * headless (no real timers), so no clock tick is needed to finish one.
 */
async function settle(predicate: () => boolean, rounds = 200): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    if (predicate()) return;
    await flush(50);
  }
  throw new Error('settle: the room never reached the expected state');
}

describe('room cleanup with fake timers', () => {
  it('closes an idle waiting room after IDLE_ROOM_MS', async () => {
    await learnsetTable(); // real fs read before the clock freezes
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
    try {
      const spy = new EventSpy();
      const manager = new RoomManager({
        limits: { idleRoomMs: IDLE_ROOM_MS, finishedRoomMs: FINISHED_ROOM_MS, maxRooms: 100 },
        events: spy,
      });
      const owner = new FakeConnection('Anna');
      scriptClient(owner, manager.route.bind(manager)); // answers pings: the seat stays alive
      manager.route(owner, { v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'public' });
      await settle(() => manager.summaries().some((room) => room.status === 'open'));
      const code = (owner.last('roomCreated') as { code: string }).code;
      assert.equal(manager.summaries().length, 1);
      mock.timers.tick(IDLE_ROOM_MS - 1);
      assert.equal(manager.summaries().length, 1, 'a microsecond before the limit the room waits');
      mock.timers.tick(1);
      assert.equal(manager.summaries().length, 0, 'the idle room closed');
      assert.ok(owner.saw('roomError'), 'the waiting player is told the room is gone');
      assert.deepEqual(spy.removed, [code]);
      await manager.shutdown();
    } finally {
      mock.timers.reset();
    }
  });

  it('keeps a full waiting room and closes it only once it empties again', async () => {
    await learnsetTable();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
    try {
      const spy = new EventSpy();
      const manager = new RoomManager({
        limits: { idleRoomMs: IDLE_ROOM_MS, finishedRoomMs: FINISHED_ROOM_MS, maxRooms: 100 },
        events: spy,
      });
      const route = manager.route.bind(manager);
      const owner = new FakeConnection('Anna');
      const guest = new FakeConnection('Ben');
      scriptClient(owner, route);
      scriptClient(guest, route);
      manager.route(owner, { v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'public' });
      await settle(() => owner.saw('roomCreated'));
      const code = (owner.last('roomCreated') as { code: string }).code;
      manager.route(guest, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
      await settle(() => guest.saw('welcome'));
      mock.timers.tick(IDLE_ROOM_MS + 60_000);
      assert.equal(manager.summaries().length, 1, 'a full room is not idle');
      // Both sockets drop: the seats keep their reconnect grace (120 s), the
      // room waits meanwhile …
      manager.detach(owner);
      manager.detach(guest);
      mock.timers.tick(60_000);
      assert.equal(manager.summaries().length, 1, 'within the seats\' grace the room waits');
      // … and once the grace ran out the seats are released and the emptied
      // waiting room closes (it no longer waits out the idle window full).
      mock.timers.tick(70_000);
      assert.equal(manager.summaries().length, 0, 'the emptied room closed');
      await manager.shutdown();
    } finally {
      mock.timers.reset();
    }
  });

  it('closes a finished room after FINISHED_ROOM_MS', async () => {
    const table = await learnsetTable(); // real fs read before the clock freezes
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
    try {
      const spy = new EventSpy();
      const manager = new RoomManager({
        limits: { idleRoomMs: IDLE_ROOM_MS, finishedRoomMs: FINISHED_ROOM_MS, maxRooms: 100 },
        events: spy,
      });
      const route = manager.route.bind(manager);
      const owner = new FakeConnection('Anna');
      const guest = new FakeConnection('Ben');
      scriptClient(owner, route);
      scriptClient(guest, route);
      manager.route(owner, { v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'public' });
      await settle(() => owner.saw('roomCreated'));
      const code = (owner.last('roomCreated') as { code: string }).code;
      manager.route(guest, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
      await settle(() => guest.saw('welcome'));
      manager.route(owner, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'blastoise')] });
      manager.route(guest, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'charizard')] });
      await settle(() =>
        (owner.last('lobby') as { seats: { seat: number; teamPreview: unknown }[] }).seats.every(
          (s) => s.seat === 0 || s.teamPreview !== null,
        ),
      );
      manager.route(owner, { v: PROTOCOL_VERSION, t: 'ready', on: true });
      manager.route(guest, { v: PROTOCOL_VERSION, t: 'ready', on: true });
      await settle(() => manager.summaries().some((room: RoomSummary) => room.status === 'finished'), 400);
      mock.timers.tick(FINISHED_ROOM_MS - 1);
      assert.equal(manager.summaries().length, 1, 'the result screen has its window');
      mock.timers.tick(1);
      assert.equal(manager.summaries().length, 0, 'the finished room closed');
      assert.ok(owner.saw('roomError') && guest.saw('roomError'));
      await manager.shutdown();
    } finally {
      mock.timers.reset();
    }
  });
});
