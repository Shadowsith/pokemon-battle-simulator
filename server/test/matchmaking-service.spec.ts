import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { BattleFormat } from '../../src/app/core/battle/battle-format';
import type { OnlineMode } from '../../src/app/core/multiplayer/protocol-online';
import type { TeamPokemon } from '../../src/app/core/models/team.model';
import type { TeamValidation } from '../../src/app/core/multiplayer/team-validation';
import type {
  LobbyDeltaMessage,
  MatchFoundMessage,
  QueueErrorMessage,
  QueueStatusMessage,
} from '../../src/app/core/multiplayer/protocol-online';
import type { Connection } from '../src/contracts';
import { MatchmakingService, MatchmakingOptions, QueueLobby } from '../src/matchmaking-service';
import { LobbyService } from '../src/lobby-service';
import {
  FakeConnection,
  FakeRoomFactory,
  ManualScheduler,
  drainMicrotasks,
} from './support/fakes';

/** A team the injected validator accepts (content is irrelevant here). */
const VALID_TEAM = [{ legal: true }];
/** A team the injected validator rejects, like an illegal moveset. */
const ILLEGAL_TEAM = [{ legal: false }];

/** The strict validator is injected; here it only knows the two teams above. */
async function fakeValidateTeam(team: unknown): Promise<TeamValidation> {
  if (Array.isArray(team) && (team as { legal?: boolean }[])[0]?.legal === true) {
    return { ok: true, team: [] as TeamPokemon[] };
  }
  return { ok: false, reason: 'Glurak kann Surfer nicht erlernen.', problems: [] };
}

/** Records what the matchmaking service tells the lobby. */
class LobbyRecorder implements QueueLobby {
  readonly statuses: { connId: string; status: string; search?: unknown }[] = [];
  readonly counts: { key: string; count: number }[] = [];

  setPlayerStatus(conn: Connection, status: 'searching' | 'lobby' | 'room', search?: unknown): void {
    this.statuses.push({ connId: conn.id, status, search });
  }

  setQueueCount(mode: OnlineMode, format: BattleFormat, count: number): void {
    this.counts.push({ key: `${mode}/${format}`, count });
  }

  playerOf(): { id: string; name: string; avatarId: string } | undefined {
    return undefined;
  }

  lastCount(key: string): number | undefined {
    const hits = this.counts.filter((entry) => entry.key === key);
    return hits[hits.length - 1]?.count;
  }

  lastStatus(connId: string): { status: string; search?: unknown } | undefined {
    const hits = this.statuses.filter((entry) => entry.connId === connId);
    return hits[hits.length - 1];
  }
}

interface TestKit {
  scheduler: ManualScheduler;
  rooms: FakeRoomFactory;
  lobby: LobbyRecorder;
  mm: MatchmakingService;
}

function setup(options: Partial<MatchmakingOptions> = {}): TestKit {
  const scheduler = new ManualScheduler();
  const rooms = new FakeRoomFactory();
  const lobby = new LobbyRecorder();
  const mm = new MatchmakingService(
    { rooms, lobby, validateTeam: fakeValidateTeam, scheduler },
    options,
  );
  return { scheduler, rooms, lobby, mm };
}

function joinRequest(mode: OnlineMode = 'pvp-1v1', format: BattleFormat = 'singles') {
  return { mode, format, team: VALID_TEAM as unknown };
}

const SINGLES = 'pvp-1v1/singles';

/** The lobby status of the given players, in argument order. */
function snapshotStatuses(lobby: LobbyService, ...conns: { id: string }[]): string[] {
  const players = lobby.snapshot().players;
  return conns.map((conn) => players.find((player) => player.id === conn.id)!.status);
}

