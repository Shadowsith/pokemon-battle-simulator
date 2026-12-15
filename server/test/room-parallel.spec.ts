import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { LobbyEvents } from '../src/contracts';
import { RoomManager } from '../src/room-manager';
import { FakeConnection } from './helpers/fake-connection';
import { flush, learnsetTable, scriptClient } from './helpers/fixtures';

/**
 * Fifty rooms in parallel (plan online-server.md, W2-B AC) on fake timers: the
 * wave's risk table calls out `HostSession`'s single-session assumptions, so
 * this proves one process runs many sessions, timers and codes side by side.
 */

const IDLE_ROOM_MS = 600_000;
const ROOMS = 50;

class EventSpy implements LobbyEvents {
  readonly added: string[] = [];
  readonly removed: string[] = [];
  roomAdded(room: { code: string }): void {
    this.added.push(room.code);
  }
  roomChanged(): void {}
  roomRemoved(code: string): void {
    this.removed.push(code);
  }
  playerChanged(): void {}
  playerRemoved(): void {}
}

describe('fifty rooms in parallel', () => {
  it('keeps every room independent: unique codes, own cleanup, no cross-talk', async () => {
    await learnsetTable(); // real fs read before the clock freezes
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
    try {
      const spy = new EventSpy();
      const manager = new RoomManager({
        limits: { idleRoomMs: IDLE_ROOM_MS, finishedRoomMs: 120_000, maxRooms: 100 },
        events: spy,
      });
      const route = manager.route.bind(manager);
      const owners = Array.from({ length: ROOMS }, (_, i) => new FakeConnection(`Owner${i}`));
      for (const owner of owners) scriptClient(owner, route); // live seats answer pings
      const codes: string[] = [];
      for (const owner of owners) {
        manager.route(owner, {
          v: PROTOCOL_VERSION,
          t: 'createRoom',
          mode: 'pvp-1v1',
          format: 'singles',
          visibility: 'public',
        });
        for (let i = 0; i < 50; i++) await Promise.resolve(); // the async creation chain
        const created = owner.last('roomCreated') as { code: string } | undefined;
        if (created) codes.push(created.code);
      }
      for (let i = 0; i < 200 && codes.length < ROOMS; i++) await flush(50);
      assert.equal(codes.length, ROOMS, 'every room was created');
      assert.equal(new Set(codes).size, ROOMS, 'all fifty codes are unique');
      assert.equal(manager.summaries().length, ROOMS);

      // Half the rooms find a second player.
      const joined = new Set<string>();
      for (const [index] of owners.entries()) {
        if (index % 2 !== 0) continue;
        const code = codes[index];
        const guest = new FakeConnection(`Guest${index}`);
        scriptClient(guest, route);
        manager.route(guest, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
        for (let i = 0; i < 200 && !guest.saw('welcome'); i++) await Promise.resolve();
        assert.ok(guest.saw('welcome'), `guest ${index} joined ${code}`);
        joined.add(code);
      }

      // A waiting room answers another join attempt with `full`.
      const fullCode = [...joined][0];
      const third = new FakeConnection('Latecomer');
      manager.route(third, { v: PROTOCOL_VERSION, t: 'joinRoom', code: fullCode });
      for (let i = 0; i < 100 && !third.saw('roomError'); i++) await Promise.resolve();
      assert.equal((third.last('roomError') as { reason: string } | undefined)?.reason, 'full');

      // Idle cleanup: only the rooms without a second player close.
      mock.timers.tick(IDLE_ROOM_MS);
      const survivors = new Set(manager.summaries().map((room) => room.code));
      assert.equal(survivors.size, ROOMS / 2, 'the joined rooms survive the idle window');
      for (const code of joined) assert.ok(survivors.has(code), `${code} must survive`);
      assert.equal(spy.removed.length, ROOMS / 2, 'the other half closed');
      for (const removed of spy.removed) assert.ok(!joined.has(removed), 'no joined room was cleaned up');
      await manager.shutdown();
    } finally {
      mock.timers.reset();
    }
  });
});
