import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  LobbyDeltaMessage,
  LobbySnapshotMessage,
  OnlineMode,
} from '../../src/app/core/multiplayer/protocol-online';
import { LobbyService } from '../src/lobby-service';
import type { RoomSummary } from '../src/contracts';
import {
  FakeConnection,
  LobbyClientModel,
  ManualScheduler,
  makeSummary,
  mulberry32,
} from './support/fakes';

/** Applies everything a connection received, in order, into a model. */
function feed(model: LobbyClientModel, conn: FakeConnection): void {
  for (const msg of conn.sent) {
    const typed = msg as LobbySnapshotMessage | LobbyDeltaMessage;
    if (typed.t === 'lobbySnapshot') model.applySnapshot(typed);
    else if (typed.t === 'lobbyDelta') model.applyDelta(typed);
  }
}

/** The last snapshot a connection received, with its index in the inbox. */
function lastSnapshot(conn: FakeConnection): { snapshot: LobbySnapshotMessage; index: number } {
  let index = -1;
  let snapshot: LobbySnapshotMessage | undefined;
  conn.sent.forEach((msg, i) => {
    if ((msg as { t?: string }).t === 'lobbySnapshot') {
      index = i;
      snapshot = msg as LobbySnapshotMessage;
    }
  });
  assert.ok(snapshot !== undefined, 'no lobbySnapshot received');
  return { snapshot: snapshot!, index };
}

function assertModelMatchesSnapshot(model: LobbyClientModel, snapshot: LobbySnapshotMessage): void {
  assert.deepEqual(model.sortedPlayers(), [...snapshot.players].sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(model.sortedRooms(), [...snapshot.rooms].sort((a, b) => a.code.localeCompare(b.code)));
  assert.equal(model.lastRev, snapshot.rev);
}

/** Name pool for the property spec; some collide on purpose. */
const NAMES = ['Ash', 'Misty', 'Rocko', 'Gary', 'Аsh', 'Brock', 'Müller', 'Ida', 'Gast', 'Rot'];

describe('lobby property: deltas equal a fresh snapshot', () => {
  it('converges after 200 random operations', async () => {
    const rand = mulberry32(0x5eed);
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);

    const conns: FakeConnection[] = [];
    /** Connections whose client view is still continuous (not unsubscribed). */
    const subscribers = new Map<FakeConnection, LobbyClientModel>();
    let devCounter = 0;

    // Three clients subscribe before the first operation and stay subscribed
    // unless a random op removes or unsubscribes them.
    for (const _ of [0, 1, 2]) {
      void _;
      const conn = new FakeConnection();
      conns.push(conn);
      subscribers.set(conn, new LobbyClientModel());
      lobby.enterLobby(conn);
    }

    const pick = <T>(items: T[]): T => items[Math.floor(rand() * items.length)]!;
    const randomName = (): string => {
      const base = pick(NAMES);
      return rand() < 0.3 ? `${base} ${Math.floor(rand() * 90) + 10}` : base;
    };

    function nextRoomState(summary: RoomSummary): RoomSummary {
      if (summary.status === 'open' && rand() < 0.6) {
        return { ...summary, status: 'running' };
      }
      return { ...summary, seatsTaken: summary.seatsTaken === 1 ? 2 : 1 };
    }

    let roomSeq = 0;
    const liveRooms = new Map<string, RoomSummary>();

    for (let op = 0; op < 200; op++) {
      const roll = rand();
      if (roll < 0.18) {
        const conn = new FakeConnection({ name: randomName(), clientId: `dev-${++devCounter}` });
        conns.push(conn);
        lobby.addPlayer(conn);
      } else if (roll < 0.30 && conns.length > 4) {
        const index = Math.floor(rand() * conns.length);
        const [conn] = conns.splice(index, 1);
        lobby.removePlayer(conn!);
        subscribers.delete(conn!); // its view is stale by design now
      } else if (roll < 0.42) {
        const conn = pick(conns);
        void lobby.setProfile(conn, randomName(), rand() < 0.2 ? 'blue' : 'red');
      } else if (roll < 0.55) {
        const code = `R${++roomSeq}`;
        const summary = makeSummary({
          code,
          mode: rand() < 0.7 ? 'pvp-1v1' : 'coop',
          visibility: rand() < 0.2 ? 'private' : 'public',
          format: rand() < 0.5 ? 'singles' : 'doubles',
        });
        liveRooms.set(code, summary);
        lobby.roomAdded(summary);
      } else if (roll < 0.70 && liveRooms.size > 0) {
        const code = pick([...liveRooms.keys()]);
        const summary = nextRoomState(liveRooms.get(code)!);
        liveRooms.set(code, summary);
        lobby.roomChanged(summary);
      } else if (roll < 0.80 && liveRooms.size > 0) {
        const code = pick([...liveRooms.keys()]);
        liveRooms.delete(code);
        lobby.roomRemoved(code);
      } else if (roll < 0.90) {
        const conn = pick(conns);
        if (subscribers.has(conn)) {
          lobby.leaveLobby(conn);
          subscribers.delete(conn);
        } else {
          lobby.enterLobby(conn);
          subscribers.set(conn, new LobbyClientModel());
        }
      } else {
        const mode: OnlineMode = rand() < 0.5 ? 'pvp-1v1' : 'coop';
        lobby.setQueueCount(mode, rand() < 0.5 ? 'singles' : 'doubles', Math.floor(rand() * 5));
        lobby.setPlayerStatus(pick(conns), rand() < 0.5 ? 'searching' : 'room');
      }
      await scheduler.advance(Math.floor(rand() * 700));
    }
    await scheduler.advance(2_000);

    const snapshot = lobby.snapshot();
    for (const [conn, model] of subscribers) {
      feed(model, conn);
      assert.equal(model.gaps, 0, 'a continuously subscribed client must never see a rev gap');
      assertModelMatchesSnapshot(model, snapshot);
    }
    assert.ok(subscribers.size >= 3, 'the three initial clients should still be subscribed');
    lobby.dispose();
  });
});

