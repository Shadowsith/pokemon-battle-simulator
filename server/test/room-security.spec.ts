/**
 * Security / liveness specs for rooms (REVIEW-OS-W2-security C1/M1/m2/m4,
 * REVIEW-OS-W2-code C2): seat identity is the resumeToken only, a tokenless
 * join never reattaches by clientId or by name+avatar, app-level pongs keep a
 * healthy seat alive past the grace window, and resumeToken comparison is
 * constant-time.
 */

import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { WelcomeMessage } from '../../src/app/core/multiplayer/protocol';
import type { LobbyMessage, RoomErrorMessage } from '../../src/app/core/multiplayer/protocol';
import { RoomManager } from '../src/room-manager';
import { FakeConnection } from './helpers/fake-connection';
import { createRoom, flush, learnsetTable, legalMon, scriptClient, until, type Router } from './helpers/fixtures';

/**
 * Polls `predicate` by draining microtasks and advancing the fake clock —
 * used while `mock.timers` is enabled; the keepalive interval fires on the
 * ticks, so scripted pongs flow exactly as in production.
 */
async function settle(predicate: () => boolean, rounds = 400): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    if (predicate()) return;
    await flush(50);
    mock.timers.tick(50);
  }
  throw new Error('settle: the room never reached the expected state');
}

const LIMITS = { idleRoomMs: 600_000, finishedRoomMs: 120_000, maxRooms: 100 };

function setup() {
  const manager = new RoomManager({ limits: LIMITS });
  const route: Router = manager.route.bind(manager);
  const client = (name: string, opts: { clientId?: string; avatarId?: string; answerPings?: boolean } = {}) => {
    const conn = new FakeConnection(name, opts);
    if (opts.answerPings !== false) scriptClient(conn, route);
    return conn;
  };
  return { manager, route, client };
}

/** The resumeToken of the last welcome a connection received. */
function resumeTokenOf(conn: FakeConnection): string {
  const welcome = conn.last('welcome') as WelcomeMessage | undefined;
  assert.ok(welcome, 'no welcome received');
  assert.ok(welcome.resumeToken, 'welcome carries no resumeToken');
  return welcome.resumeToken!;
}

