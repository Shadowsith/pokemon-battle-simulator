/**
 * End-to-end specs for the composed server (REVIEW-OS-W2-code C1/M2/M3,
 * REVIEW-OS-W2-security C1/M1): a real `createApp` on port 0, two `ws`
 * clients speaking MessagePack — room flow to a battle result, matchmaking
 * with auto-start after the `matchFound` countdown, drop + reattach with the
 * resumeToken mid-battle, and seat-hijack attempts.
 */

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { decode, encode } from '../../src/app/core/multiplayer/codec';
import { PROTOCOL_VERSION, type WelcomeMessage } from '../../src/app/core/multiplayer/protocol';
import type { MatchFoundMessage, RoomErrorMessage } from '../../src/app/core/multiplayer/protocol-online';
import { loadConfig } from '../src/config';
import { createApp, type App } from '../src/app';
import { createRootLogger, setRootLogger } from '../src/logger';
import { learnsetTable, legalMon, until } from './helpers/fixtures';

setRootLogger(createRootLogger({ level: 'error' }));

const apps: App[] = [];
after(async () => {
  while (apps.length > 0) await apps.pop()!.close();
});

async function startApp(options?: Parameters<typeof createApp>[1]): Promise<App> {
  const app = await createApp(loadConfig({ PORT: '0', LOG_LEVEL: 'error' }), options);
  apps.push(app);
  return app;
}

/** One ws test client that auto-answers pings and requests (first legal option). */
class AutoClient {
  readonly ws: WebSocket;
  readonly received: Record<string, unknown>[] = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data, isBinary) => {
      const payload =
        typeof data === 'string'
          ? data
          : data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : Array.isArray(data)
              ? Buffer.concat(data)
              : data;
      const decoded = decode(payload, isBinary ? 'msgpack' : 'json');
      if (!decoded.ok) return;
      const msg = decoded.value as Record<string, unknown>;
      this.received.push(msg);
      this.autoAnswer(msg);
    });
  }

  send(msg: unknown): void {
    this.ws.send(encode(msg, 'msgpack'), { binary: true });
  }

  hello(clientId: string, name: string): void {
    this.send({
      v: PROTOCOL_VERSION,
      t: 'hello',
      protocol: PROTOCOL_VERSION,
      appVersion: 'spec',
      name,
      avatarId: 'red',
      clientId,
    });
  }

  /** Pongs the host keepalive; answers requests with the first legal option. */
  private autoAnswer(msg: Record<string, unknown>): void {
    if (msg['t'] === 'ping') {
      this.send({ v: PROTOCOL_VERSION, t: 'pong' });
      return;
    }
    if (msg['t'] !== 'request') return;
    const request = msg['request'] as {
      kind: string;
      requestId: string;
      requests?: { moves: { moveId: string }[]; switches: number[] }[];
      options?: number[];
    };
    if (request.kind === 'commands') {
      const cmds = (request.requests ?? []).map((req) => {
        const move = req.moves[0];
        if (move) return { kind: 'move', moveId: move.moveId, target: null };
        return req.switches[0] === undefined ? null : { kind: 'switch', to: req.switches[0] };
      });
      this.send({
        v: PROTOCOL_VERSION,
        t: 'command',
        battle: msg['battle'],
        requestId: request.requestId,
        answer: { kind: 'commands', cmds },
      });
      return;
    }
    this.send({
      v: PROTOCOL_VERSION,
      t: 'command',
      battle: msg['battle'],
      requestId: request.requestId,
      answer: { kind: 'pick', partyIdx: request.options![0] },
    });
  }

  of(t: string): Record<string, unknown>[] {
    return this.received.filter((msg) => msg['t'] === t);
  }

  saw(t: string): boolean {
    return this.of(t).length > 0;
  }

  last<T>(t: string): T {
    const all = this.of(t);
    assert.ok(all.length > 0, `never received a ${t} message`);
    return all[all.length - 1] as T;
  }

  close(): void {
    this.ws.close();
  }
}