describe('queue joins and validations', () => {
  it('FIFO: the oldest entries pair first, two pairs from four joiners', async () => {
    const { scheduler, rooms, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    const c = new FakeConnection({ name: 'C', clientId: 'c' });
    const d = new FakeConnection({ name: 'D', clientId: 'd' });

    await mm.join(a, joinRequest());
    await mm.join(b, joinRequest());
    await drainMicrotasks();
    await mm.join(c, joinRequest());
    await mm.join(d, joinRequest());
    await drainMicrotasks();
    await scheduler.advance(5_000);

    assert.equal(rooms.createdMatches.length, 2);
    assert.deepEqual([rooms.createdMatches[0]!.a.id, rooms.createdMatches[0]!.b.id], [a.id, b.id]);
    assert.deepEqual([rooms.createdMatches[1]!.a.id, rooms.createdMatches[1]!.b.id], [c.id, d.id]);
    mm.dispose();
  });

  it('never matches a player with itself (same connection); hard limits key on the connection, not the clientId', async () => {
    const { scheduler, rooms, mm } = setup();
    const tab1 = new FakeConnection({ name: 'Ash', clientId: 'device-1' });
    const tab2 = new FakeConnection({ name: 'Ash2', clientId: 'device-1' });

    await mm.join(tab1, joinRequest());
    assert.equal(tab1.lastOfType<QueueStatusMessage>('queueStatus').state, 'searching');
    // The same connection cannot queue twice.
    await mm.join(tab1, joinRequest());
    assert.equal(tab1.lastOfType<QueueErrorMessage>('queueError').reason, 'busy');
    // A second connection presenting the same clientId is a separate player:
    // not busy because of the first, and it must not block the first either.
    await mm.join(tab2, joinRequest());
    assert.equal(tab2.lastOfType<QueueStatusMessage>('queueStatus').state, 'searching');
    await scheduler.advance(10_000);
    // identity is per connection, so the two tabs are two players and may match
    assert.equal(rooms.createdMatches.length, 1);
    mm.dispose();
  });

  it('a spoofed clientId neither blocks the victim\'s queueJoin nor takes their live queue slot', async () => {
    const { scheduler, rooms, mm } = setup();
    const victim = new FakeConnection({ name: 'Ash', clientId: 'device-1' });
    const attacker = new FakeConnection({ name: 'Eve', clientId: 'device-1' }); // spoofed hello

    // The attacker queues first with the victim's clientId.
    await mm.join(attacker, joinRequest());
    assert.equal(attacker.lastOfType<QueueStatusMessage>('queueStatus').state, 'searching');
    // The victim's queueJoin is not blocked by the attacker's spoofed clientId.
    await mm.join(victim, joinRequest());
    assert.equal(victim.lastOfType<QueueStatusMessage>('queueStatus').state, 'searching');
    assert.equal(victim.ofType('queueError').length, 0, 'no busy error for the victim');
    // The attacker holds only their own connection's slot; the victim keeps theirs.
    await scheduler.advance(10_000);
    assert.equal(rooms.createdMatches.length, 1);
    const match = rooms.createdMatches[0]!;
    assert.deepEqual([match.a.id, match.b.id].sort(), [attacker.id, victim.id].sort());
    mm.dispose();
  });

  it('rejects an illegal team and unsupported modes', async () => {
    const { mm } = setup({ supportedModes: ['pvp-1v1'] });
    const conn = new FakeConnection({ clientId: 'a' });
    await mm.join(conn, { mode: 'pvp-1v1', format: 'singles', team: ILLEGAL_TEAM as unknown });
    const error = conn.lastOfType<QueueErrorMessage>('queueError');
    assert.equal(error.reason, 'team');
    assert.equal(error.details, 'Glurak kann Surfer nicht erlernen.');

    await mm.join(conn, joinRequest('coop'));
    assert.equal(conn.lastOfType<QueueErrorMessage>('queueError').reason, 'unsupportedMode');
    assert.equal(conn.ofType<QueueStatusMessage>('queueStatus').length, 0, 'a rejected join never searches');
    mm.dispose();
  });

  it('different mode / format never match; the match carries the right options', async () => {
    const { scheduler, rooms, mm } = setup();
    const a = new FakeConnection({ clientId: 'a' });
    const b = new FakeConnection({ clientId: 'b' });
    const c = new FakeConnection({ clientId: 'c' });
    await mm.join(a, joinRequest('pvp-1v1', 'singles'));
    await mm.join(b, joinRequest('coop', 'doubles'));
    await mm.join(c, joinRequest('pvp-1v1', 'doubles'));
    await scheduler.advance(10_000);
    assert.equal(rooms.createdMatches.length, 0, 'different queues never match');

    const d = new FakeConnection({ clientId: 'd' });
    await mm.join(d, joinRequest('pvp-1v1', 'singles'));
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 1);
    assert.deepEqual(rooms.createdMatches[0]!.opts, { mode: 'pvp-1v1', format: 'singles', teams: { a: [], b: [] } });
    assert.equal(rooms.createdMatches[0]!.a, a);
    assert.equal(rooms.createdMatches[0]!.b, d);
    mm.dispose();
  });

  it('queueLeave removes the entry and confirms idle', async () => {
    const { scheduler, lobby, mm } = setup();
    const a = new FakeConnection({ clientId: 'a' });
    await mm.join(a, joinRequest());
    assert.equal(lobby.lastCount(SINGLES), 1);
    mm.leave(a);
    assert.equal(a.lastOfType<QueueStatusMessage>('queueStatus').state, 'idle');
    assert.equal(lobby.lastCount(SINGLES), 0);
    assert.equal(lobby.lastStatus(a.id)!.status, 'lobby');
    assert.equal(lobby.lastStatus(a.id)!.search, undefined);

    // The player can search again afterwards.
    await scheduler.advance(2_000);
    await mm.join(a, joinRequest());
    assert.equal(a.lastOfType<QueueStatusMessage>('queueStatus').state, 'searching');
    mm.dispose();
  });
});