describe('lobby rev gap resync (enterLobby again)', () => {
  it('a lost delta is a gap; a re-enter yields a fresh snapshot', async () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const client = new FakeConnection();
    lobby.enterLobby(client);

    lobby.addPlayer(new FakeConnection({ name: 'Misty' }));
    await scheduler.advance(500);
    let model = new LobbyClientModel();
    feed(model, client);
    assert.equal(model.gaps, 0);
    assert.equal(model.lastRev, 1);

    // A change whose delta goes missing for this client (rev 2), then another
    // change whose delta (rev 3) arrives: the client must detect the gap.
    const rocko = new FakeConnection({ name: 'Rocko' });
    lobby.addPlayer(rocko);
    await scheduler.advance(500);
    const inboxes = client.ofType<LobbyDeltaMessage>('lobbyDelta');
    const deltas = inboxes.slice(0, 1).concat(inboxes.slice(2)); // drop rev 2
    const gary = new FakeConnection({ name: 'Gary' });
    lobby.addPlayer(gary);
    await scheduler.advance(500);
    const delivered = deltas.concat([client.lastOfType<LobbyDeltaMessage>('lobbyDelta')]);
    assert.deepEqual(delivered.map((delta) => delta.rev), [1, 3]);

    model = new LobbyClientModel();
    model.applySnapshot(lastSnapshot(client).snapshot);
    for (const delta of delivered) model.applyDelta(delta);
    assert.equal(model.gaps, 1, 'the rev gap must be detected');

    // Resync path: the client sends enterLobby again and gets a fresh snapshot.
    const before = client.sent.length;
    lobby.enterLobby(client);
    assert.ok(client.sent.slice(before).some((msg) => (msg as { t?: string }).t === 'lobbySnapshot'));
    const resync = lastSnapshot(client);
    const resyncModel = new LobbyClientModel();
    for (const msg of client.sent.slice(resync.index)) {
      const typed = msg as LobbySnapshotMessage | LobbyDeltaMessage;
      if (typed.t === 'lobbySnapshot') resyncModel.applySnapshot(typed);
      else if (typed.t === 'lobbyDelta') resyncModel.applyDelta(typed);
    }
    assert.equal(resyncModel.gaps, 0, 'after the resync there is no gap');
    assert.equal(resyncModel.lastRev, 3);
    assert.ok(resyncModel.players.has(rocko.id), 'the resync snapshot covers the missed change');
    assert.ok(resyncModel.players.has(gary.id));

    // After the resync the deltas continue without a gap.
    const brock = new FakeConnection({ name: 'Brock' });
    lobby.addPlayer(brock);
    await scheduler.advance(500);
    const afterModel = new LobbyClientModel();
    for (const msg of client.sent.slice(resync.index)) {
      const typed = msg as LobbySnapshotMessage | LobbyDeltaMessage;
      if (typed.t === 'lobbySnapshot') afterModel.applySnapshot(typed);
      else if (typed.t === 'lobbyDelta') afterModel.applyDelta(typed);
    }
    assert.equal(afterModel.gaps, 0);
    assert.ok(afterModel.players.has(brock.id));
    assert.equal(afterModel.lastRev, 4);
    lobby.dispose();
  });
});