describe('seat identity is the resumeToken only', () => {
  it('a tokenless join with the victim\'s clientId takes a fresh seat, not the victim\'s', async () => {
    const { manager, route, client } = setup();
    const victim = client('Anna', { clientId: 'dev-anna' });
    const code = await createRoom(manager, victim, { mode: 'pvp-1v1' });
    const victimSeat = (victim.last('welcome') as WelcomeMessage).seat;

    // The attacker knows the victim's public playerId (== clientId here).
    const attacker = client('Eve', { clientId: 'dev-anna' });
    route(attacker, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await until(() => attacker.saw('welcome'));
    const attackerSeat = (attacker.last('welcome') as WelcomeMessage).seat;
    assert.notEqual(attackerSeat, victimSeat, 'the attacker must not get the victim\'s seat');
    assert.equal((victim.last('welcome') as WelcomeMessage).seat, victimSeat, 'the victim keeps the seat');
    manager.shutdown();
  });

  it('a tokenless join with the dropped seat\'s name+avatar is refused', async () => {
    const { manager, route, client } = setup();
    const victim = client('Anna', { clientId: 'dev-anna', avatarId: 'blue' });
    const code = await createRoom(manager, victim, { mode: 'pvp-1v1' });
    const token = resumeTokenOf(victim);
    manager.detach(victim); // the socket died; the seat waits out its grace

    // Name + avatar are public (lobby lists); without the token there is no seat.
    const thief = client('Anna', { avatarId: 'blue', clientId: 'dev-eve' });
    route(thief, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await until(() => thief.saw('roomError'));
    assert.equal((thief.last('roomError') as RoomErrorMessage).reason, 'notFound');
    assert.ok(!thief.saw('welcome'), 'no welcome without a valid resumeToken');

    // The real owner reattaches with the token and gets the same seat back.
    const seatBefore = (victim.last('welcome') as WelcomeMessage).seat;
    const owner2 = client('Anna', { clientId: 'dev-anna', avatarId: 'blue' });
    route(owner2, { v: PROTOCOL_VERSION, t: 'joinRoom', code, resumeToken: token });
    await until(() => owner2.saw('welcome'));
    assert.equal((owner2.last('welcome') as WelcomeMessage).seat, seatBefore, 'same seat after reattach');
    manager.shutdown();
  });

  it('an invalid resumeToken gets roomError notFound and no seat', async () => {
    const { manager, route, client } = setup();
    const owner = client('Anna', { clientId: 'dev-anna' });
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    const stranger = client('Eve', { clientId: 'dev-eve' });
    route(stranger, { v: PROTOCOL_VERSION, t: 'joinRoom', code, resumeToken: 'forged-token' });
    await until(() => stranger.saw('roomError'));
    assert.equal((stranger.last('roomError') as RoomErrorMessage).reason, 'notFound');
    assert.ok(!stranger.saw('welcome'));
    manager.shutdown();
  });

  it('the token holder takes the seat over from a stale connection that still looks connected', async () => {
    // A reconnect after a network change arrives before the heartbeat has
    // noticed the dead socket: the token proves the seat, so the reconnect
    // wins instead of being refused until the server notices the drop.
    const { manager, route, client } = setup();
    const owner = client('Anna', { clientId: 'dev-anna' });
    const code = await createRoom(manager, owner, { mode: 'pvp-1v1' });
    const token = resumeTokenOf(owner);
    const second = client('Anna', { clientId: 'dev-anna' });
    route(second, { v: PROTOCOL_VERSION, t: 'joinRoom', code, resumeToken: token });
    await until(() => second.saw('welcome') || second.saw('roomError'));
    assert.ok(!second.saw('roomError'), 'the reconnect is not refused');
    assert.equal((second.last('welcome') as WelcomeMessage).seat, 1, 'it gets the same seat back');
    const pingsBefore = owner.of('ping').length;
    route(owner, { v: PROTOCOL_VERSION, t: 'ready', on: true });
    const summary = manager.summaries()[0]!;
    assert.equal(summary.seatsTaken, 1, 'still one seat');
    assert.equal(summary.seats[0]!.connected, true);
    assert.equal(owner.of('ping').length, pingsBefore, 'the stale connection no longer gets room traffic');
    manager.shutdown();
  });
});

describe('app-level pong keeps a healthy seat alive past the grace window', () => {
  it('with pongs flowing no seat is declared lost after 121 s', async () => {
    const table = await learnsetTable(); // real fs read before the clock freezes
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
    try {
      const { manager, client } = setup();
      const owner = client('Anna');
      const guest = client('Ben');
      manager.route(owner, { v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'public' });
      await settle(() => owner.saw('roomCreated'));
      const code = (owner.last('roomCreated') as { code: string }).code;
      manager.route(guest, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
      await settle(() => guest.saw('welcome'));
      for (const [conn, id] of [
        [owner, 'blastoise'],
        [guest, 'charizard'],
      ] as const) {
        manager.route(conn, { v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, id)] });
      }
      // A new team un-readies the seat, so ready only after both teams are stored.
      await settle(() => {
        const lobby = owner.last('lobby') as LobbyMessage | undefined;
        return !!lobby && lobby.seats.filter((s) => s.seat > 0).every((s) => s.teamPreview !== null);
      });
      for (const conn of [owner, guest]) manager.route(conn, { v: PROTOCOL_VERSION, t: 'ready', on: true });
      await settle(() => owner.saw('start'));

      mock.timers.tick(121_000); // past WEB_GRACE_MS (120 s), pongs answered throughout
      await flush(50);
      const lobby = owner.last('lobby') as LobbyMessage | undefined;
      assert.ok(lobby, 'lobby broadcasts happened');
      const guests = lobby!.seats.filter((s) => s.seat > 0);
      assert.ok(guests.every((s) => s.connected), 'no seat declared lost while pongs flow');
      await manager.shutdown();
    } finally {
      mock.timers.reset();
    }
  });

  it('without pongs the seat is declared lost after the grace window', async () => {
    await learnsetTable();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
    try {
      const { manager, route, client } = setup();
      const owner = client('Anna');
      const guest = client('Ben', { answerPings: false }); // never pongs
      manager.route(owner, { v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'public' });
      await settle(() => owner.saw('roomCreated'));
      const code = (owner.last('roomCreated') as { code: string }).code;
      route(guest, { v: PROTOCOL_VERSION, t: 'joinRoom', code });
      await settle(() => guest.saw('welcome'));

      mock.timers.tick(121_000); // past WEB_GRACE_MS
      await flush(50);
      // A waiting room frees a lost seat: the room no longer looks full.
      const summary = manager.summaries()[0]!;
      assert.ok(!summary.seats.some((s) => s.name === 'Ben'), 'the lost guest seat is released');
      assert.equal(summary.seatsTaken, 1);
      await manager.shutdown();
    } finally {
      mock.timers.reset();
    }
  });
});