describe('matchFound and the countdown', () => {
  it('creates a private room and sends matchFound with a 5 s countdown', async () => {
    const scheduler = new ManualScheduler();
    const rooms = new FakeRoomFactory();
    const lobby = new LobbyService({}, scheduler);
    const mm = new MatchmakingService(
      { rooms, lobby, validateTeam: fakeValidateTeam, scheduler },
    );
    const a = new FakeConnection({ name: 'Ash', clientId: 'a' });
    const b = new FakeConnection({ name: 'Misty', clientId: 'b' });
    lobby.addPlayer(a);
    lobby.addPlayer(b);
    // A display-name change must be reflected in matchFound.
    lobby.setProfile(a, 'Ash_Ketchum', 'red');

    await mm.join(a, joinRequest());
    await mm.join(b, joinRequest());
    await drainMicrotasks();

    const foundA = a.lastOfType<MatchFoundMessage>('matchFound');
    assert.equal(foundA.roomCode, rooms.createdMatches[0]!.handle.code);
    assert.equal(foundA.startsInMs, 5_000);
    assert.equal(foundA.mode, 'pvp-1v1');
    assert.deepEqual(foundA.players, [
      { playerId: a.id, name: 'Ash_Ketchum', avatarId: 'red', side: 'player' },
      { playerId: b.id, name: 'Misty', avatarId: 'red', side: 'opponent' },
    ]);
    assert.deepEqual(b.lastOfType<MatchFoundMessage>('matchFound'), foundA, 'both players get the same matchFound');
    assert.equal(lobby.playerOf(a)!.status, 'room');
    assert.equal(lobby.playerOf(b)!.status, 'room');
    mm.dispose();
  });

  it('coop pairs pass mode coop and both sit on the player side', async () => {
    const { rooms, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    await mm.join(a, joinRequest('coop'));
    await mm.join(b, joinRequest('coop'));
    await drainMicrotasks();
    assert.deepEqual(rooms.createdMatches[0]!.opts, { mode: 'coop', format: 'singles', teams: { a: [], b: [] } });
    const players = a.lastOfType<MatchFoundMessage>('matchFound').players as { side: string }[];
    assert.ok(players.every((player) => player.side === 'player'));
    mm.dispose();
  });

  it('a drop during the countdown cancels the match and requeues the partner at the front', async () => {
    const { scheduler, rooms, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    await mm.join(a, joinRequest()); // waitingSince 0
    await mm.join(b, joinRequest()); // waitingSince 0 as well
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 1);

    await scheduler.advance(3_000); // inside the 5 s countdown
    mm.connectionClosed(a);
    assert.deepEqual(rooms.createdMatches[0]!.handle.closeReasons, ['match-cancelled']);

    const requeued = b.ofType<QueueStatusMessage>('queueStatus').find((status) => status.requeued === true);
    assert.ok(requeued, 'the surviving partner must get a requeued status');
    assert.equal(requeued!.state, 'searching');
    assert.equal(requeued!.waitingSince, 0, 'the original waiting time is kept');
    assert.equal(requeued!.searchingCount, 1);

    // The partner is at the front: a later joiner is the opponent.
    const c = new FakeConnection({ name: 'C', clientId: 'c' });
    await scheduler.advance(1_000);
    await mm.join(c, joinRequest());
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 2);
    assert.equal(rooms.createdMatches[1]!.a, b, 'the requeued player matches first');
    assert.equal(rooms.createdMatches[1]!.b, c);
    assert.equal(b.lastOfType<MatchFoundMessage>('matchFound').players[0]!.playerId, b.id);
    mm.dispose();
  });

  it('after the countdown a drop is the room\'s concern, not a cancellation', async () => {
    const { scheduler, rooms, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    await mm.join(a, joinRequest());
    await mm.join(b, joinRequest());
    await drainMicrotasks();
    await scheduler.advance(5_000); // countdown finished

    mm.connectionClosed(a);
    assert.deepEqual(rooms.createdMatches[0]!.handle.closeReasons, []);
    assert.equal(b.ofType<QueueStatusMessage>('queueStatus').filter((status) => status.requeued === true).length, 0);
    mm.dispose();
  });

  it('requeues both players when the private room cannot be created', async () => {
    const { scheduler, rooms, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    rooms.failNext = true;
    await mm.join(a, joinRequest());
    await mm.join(b, joinRequest());
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 0);
    for (const conn of [a, b]) {
      const requeued = conn.ofType<QueueStatusMessage>('queueStatus').find((status) => status.requeued === true);
      assert.ok(requeued, 'both players go back to the queue');
      assert.equal(requeued!.state, 'searching');
    }
    // The next tick matches them again (they are the only two waiting).
    await scheduler.advance(1_000);
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 1);
    assert.ok(a.ofType<MatchFoundMessage>('matchFound').length > 0);
    mm.dispose();
  });
});