describe('lobby batching, caps and visibility', () => {
  it('batches one delta per flush interval, rev +1 per delta', async () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const client = new FakeConnection();
    lobby.enterLobby(client);
    await scheduler.advance(500); // flush the client's own entry first
    const baseRev = lobby.snapshot().rev;
    client.sent.length = 0;

    const misty = new FakeConnection({ name: 'Misty' });
    lobby.addPlayer(misty);
    lobby.addPlayer(new FakeConnection({ name: 'Rocko' }));
    lobby.setProfile(misty, 'Misty_X', 'blue'); // merges into the pending add
    await scheduler.advance(499);
    assert.equal(client.ofType<LobbyDeltaMessage>('lobbyDelta').length, 0, 'no delta before the flush interval');
    await scheduler.advance(1);
    const deltas = client.ofType<LobbyDeltaMessage>('lobbyDelta');
    assert.equal(deltas.length, 1, 'three ops inside one window coalesce into one delta');
    assert.equal(deltas[0]!.rev, baseRev + 1);
    assert.deepEqual(
      deltas[0]!.playersAdded!.map((player) => player.name),
      ['Misty_X', 'Rocko'],
    );
    assert.equal(deltas[0]!.playersUpdated, undefined, 'the profile change merged into the add');

    await scheduler.advance(1_000); // nothing pending -> no delta, no rev bump
    assert.equal(client.ofType<LobbyDeltaMessage>('lobbyDelta').length, 1);

    lobby.setProfile(misty, 'Misty_Y', 'red');
    await scheduler.advance(500);
    const updated = client.lastOfType<LobbyDeltaMessage>('lobbyDelta');
    assert.equal(updated.rev, baseRev + 2);
    assert.deepEqual(updated.playersUpdated!.map((player) => player.name), ['Misty_Y']);
    assert.equal(updated.playersAdded, undefined);

    lobby.addPlayer(new FakeConnection({ name: 'Gary' }));
    await scheduler.advance(500);
    const next = client.lastOfType<LobbyDeltaMessage>('lobbyDelta');
    assert.equal(next.rev, baseRev + 3);
    assert.deepEqual(next.playersAdded!.map((player) => player.name), ['Gary']);
    lobby.dispose();
  });

  it('hides private, unsupported and finished rooms everywhere', async () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const client = new FakeConnection();
    lobby.enterLobby(client);
    await scheduler.advance(500); // flush the client's own entry first
    client.sent.length = 0;

    lobby.roomAdded(makeSummary({ code: 'PRIV', visibility: 'private' }));
    lobby.roomAdded(makeSummary({ code: 'MG', mode: 'minigame' as unknown as OnlineMode }));
    await scheduler.advance(500);
    assert.equal(client.ofType<LobbyDeltaMessage>('lobbyDelta').length, 0, 'nothing listable changed');
    assert.deepEqual(lobby.snapshot().rooms, []);

    lobby.roomAdded(makeSummary({ code: 'OPEN1' }));
    lobby.roomAdded(makeSummary({ code: 'OPEN2' }));
    await scheduler.advance(500);
    const delta = client.lastOfType<LobbyDeltaMessage>('lobbyDelta');
    assert.deepEqual(delta.roomsAdded!.map((room) => room.code), ['OPEN1', 'OPEN2']);
    assert.deepEqual(delta.roomsAdded!.map((room) => room.state), ['waiting', 'waiting']);

    // A full room is 'full'; a running room carries participants and startedAt.
    lobby.roomChanged(makeSummary({ code: 'OPEN1', seatsTaken: 2 }));
    lobby.roomChanged(makeSummary({ code: 'OPEN2', status: 'running' }));
    await scheduler.advance(500);
    const updated = client.lastOfType<LobbyDeltaMessage>('lobbyDelta');
    assert.deepEqual(updated.roomsUpdated!.map((room) => [room.code, room.state]), [
      ['OPEN1', 'full'],
      ['OPEN2', 'running'],
    ]);
    const running = updated.roomsUpdated!.find((room) => room.code === 'OPEN2')!;
    assert.equal(running.participants!.length, 2);
    assert.equal(running.participants![0]!.side, 'player');
    assert.equal(running.participants![1]!.side, 'opponent');
    assert.equal(typeof running.startedAt, 'number');

    // Finished rooms disappear from the lists.
    lobby.roomChanged(makeSummary({ code: 'OPEN1', status: 'finished' }));
    await scheduler.advance(500);
    const removed = client.lastOfType<LobbyDeltaMessage>('lobbyDelta');
    assert.deepEqual(removed.roomsRemoved, ['OPEN1']);
    assert.ok(!lobby.snapshot().rooms.some((room) => room.code === 'OPEN1'));

    lobby.roomRemoved('OPEN2');
    await scheduler.advance(500);
    assert.deepEqual((client.lastOfType<LobbyDeltaMessage>('lobbyDelta')).roomsRemoved, ['OPEN2']);
    assert.deepEqual(lobby.snapshot().rooms, []);
    lobby.dispose();
  });

  it('caps players, newest open rooms and longest running rooms', async () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({ maxPlayers: 2, maxOpenRooms: 1, maxRunningRooms: 1 }, scheduler);
    for (const name of ['Ash', 'Misty', 'Rocko']) lobby.addPlayer(new FakeConnection({ name }));
    lobby.roomAdded(makeSummary({ code: 'OLD' }));
    await scheduler.advance(1);
    lobby.roomAdded(makeSummary({ code: 'NEW' }));
    await scheduler.advance(1);
    lobby.roomAdded(makeSummary({ code: 'RUN1' }));
    await scheduler.advance(1);
    lobby.roomAdded(makeSummary({ code: 'RUN2' }));
    await scheduler.advance(1);
    lobby.roomChanged(makeSummary({ code: 'RUN1', status: 'running' }));
    await scheduler.advance(1);
    lobby.roomChanged(makeSummary({ code: 'RUN2', status: 'running' }));

    const snapshot = lobby.snapshot();
    assert.equal(snapshot.players.length, 2);
    assert.deepEqual(snapshot.players.map((player) => player.name), ['Ash', 'Misty']);
    // Newest open room first, capped at one; longest running room, capped at one.
    assert.deepEqual(snapshot.rooms.map((room) => room.code), ['NEW', 'RUN1']);
    lobby.dispose();
  });

  it('lists coop participants on the player side', () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    lobby.roomAdded(makeSummary({ code: 'COOP', mode: 'coop', seatsTotal: 2, status: 'running' }));
    const room = lobby.snapshot().rooms.find((entry) => entry.code === 'COOP')!;
    assert.equal(room.mode, 'coop');
    assert.ok(room.participants!.every((participant) => participant.side === 'player'));
    lobby.dispose();
  });
});