async function connect(url: string): Promise<AutoClient> {
  const client = new AutoClient(url);
  await new Promise<void>((resolve, reject) => {
    client.ws.once('open', () => resolve());
    client.ws.once('error', reject);
  });
  return client;
}

async function waitFor(client: AutoClient, t: string, timeoutMs = 15_000): Promise<void> {
  await until(() => client.saw(t), timeoutMs);
}

describe('e2e: composed server (createApp) over real WebSockets', () => {
  it('room flow: hello → enterLobby → createRoom / joinRoom → setTeam → ready → battle to a result', async () => {
    const app = await startApp();
    const url = `ws://127.0.0.1:${app.running.port}`;
    const table = await learnsetTable();

    const a = await connect(url);
    a.hello('dev-a', 'Anna');
    a.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await waitFor(a, 'lobbySnapshot');

    a.send({ v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'private' });
    await waitFor(a, 'roomCreated');
    const code = (a.last('roomCreated') as { code: string }).code;
    await waitFor(a, 'welcome');
    const welcomeA = a.last<WelcomeMessage>('welcome');
    assert.equal(welcomeA.seat, 1);
    assert.ok(welcomeA.resumeToken, 'welcome carries the resumeToken');

    const b = await connect(url);
    b.hello('dev-b', 'Ben');
    b.send({ v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await waitFor(b, 'welcome');
    assert.equal(b.last<WelcomeMessage>('welcome').seat, 2);

    a.send({ v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'blastoise')] });
    b.send({ v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'charizard')] });
    // A new team un-readies the seat: ready only once both teams are stored.
    await until(
      () =>
        (a.last('lobby') as { seats: { seat: number; teamPreview: unknown }[] } | undefined)?.seats !== undefined &&
        (a.last('lobby') as { seats: { seat: number; teamPreview: unknown }[] }).seats
          .filter((s) => s.seat > 0)
          .every((s) => s.teamPreview !== null),
      15_000,
    );
    a.send({ v: PROTOCOL_VERSION, t: 'ready', on: true });
    b.send({ v: PROTOCOL_VERSION, t: 'ready', on: true });
    await waitFor(a, 'start');
    await waitFor(b, 'start');

    // Scripted first-legal answers drive the battle to a result.
    await until(() => app.rooms.summaries().some((room) => room.status === 'finished'), 30_000);
    assert.ok(a.saw('events') && b.saw('events'), 'both players saw the battle events');
    a.close();
    b.close();
  });

  it('matchmaking: queueJoin → matchFound → the battle starts automatically after the countdown', async () => {
    const app = await startApp({ matchmaking: { countdownMs: 400, tickMs: 100, statusIntervalMs: 500 } });
    const url = `ws://127.0.0.1:${app.running.port}`;
    const table = await learnsetTable();

    const a = await connect(url);
    a.hello('dev-a', 'Anna');
    const b = await connect(url);
    b.hello('dev-b', 'Ben');
    a.send({ v: PROTOCOL_VERSION, t: 'queueJoin', mode: 'pvp-1v1', format: 'singles', team: [legalMon(table, 'blastoise')] });
    b.send({ v: PROTOCOL_VERSION, t: 'queueJoin', mode: 'pvp-1v1', format: 'singles', team: [legalMon(table, 'charizard')] });

    await waitFor(a, 'matchFound');
    await waitFor(b, 'matchFound');
    const found = a.last<MatchFoundMessage>('matchFound');
    assert.equal(b.last<MatchFoundMessage>('matchFound').roomCode, found.roomCode);
    assert.ok(found.roomCode.length === 6);
    assert.equal(found.npc, undefined, 'no npc in a pvp match');

    // No setTeam / ready from the clients: the handed-over teams auto-start.
    await waitFor(a, 'start', 10_000);
    await waitFor(b, 'start', 10_000);
    await until(
      () => app.rooms.summaries().some((room) => room.status === 'finished'),
      30_000,
    );
    a.close();
    b.close();
  });

  it('drop mid-battle → reconnect with the resumeToken → same seat', async () => {
    const app = await startApp();
    const url = `ws://127.0.0.1:${app.running.port}`;
    const table = await learnsetTable();

    const a = await connect(url);
    a.hello('dev-a', 'Anna');
    a.send({ v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'private' });
    await waitFor(a, 'roomCreated');
    const code = (a.last('roomCreated') as { code: string }).code;
    await waitFor(a, 'welcome');

    const b = await connect(url);
    b.hello('dev-b', 'Ben');
    b.send({ v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await waitFor(b, 'welcome');
    const tokenB = b.last<WelcomeMessage>('welcome').resumeToken!;
    const seatB = b.last<WelcomeMessage>('welcome').seat;

    a.send({ v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'blastoise')] });
    b.send({ v: PROTOCOL_VERSION, t: 'setTeam', team: [legalMon(table, 'charizard')] });
    await until(
      () =>
        (b.last('lobby') as { seats: { seat: number; teamPreview: unknown }[] } | undefined)?.seats
          ?.filter((s) => s.seat > 0)
          .every((s) => s.teamPreview !== null) ?? false,
      15_000,
    );
    a.send({ v: PROTOCOL_VERSION, t: 'ready', on: true });
    b.send({ v: PROTOCOL_VERSION, t: 'ready', on: true });
    await waitFor(b, 'start'); // the battle is running

    // b drops mid-battle; a new connection reattaches with the resumeToken.
    b.ws.close();
    await until(() => app.rooms.summaries()[0]?.seats.find((s) => s.name === 'Ben')?.connected === false, 15_000);

    const b2 = await connect(url);
    b2.hello('dev-b', 'Ben');
    b2.send({ v: PROTOCOL_VERSION, t: 'joinRoom', code, resumeToken: tokenB });
    await waitFor(b2, 'welcome');
    assert.equal(b2.last<WelcomeMessage>('welcome').seat, seatB, 'the reattached connection gets the same seat');
    a.close();
    b2.close();
  });

  it('hijack attempts get no seat: foreign clientId, and name+avatar of a dropped seat without token', async () => {
    const app = await startApp();
    const url = `ws://127.0.0.1:${app.running.port}`;

    const a = await connect(url);
    a.hello('dev-a', 'Anna');
    a.send({ v: PROTOCOL_VERSION, t: 'createRoom', mode: 'pvp-1v1', format: 'singles', visibility: 'private' });
    await waitFor(a, 'roomCreated');
    const code = (a.last('roomCreated') as { code: string }).code;
    await waitFor(a, 'welcome');
    const seatA = a.last<WelcomeMessage>('welcome').seat;

    // The victim's clientId is public (lobby lists, matchFound): presenting it
    // without a token must not reattach the victim's seat.
    const attacker = await connect(url);
    attacker.hello('dev-a', 'Eve'); // same clientId as the victim
    attacker.send({ v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await waitFor(attacker, 'welcome');
    assert.notEqual(attacker.last<WelcomeMessage>('welcome').seat, seatA, 'no seat hijack via clientId');

    // The owner drops; name+avatar alone must not re-admit anyone.
    a.ws.close();
    await until(() => app.rooms.summaries()[0]?.seats.find((s) => s.name === 'Anna')?.connected === false, 15_000);
    const thief = await connect(url);
    thief.hello('dev-eve', 'Anna'); // the victim's public name, no token
    thief.send({ v: PROTOCOL_VERSION, t: 'joinRoom', code });
    await waitFor(thief, 'roomError');
    assert.equal((thief.last('roomError') as RoomErrorMessage).reason, 'notFound');
    assert.ok(!thief.saw('welcome'), 'no welcome without a valid resumeToken');

    attacker.close();
    thief.close();
  });
});