describe('liveness, grace and waiting time', () => {
  it('skips entries whose connection has not pinged within the liveness window', async () => {
    const { scheduler, rooms, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    await mm.join(a, joinRequest()); // alive at t=0
    await scheduler.advance(12_000); // a's last ping is 12 s old now

    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    await mm.join(b, joinRequest()); // a is skipped: no match
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 0);

    mm.markAlive(a); // the gateway saw a pong
    await scheduler.advance(1_000); // tick: both alive -> match
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 1);
    assert.deepEqual([rooms.createdMatches[0]!.a.id, rooms.createdMatches[0]!.b.id].sort(), [a.id, b.id].sort());
    mm.dispose();
  });

  it('keeps the place for 30 s after a drop; the same clientId restores the waiting time', async () => {
    const { scheduler, lobby, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'device-1' });
    await mm.join(a, joinRequest()); // waitingSince 0
    await scheduler.advance(5_000);
    mm.connectionClosed(a);
    assert.equal(lobby.lastCount(SINGLES), 0, 'a dropped entry is not searchable');

    const a2 = new FakeConnection({ name: 'A', clientId: 'device-1' });
    await scheduler.advance(3_000); // t=8000, inside the grace window
    await mm.join(a2, joinRequest());
    const restored = a2.lastOfType<QueueStatusMessage>('queueStatus');
    assert.equal(restored.state, 'searching');
    assert.equal(restored.waitingSince, 0, 'the place and waiting time are kept');
    assert.equal(lobby.lastCount(SINGLES), 1);

    // Without a rejoin the entry is removed after the grace period.
    const x = new FakeConnection({ name: 'X', clientId: 'device-2' });
    await mm.join(x, joinRequest('coop')); // a different queue, cannot match a2
    mm.connectionClosed(x);
    await scheduler.advance(31_000); // t=39000; x's grace expired at t=38000
    assert.equal(lobby.lastCount('coop/singles'), 0);
    const x2 = new FakeConnection({ name: 'X', clientId: 'device-2' });
    await mm.join(x2, joinRequest('coop'));
    assert.equal(x2.lastOfType<QueueStatusMessage>('queueStatus').waitingSince, 39_000, 'a fresh entry waits from now');
    mm.dispose();
  });

  it('sends the 3 minute prompt and removes the entry at the 10 minute timeout', async () => {
    const { scheduler, lobby, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    await mm.join(a, joinRequest());

    await scheduler.advance(180_000); // t=180000: 3 minutes without a match
    const prompted = a.ofType<QueueStatusMessage>('queueStatus').find((status) => (status as { prompt?: boolean }).prompt === true);
    assert.ok(prompted, 'the 3 minute prompt must arrive');
    assert.equal(prompted!.state, 'searching');
    assert.equal(lobby.lastCount(SINGLES), 1, 'the search continues after the prompt');

    await scheduler.advance(420_000); // t=600000: 10 minutes total
    assert.equal(a.lastOfType<QueueStatusMessage>('queueStatus').state, 'timeout');
    assert.equal(lobby.lastCount(SINGLES), 0);
    assert.equal(lobby.lastStatus(a.id)!.status, 'lobby');

    // The player can queue again after the timeout.
    await mm.join(a, joinRequest());
    assert.equal(a.lastOfType<QueueStatusMessage>('queueStatus').state, 'searching');
    mm.dispose();
  });
});