describe('lobby profile and queue counts', () => {
  it('tells each subscriber its own player id in the snapshot', () => {
    const lobby = new LobbyService({}, new ManualScheduler());
    const ash = new FakeConnection({ name: 'Ash' });
    const misty = new FakeConnection({ name: 'Misty' });
    lobby.enterLobby(ash);
    lobby.enterLobby(misty);
    const snapshotOf = (conn: FakeConnection) =>
      conn.sent.find((msg) => (msg as { t?: string }).t === 'lobbySnapshot') as { selfId?: string };
    assert.equal(snapshotOf(ash).selfId, ash.id);
    assert.equal(snapshotOf(misty).selfId, misty.id);
  });

  it('uniquifies display names and validates profile changes', () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const ash = new FakeConnection({ name: 'Ash' });
    const clone = new FakeConnection({ name: 'Аsh' }); // Cyrillic А
    lobby.addPlayer(ash);
    lobby.addPlayer(clone);
    assert.equal(lobby.playerOf(ash)!.name, 'Ash');
    // The folded collision forces a suffix on the second player.
    assert.equal(lobby.playerOf(clone)!.name, 'Аsh 2');

    const invalid = lobby.setProfile(clone, 'x!', 'red');
    assert.ok(!invalid.ok && invalid.reason === 'name');
    const badAvatar = lobby.setProfile(clone, 'Misty', 'not-a-trainer');
    assert.ok(!badAvatar.ok && badAvatar.reason === 'avatar');
    const renamed = lobby.setProfile(clone, 'Misty', 'blue');
    assert.ok(renamed.ok && renamed.name === 'Misty' && renamed.avatarId === 'blue');
    // The connection's profile follows the rename: rooms seat the player
    // under it (a renamed guest must not fight under the hello's name).
    assert.equal(clone.profile.name, 'Misty');
    assert.equal(clone.profile.avatarId, 'blue');
    // A rejected rename leaves it untouched.
    lobby.setProfile(clone, 'x!', 'red');
    assert.equal(clone.profile.name, 'Misty');

    // An invalid hello name falls back to a unique guest name.
    const guest = new FakeConnection({ name: 'no' });
    lobby.addPlayer(guest);
    assert.equal(lobby.playerOf(guest)!.name, 'Gast');
    lobby.dispose();
  });

  it('lists an AI player with its model and keeps the (AI) marker on renames', () => {
    const lobby = new LobbyService({}, new ManualScheduler());
    // The gateway appends the marker to the profile name (ai hello).
    const agent = new FakeConnection({ name: 'Ahsoka (AI)', aiModel: 'Claude Opus 4.5' });
    lobby.addPlayer(agent);
    const listed = lobby.playerOf(agent)!;
    assert.equal(listed.name, 'Ahsoka (AI)');
    assert.deepEqual(listed.ai, { model: 'Claude Opus 4.5' });

    // A human with the same base name gets a suffix, never a duplicate row.
    const human = new FakeConnection({ name: 'Ahsoka' });
    lobby.addPlayer(human);
    assert.equal(lobby.playerOf(human)!.name, 'Ahsoka 2');
    assert.equal(lobby.playerOf(human)!.ai, undefined);

    // A rename of the AI player keeps the marker (the client sends the base).
    const renamed = lobby.setProfile(agent, 'Ahsoka Tano', 'red');
    assert.ok(renamed.ok && renamed.name === 'Ahsoka Tano (AI)');

    // … and a human asking for the marker is stripped back to a plain name.
    const faked = lobby.setProfile(human, 'Misty (AI)', 'red');
    assert.ok(faked.ok && faked.name === 'Misty');
    lobby.dispose();
  });

  it('publishes searching status and queue counts in the snapshot', () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const conn = new FakeConnection({ name: 'Ash' });
    lobby.addPlayer(conn);
    lobby.setPlayerStatus(conn, 'searching', { mode: 'pvp-1v1', format: 'singles', since: 42 });
    lobby.setQueueCount('pvp-1v1', 'singles', 3);
    lobby.setQueueCount('coop', 'doubles', 1);

    const snapshot = lobby.snapshot();
    assert.deepEqual(snapshot.queueCounts, { 'pvp-1v1/singles': 3, 'coop/doubles': 1 });
    const player = snapshot.players.find((entry) => entry.id === conn.id)!;
    assert.equal(player.status, 'searching');
    assert.deepEqual(player.search, { mode: 'pvp-1v1', format: 'singles', since: 42 });

    lobby.setQueueCount('pvp-1v1', 'singles', 0);
    lobby.setPlayerStatus(conn, 'lobby');
    const after = lobby.snapshot();
    assert.deepEqual(after.queueCounts, { 'coop/doubles': 1 });
    assert.equal(after.players.find((entry) => entry.id === conn.id)!.search, undefined);
    lobby.dispose();
  });

  it('leaveLobby stops the deltas but keeps the player listed', async () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const client = new FakeConnection({ name: 'Ash' });
    lobby.enterLobby(client);
    client.sent.length = 0;
    lobby.leaveLobby(client);

    lobby.addPlayer(new FakeConnection({ name: 'Misty' }));
    await scheduler.advance(1_000);
    assert.equal(client.ofType<LobbyDeltaMessage>('lobbyDelta').length, 0, 'unsubscribed clients get no deltas');
    assert.ok(lobby.snapshot().players.some((player) => player.name === 'Ash'));
    lobby.dispose();
  });
});

