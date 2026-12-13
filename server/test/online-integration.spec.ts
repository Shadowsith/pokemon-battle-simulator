/**
 * Online integration specs (plan online-server.md, W4-A / §5.4): a real
 * `createApp` on a free port and two client stacks built from the app's real
 * `ServerTransport` + `ClientSession` (Node 24's global WebSocket) —
 *
 * - a full seeded PvP battle to a result,
 * - determinism: the same seed and command sequence give the same event
 *   stream as a local `HostSession` over `LoopbackTransport` (plan §5.4),
 * - a mid-turn drop that rejoins with its `resumeToken` (same seat),
 * - coop: a dropped human's grace runs out and the NPC takes over.
 */

import { after, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { SessionInfo } from '../../src/app/core/multiplayer/transport';
import { ClientSession } from '../../src/app/core/multiplayer/client-session';
import { HostSession } from '../../src/app/core/multiplayer/session';
import { LoopbackNetwork, LoopbackTransport } from '../../src/app/core/multiplayer/loopback-transport';
import { BackgroundBattle } from '../../src/app/core/multiplayer/background-battle';
import { DamageCalcService } from '../../src/app/core/services/damage-calc.service';
import { StatusService } from '../../src/app/core/services/status.service';
import { StatChangeService } from '../../src/app/core/services/stat-change.service';
import type { BattleEvent, EngineConfig } from '../../src/app/core/battle/engine/events';
import {
  SPEC_APP_VERSION,
  closeOnlineApps,
  eventSignature,
  firstLegalAnswer,
  flush,
  learnsetTable,
  makeBattleRoom,
  roomOf,
  startOnlineApp,
  until,
  untilOutcome,
  untilRoom,
  type RecordedRequest,
} from './helpers/online-clients';

after(async () => {
  await closeOnlineApps();
});

// TEMPORARY DEBUG: log long timers with their creation site.
const origSetTimeout = globalThis.setTimeout.bind(globalThis);
(globalThis as { setTimeout: unknown }).setTimeout = ((fn: unknown, ms: unknown, ...args: unknown[]) => {
  const handle = origSetTimeout(fn as () => void, ms as number, ...args);
  if (typeof ms === 'number' && ms >= 1000) {
    console.error('LONGTIMER', ms, String(new Error().stack).split('\n').slice(2, 5).join(' // '));
  }
  return handle;
}) as unknown as typeof globalThis.setTimeout;

describe('online integration: createApp + two ServerTransport/ClientSession clients', () => {
  it('plays a full seeded PvP battle to a result', async () => {
    const { app, url } = await startOnlineApp();
    const { code, host, guest } = await makeBattleRoom(url);

    await until(() => host.startConfig !== null && guest.startConfig !== null, 15_000);
    assert.equal(host.seat, 1, 'the room owner sits on seat 1');
    assert.equal(guest.seat, 2, 'the joining player sits on seat 2');
    assert.ok(host.welcomes[0]!.resumeToken, 'the welcome carries a resumeToken');
    assert.ok(guest.welcomes[0]!.resumeToken, 'the guest welcome carries a resumeToken');
    const config = host.startConfig!;
    assert.ok(config.seed.length > 0, 'the battle is seeded');
    assert.equal(config.mode, 'pvp-1v1');
    assert.equal(guest.startConfig!.seed, config.seed, 'both seats saw the same seed');

    await untilRoom(app, code, 'finished', 60_000);
    await untilOutcome(host);
    await untilOutcome(guest);
    assert.ok(host.requests.length > 0, 'the host seat was asked to decide');
    assert.ok(guest.requests.length > 0, 'the guest seat was asked to decide');
    const hostResult = [...host.eventsBySeq.values()].find((event) => event.patch?.outcome != null)!;
    const guestResult = [...guest.eventsBySeq.values()].find((event) => event.patch?.outcome != null)!;
    assert.ok(hostResult != null && guestResult != null, 'both seats saw the result');
    await host.close();
    await guest.close();
  });

  it('gives the same event stream as a local HostSession over LoopbackTransport (same seed, same commands)', async () => {
    const { app, url } = await startOnlineApp();
    const { code, host: onlineHost, guest: onlineGuest } = await makeBattleRoom(url);
    await untilRoom(app, code, 'finished', 60_000);
    await untilOutcome(onlineHost);
    await untilOutcome(onlineGuest);

    const configHost = onlineHost.startConfig!;
    const configGuest = onlineGuest.startConfig!;
    assert.equal(configGuest.seed, configHost.seed, 'both seats saw the same seed');
    // Each seat's start config carries its own team whole; together they are
    // exactly what the engine saw on the server.
    assert.ok(configHost.teams[1]?.length === 1 && configGuest.teams[2]?.length === 1, 'both teams captured');

    // --- the same battle locally: HostSession over LoopbackTransport ---
    const table = await learnsetTable();
    const network = new LoopbackNetwork();
    const host = new HostSession({
      transport: new LoopbackTransport(network),
      role: 'host',
      name: 'Server',
      avatarId: 'red',
      appVersion: SPEC_APP_VERSION,
      sessionId: 'spec-local',
      mode: 'pvp-1v1',
      format: 'singles',
      maxSeats: 3,
      legalMoves: (speciesId) => Promise.resolve([...(table[speciesId] ?? [])]),
    });
    const info = await host.open();
    const localHostClient = new LocalSeatClient(network, info, 'Anna');
    const localGuestClient = new LocalSeatClient(network, info, 'Ben');
    await localHostClient.join();
    await localGuestClient.join();
    assert.equal(localHostClient.seat, 1);
    assert.equal(localGuestClient.seat, 2);
    localHostClient.sendTeam(configHost.teams[1]!);
    localGuestClient.sendTeam(configGuest.teams[2]!);
    await until(() => host.teamOf(1) !== null && host.teamOf(2) !== null, 5_000);
    host.begin();
    host.startBattle('main', [1, 2], {}, undefined);
    // The engine runs on the online start config: same seed, same teams.
    host.battle('main')!.config = {
      ...configHost,
      teams: { 1: configHost.teams[1]!, 2: configGuest.teams[2]! },
    };
    let runner: BackgroundBattle | null = null;
    let localBattleEnded = false;
    host.seatCommands$.subscribe(({ seat, msg }) => runner!.answer(seat, msg.requestId, msg.answer));
    runner = new BackgroundBattle(
      host.battle('main')!,
      1,
      2,
      { calc: new DamageCalcService(), status: new StatusService(), statChange: new StatChangeService() },
      (fromSeq, events) => host.sendEvents(fromSeq, events, 'main'),
      (seat, request) => host.sendRequest(seat, request, 'main'),
      () => {
        localBattleEnded = true;
      },
    );
    await until(() => localBattleEnded, 30_000);

    // Same seed + same first-legal command sequence → identical event streams
    // (event types and log keys; per-viewer filtered fields ignored).
    assert.deepEqual(localHostClient.signature(), onlineHost.signature());
    assert.deepEqual(localGuestClient.signature(), onlineGuest.signature());
    assert.equal(localHostClient.requests.length, onlineHost.requests.length, 'same request count for seat 1');
    assert.equal(localGuestClient.requests.length, onlineGuest.requests.length, 'same request count for seat 2');
    await host.close();
    await onlineHost.close();
    await onlineGuest.close();
  });

  it('rejoins a mid-turn drop with the resumeToken: same seat, battle finishes', async () => {
    const { app, url } = await startOnlineApp();
    let dropped = false;
    const { code, host, guest } = await makeBattleRoom(url, {
      guest: {
        name: 'Ben',
        onRequest: (client, msg) => {
          if (dropped) return false; // after the reattach: answer normally
          dropped = true;
          client.dropSocket(); // mid-turn drop while the request is open
          return true;
        },
      },
    });
    await until(() => host.requests.length > 0, 15_000);
    await until(
      () => roomOf(app, code)?.seats.find((s) => s.name === 'Ben')?.connected === false,
      5_000,
    );
    const seatBefore = guest.seat;
    await until(() => guest.welcomes.length >= 2, 15_000);
    assert.equal(guest.welcomes[1]!.seat, seatBefore, 'the reattached connection got the same seat');
    assert.ok(guest.sockets.length >= 2, 'the transport reconnected on a fresh socket');
    const requestsAfterDrop = guest.requests.length;
    await untilRoom(app, code, 'finished', 60_000);
    await untilOutcome(guest);
    assert.ok(guest.requests.length > requestsAfterDrop, 'the guest answered again after the rejoin');
    const guestSeqs = [...guest.eventsBySeq.keys()].sort((a, b) => a - b);
    const hostSeqs = [...host.eventsBySeq.keys()].sort((a, b) => a - b);
    assert.equal(guestSeqs.at(-1), hostSeqs.at(-1), 'the rejoined seat received the whole stream');
    const lastEvent = guest.eventsBySeq.get(guestSeqs.at(-1)!)!;
    assert.ok(lastEvent.patch?.outcome != null, 'the rejoined seat saw the result');

    await host.close();
    await guest.close();
  });

  it('coop: a dropped human is replaced by the NPC once the grace runs out, and the battle finishes', async () => {
    const { app, url } = await startOnlineApp();
    const { code, host, guest } = await makeBattleRoom(url, {
      mode: 'coop',
      guest: {
        name: 'Ben',
        onRequest: (client) => {
          client.dropForGood(); // the human never comes back
          return true;
        },
      },
    });
    await until(() => host.startConfig !== null, 15_000);
    assert.equal(host.startConfig!.mode, 'coop');
    await until(
      () => roomOf(app, code)?.seats.find((s) => s.name === 'Ben')?.connected === false,
      10_000,
    );

    // The web-guest grace (120 s) is not configurable (the room builds its
    // HostSession with the defaults), so the spec jumps the clock: freeze
    // `setTimeout`, fake `Date` 121 s ahead and let the real 2 s keepalive
    // interval fire — the watchdog then declares the seat lost with the
    // faked clock and the room hands the position to the NPC.
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    try {
      mock.timers.tick(121_000);
      await spinRealLoop(3_000); // real event-loop turns; the keepalive fires on real time
    } finally {
      mock.timers.reset();
    }
    await flush(25);

    await untilRoom(app, code, 'finished', 60_000);
    await untilOutcome(host);
    assert.equal(guest.welcomes.length, 1, 'the dropped seat never reattached');
    const lastEvent = [...host.eventsBySeq.values()].find((event) => event.patch?.outcome != null)!;
    assert.ok(lastEvent != null, 'the remaining player saw the result');
    await host.close();
    await guest.close();
  });
});

/** A seat of the local replay: a `ClientSession` over `LoopbackTransport` with the scripted first-legal policy. */
class LocalSeatClient {
  readonly session: ClientSession;
  readonly eventsBySeq = new Map<number, BattleEvent>();
  readonly requests: RecordedRequest[] = [];
  seat = -1;

  constructor(network: LoopbackNetwork, info: SessionInfo, name: string) {
    this.session = new ClientSession({
      transport: new LoopbackTransport(network),
      role: 'client',
      name,
      avatarId: 'red',
      appVersion: SPEC_APP_VERSION,
      target: info,
    });
    this.session.joined$.subscribe((welcome) => (this.seat = welcome.seat));
    this.session.events$.subscribe((msg) => {
      for (const event of msg.events) this.eventsBySeq.set(event.seq, event);
    });
    this.session.requests$.subscribe((msg) => {
      this.requests.push({ battle: msg.battle, request: msg.request });
      this.session.sendAnswer(msg.request.requestId, firstLegalAnswer(msg.request), msg.battle);
    });
  }

  join(): ReturnType<ClientSession['join']> {
    return this.session.join();
  }

  sendTeam(team: unknown): void {
    this.session.setTeam(team);
  }

  signature(): string[] {
    return [...this.eventsBySeq.keys()].sort((a, b) => a - b).map((seq) => eventSignature(this.eventsBySeq.get(seq)!));
  }
}

/** Spins the real event loop for `ms` without using timers (they are mocked). */
function spinRealLoop(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    (function spin() {
      if (performance.now() - start >= ms) return resolve();
      setImmediate(spin);
    })();
  });
}