describe('rematch avoidance', () => {
  it('rematches two just-played players only while nobody else waits', async () => {
    const { scheduler, rooms, mm } = setup();
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    await mm.join(a, joinRequest());
    await mm.join(b, joinRequest());
    await drainMicrotasks();
    await scheduler.advance(5_000); // match 1 (A vs B) countdown finished

    // Only the two of them re-queue: an immediate rematch is allowed.
    await mm.join(a, joinRequest());
    await mm.join(b, joinRequest());
    await drainMicrotasks();
    assert.equal(rooms.createdMatches.length, 2, 'alone in the queue they may rematch');
    assert.deepEqual([rooms.createdMatches[1]!.a.id, rooms.createdMatches[1]!.b.id].sort(), [a.id, b.id].sort());
    await scheduler.advance(5_000); // match 2 countdown finished (t=10000)

    // Stage three entries without instant matching (liveness pauses it):
    // a rejoins alive, b rejoins once a is stale, x once b is stale.
    await mm.join(a, joinRequest()); // t=10000, alive until t=20000
    await scheduler.advance(11_000); // t=21000: a is stale now
    await mm.join(b, joinRequest()); // b alive, no partner -> no match
    await scheduler.advance(11_000); // t=32000: b is stale now
    const x = new FakeConnection({ name: 'X', clientId: 'x' });
    await mm.join(x, joinRequest()); // x alive, a and b stale -> no match
    assert.equal(rooms.createdMatches.length, 2, 'no match while the old entries are stale');

    mm.markAlive(a);
    mm.markAlive(b);
    mm.markAlive(x);
    await scheduler.advance(1_000); // tick at t=33000: three alive entries
    await drainMicrotasks();

    // A and B just played each other and are the two oldest entries, but X
    // waits too: the queue must pair A with X instead of the immediate rematch.
    assert.equal(rooms.createdMatches.length, 3);
    const pair = [rooms.createdMatches[2]!.a.id, rooms.createdMatches[2]!.b.id].sort();
    assert.ok(pair.includes(a.id));
    assert.ok(pair.includes(x.id), 'the oldest entry pairs with the new player, not its last opponent');
    assert.ok(!pair.includes(b.id), 'no immediate rematch while someone else waits');
    mm.dispose();
  });
});

describe('lobby integration', () => {
  it('feeds queue counts and searching status into the lobby', async () => {
    const scheduler = new ManualScheduler();
    const rooms = new FakeRoomFactory();
    const lobby = new LobbyService({}, scheduler);
    const mm = new MatchmakingService({ rooms, lobby, validateTeam: fakeValidateTeam, scheduler });
    const a = new FakeConnection({ name: 'A', clientId: 'a' });
    const b = new FakeConnection({ name: 'B', clientId: 'b' });
    lobby.addPlayer(a);
    lobby.addPlayer(b);
    const observer = new FakeConnection();
    lobby.enterLobby(observer);

    await mm.join(a, joinRequest());
    assert.equal(lobby.snapshot().queueCounts[SINGLES], 1);
    await scheduler.advance(500);
    const delta = observer.lastOfType<LobbyDeltaMessage>('lobbyDelta');
    const published = [...(delta.playersAdded ?? []), ...(delta.playersUpdated ?? [])];
    assert.ok(
      published.some((player) => player.id === a.id && player.status === 'searching'),
      'the lobby publishes the searching status',
    );

    await mm.join(b, joinRequest());
    // The pair matches at once: the queue count is back to zero.
    await drainMicrotasks();
    assert.equal(lobby.snapshot().queueCounts[SINGLES] ?? 0, 0, 'matched players leave the queue');
    assert.deepEqual(
      snapshotStatuses(lobby, a, b),
      ['room', 'room'],
      'matched players show as in a room',
    );

    const snapshot = lobby.snapshot();
    assert.deepEqual(
      snapshot.players.filter((player) => player.status === 'searching').map((player) => player.name),
      [],
    );
    mm.dispose();
  });
});