describe('lobby: two connections of one device', () => {
  it('a second tab with the same clientId does not remove or mute the first one', async () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const tabA = new FakeConnection({ name: 'Ash', clientId: 'dev-1' });
    const tabB = new FakeConnection({ name: 'Ash', clientId: 'dev-1' });
    lobby.enterLobby(tabA);
    lobby.enterLobby(tabB);
    const other = new FakeConnection({ name: 'Misty' });
    lobby.enterLobby(other);
    await scheduler.advance(500);
    const model = new LobbyClientModel();
    feed(model, tabA);
    assert.deepEqual(
      model.sortedPlayers().map((p) => p.id).sort(),
      [tabA.id, tabB.id, other.id].sort(),
      'tab A still lists everyone, itself included, and keeps receiving deltas',
    );
    lobby.dispose();
  });
});

describe('lobby: player status follows the rooms', () => {
  it('room while waiting, battle while fighting, lobby again once the room is gone', async () => {
    const scheduler = new ManualScheduler();
    const lobby = new LobbyService({}, scheduler);
    const anna = new FakeConnection({ name: 'Anna' });
    const ben = new FakeConnection({ name: 'Ben' });
    lobby.enterLobby(anna);
    lobby.enterLobby(ben);
    const seats = (connected = true): RoomSummary['seats'] => [
      { playerId: anna.id, name: 'Anna', avatarId: 'red', connected },
      { playerId: ben.id, name: 'Ben', avatarId: 'red', connected: true },
    ];
    const status = (conn: FakeConnection) => lobby.playerOf(conn)?.status;
    lobby.roomAdded({ ...makeSummary({ code: 'ROOM01', visibility: 'private' }), seats: seats().slice(0, 1) });
    assert.equal(status(anna), 'room');
    assert.equal(status(ben), 'lobby');
    lobby.roomChanged({ ...makeSummary({ code: 'ROOM01', visibility: 'private', seatsTaken: 2 }), seats: seats() });
    assert.equal(status(ben), 'room');
    lobby.roomChanged({ ...makeSummary({ code: 'ROOM01', visibility: 'private', seatsTaken: 2, status: 'running' }), seats: seats() });
    assert.equal(status(anna), 'battle');
    assert.equal(status(ben), 'battle');
    lobby.roomChanged({ ...makeSummary({ code: 'ROOM01', visibility: 'private', seatsTaken: 2, status: 'running' }), seats: seats(false) });
    assert.equal(status(anna), 'lobby', 'a seat that is no longer connected is back in the lobby');
    lobby.roomRemoved('ROOM01');
    assert.equal(status(ben), 'lobby');
    await scheduler.advance(500);
    const model = new LobbyClientModel();
    feed(model, anna);
    assert.ok(model.sortedPlayers().every((p) => p.status === 'lobby'), 'the deltas carried the status changes');
    lobby.dispose();
  });
});
