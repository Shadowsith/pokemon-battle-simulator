import { firstValueFrom } from 'rxjs';
import { encode as wireEncode, decode as wireDecode } from './codec';
import { decodeMessage, encodeMessage, PROTOCOL_VERSION } from './protocol';
import type { OnlineHostMessage } from './protocol-online';
import type { WelcomeMessage } from './protocol';
import { MemoryTokenStorage, ResumeTokenStore } from './resume-token-store';
import {
  ClockOffset,
  HOST_PEER,
  ServerTransport,
  ServerTransportView,
  type ServerConnectionState,
  type ServerTransportOptions,
} from './server-transport';

/**
 * `ServerTransport` against a fake WebSocket and a manual scheduler: the
 * hello handshake, the wire codec (json + msgpack), the room request mapping
 * (createRoom / joinRoom with the stored resumeToken), the cached-welcome
 * delivery for a session that joins late, reconnection with exponential
 * backoff and crypto jitter, the give-up and the outdated reject, and the
 * message split (session messages vs the typed `online$` stream).
 */

/** A controllable stand-in for the browser WebSocket (text and binary frames). */
class FakeSocket {
  readyState: number = WebSocket.CONNECTING;
  binaryType = '';
  readonly sent: (string | Uint8Array)[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  /** Fail the socket before it ever opened (a server that is down). */
  failNow = false;

  constructor(readonly url: string) {
    queueMicrotask(() => {
      if (this.failNow) this.fail();
      else this.open();
    });
  }

  open(): void {
    this.readyState = WebSocket.OPEN;
    this.onopen?.();
  }

  fail(): void {
    this.readyState = WebSocket.CLOSED;
    this.onerror?.();
    this.onclose?.();
  }

  /** The network dropped an established connection. */
  drop(): void {
    this.readyState = WebSocket.CLOSED;
    this.onclose?.();
  }

  send(data: string | Uint8Array): void {
    this.sent.push(typeof data === 'string' ? data : new Uint8Array(data));
  }

  close(): void {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.onclose?.();
  }

  /** The server side: deliver one message in the transport's wire format. */
  receive(msg: Record<string, unknown>, format: 'json' | 'msgpack'): void {
    if (format === 'json') {
      this.onmessage?.({ data: JSON.stringify(msg) });
      return;
    }
    const bytes = wireEncode(msg, 'msgpack');
    const buf = new ArrayBuffer(bytes.length);
    new Uint8Array(buf).set(bytes);
    this.onmessage?.({ data: buf });
  }
}

/** One-shot timer queue the specs drive by hand (delays recorded for assertions). */
class ManualScheduler {
  readonly delays: number[] = [];

  private readonly entries: { fn: () => void; done: boolean }[] = [];

  schedule(delayMs: number, fn: () => void): () => void {
    this.delays.push(delayMs);
    const entry = { fn, done: false };
    this.entries.push(entry);
    return () => {
      entry.done = true;
      const index = this.entries.indexOf(entry);
      if (index >= 0) this.entries.splice(index, 1);
    };
  }

  /** Runs the oldest pending, uncancelled timer (the reconnect attempt). */
  runNext(): void {
    const entry = this.entries.shift();
    if (entry && !entry.done) entry.fn();
  }

  get pending(): number {
    return this.entries.length;
  }
}

interface Harness {
  transport: ServerTransport;
  sockets: FakeSocket[];
  scheduler: ManualScheduler;
  tokens: ResumeTokenStore;
  states: ServerConnectionState[];
  reconnected: number;
  format: 'json' | 'msgpack';
  /** Decoded objects of every socket's outbound frames, in order. */
  sentAll(): Record<string, unknown>[];
  sentOf(socket: FakeSocket): Record<string, unknown>[];
  reply(msg: Record<string, unknown>): void;
}

function makeHarness(
  format: 'json' | 'msgpack' = 'json',
  failNow = false,
  random: () => number = () => 0
): Harness {
  const sockets: FakeSocket[] = [];
  const scheduler = new ManualScheduler();
  const tokens = new ResumeTokenStore(new MemoryTokenStorage());
  const states: ServerConnectionState[] = [];
  let reconnected = 0;
  const options: ServerTransportOptions = {
    url: 'ws://test:8787',
    wireFormat: format,
    appVersion: '0.0.0',
    name: 'Rot',
    avatarId: 'red',
    tokens,
    openSocket: (url: string) => {
      const socket = new FakeSocket(url);
      socket.failNow = failNow;
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    schedule: (delayMs, fn) => scheduler.schedule(delayMs, fn),
    random,
    onState: (state) => states.push(state),
    onReconnected: () => reconnected++,
  };
  const decodeSent = (socket: FakeSocket): Record<string, unknown>[] =>
    socket.sent.map((frame) => {
      const decoded = wireDecode(typeof frame === 'string' ? frame : frame, format);
      expect(decoded.ok).toBe(true);
      return (decoded as { ok: true; value: Record<string, unknown> }).value;
    });
  return {
    transport: new ServerTransport(options),
    sockets,
    scheduler,
    tokens,
    states,
    get reconnected() {
      return reconnected;
    },
    format,
    sentAll: () => sockets.flatMap(decodeSent),
    sentOf: decodeSent,
    reply: (msg: Record<string, unknown>) => sockets.at(-1)!.receive(msg, format),
  };
}

const WELCOME: Record<string, unknown> = {
  v: PROTOCOL_VERSION,
  t: 'welcome',
  sessionId: 'AB2CD3',
  seat: 1,
  resumeToken: 'tok-1',
};

/** Flushes the microtask queue (the transport's promise chains). */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Waits until the (fake) server has received `min` messages of type `t` (createRoom awaits open()). */
async function untilSent(h: Harness, t: string, min = 1, tries = 50): Promise<void> {
  for (
    let i = 0;
    i < tries && h.sentAll().filter((m) => m['t'] === t).length < min;
    i++
  ) {
    await tick();
  }
}

describe('ServerTransport', () => {
  it('opens the socket, says hello with a stable client id, and is online', async () => {
    const h = makeHarness();
    await h.transport.open();
    expect(h.states).toEqual(['connecting', 'online']);
    const sent = h.sentAll();
    expect(sent[0]!['t']).toBe('hello');
    expect(sent[0]!['protocol']).toBe(PROTOCOL_VERSION);
    expect(String(sent[0]!['clientId'])).toMatch(/^oc-[0-9a-f]{16}$/);
    // Reopening is a no-op (one hello, one connection).
    await h.transport.open();
    expect(h.sockets.length).toBe(1);
    expect(h.sentAll().length).toBe(1);
  });

  it('sends and receives online messages through the typed online$ stream (json)', async () => {
    const h = makeHarness();
    await h.transport.open();
    const online = firstValueFrom(h.transport.online$);
    h.transport.sendOnline({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    expect(h.sentAll().at(-1)!['t']).toBe('enterLobby');
    h.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [], rooms: [], rev: 1, queueCounts: {} });
    const msg = (await online) as OnlineHostMessage & { rev: number };
    expect(msg.t).toBe('lobbySnapshot');
    expect(msg.rev).toBe(1);
  });

  it('speaks msgpack on the wire (binary frames both ways)', async () => {
    const h = makeHarness('msgpack');
    await h.transport.open();
    // Outbound frames are msgpack bytes, not JSON text.
    expect(h.sockets[0]!.sent[0]).toBeInstanceOf(Uint8Array);
    expect(h.sentAll()[0]!['t']).toBe('hello');
    const online = firstValueFrom(h.transport.online$);
    h.transport.sendOnline({ v: PROTOCOL_VERSION, t: 'queueJoin', mode: 'pvp-1v1', format: 'singles', team: [] });
    expect(h.sentAll().at(-1)!['t']).toBe('queueJoin');
    h.reply({ v: PROTOCOL_VERSION, t: 'queueStatus', state: 'searching', mode: 'pvp-1v1', format: 'singles' });
    expect((await online).t).toBe('queueStatus');
  });

  it('routes session messages into messages() and records the resume token on welcome', async () => {
    const h = makeHarness();
    await h.transport.open();
    const inbound = firstValueFrom(h.transport.messages());
    const peers = firstValueFrom(h.transport.peerEvents());
    h.reply(WELCOME);
    const delivered = await inbound;
    expect(delivered.peer).toBe(HOST_PEER);
    // A ClientSession decodes the bytes with the protocol's own guard.
    const msg = decodeMessage(delivered.msg) as WelcomeMessage;
    expect(msg.t).toBe('welcome');
    expect(msg.seat).toBe(1);
    expect(msg.resumeToken).toBe('tok-1');
    expect((await peers).state).toBe('connected');
    expect(h.tokens.loadRoom()).toEqual({ code: 'AB2CD3', resumeToken: 'tok-1' });
  });

  it('joins by code, and after a drop reconnects with the same resumeToken and rejoins', async () => {
    const h = makeHarness();
    await h.transport.open();
    await h.transport.connect('AB2CD3');
    expect(h.sentAll().at(-1)).toEqual({ v: PROTOCOL_VERSION, t: 'joinRoom', code: 'AB2CD3' });
    h.reply(WELCOME); // the seat and its token
    expect(h.tokens.loadRoom()).toEqual({ code: 'AB2CD3', resumeToken: 'tok-1' });
    // The network drops the connection.
    h.sockets[0]!.drop();
    expect(h.states.at(-1)).toBe('reconnecting');
    // Backoff attempt 1 (0.5 s base, no jitter in the fake).
    h.scheduler.runNext();
    await tick();
    expect(h.states.at(-1)).toBe('online');
    expect(h.reconnected).toBe(1);
    const resent = h.sentOf(h.sockets[1]!);
    expect(resent[0]!['t']).toBe('hello');
    expect(String(resent[0]!['clientId'])).toBe(String(h.sentOf(h.sockets[0]!)[0]!['clientId']));
    expect(resent[1]).toEqual({ v: PROTOCOL_VERSION, t: 'joinRoom', code: 'AB2CD3', resumeToken: 'tok-1' });
    const peers = firstValueFrom(h.transport.peerEvents());
    h.reply(WELCOME); // the room re-attached the seat
    expect((await peers).state).toBe('connected');
  });

  it('backs off exponentially (0.5 s doubling to 8 s) with crypto-sourced jitter', async () => {
    const h = makeHarness('json', true, () => 1); // maximum jitter: delay = base * 1.5
    await h.transport.open().catch(() => undefined);
    // Every dial fails: the scheduler sees one timer per attempt.
    // Jitter is maxed out (random() = 1): delay = base * 1.5.
    for (let i = 0; i < 5; i++) {
      h.scheduler.runNext();
      await tick();
    }
    expect(h.scheduler.delays).toEqual([750, 1500, 3000, 6000, 12000, 12000]);
    expect(h.states).toContain('reconnecting');
  });

  it('gives up after ~10 attempts: offline and the host peer is lost', async () => {
    const h = makeHarness('json', true);
    await h.transport.open().catch(() => undefined);
    const lost = firstValueFrom(h.transport.peerEvents());
    for (let i = 0; i < 10; i++) {
      h.scheduler.runNext();
      await tick();
    }
    expect(h.states.at(-1)).toBe('offline');
    expect((await lost).state).toBe('lost');
    expect(h.scheduler.pending).toBe(0);
  });

  it('stops retrying on reject outdated and reports the state', async () => {
    const h = makeHarness();
    await h.transport.open();
    h.reply({ v: PROTOCOL_VERSION, t: 'reject', reason: 'outdated' });
    expect(h.states).toContain('outdated');
    expect(h.sockets[0]!.readyState).toBe(WebSocket.CLOSED);
    // A late close event must not schedule anything.
    h.sockets[0]!.drop();
    expect(h.scheduler.pending).toBe(0);
    expect(h.states.at(-1)).toBe('outdated');
    await expectAsync(h.transport.open()).toBeRejectedWithError(/veraltet/);
  });

  it('creates a room (advertise) and resolves on roomCreated', async () => {
    const h = makeHarness();
    await h.transport.open();
    const created = h.transport.createRoom({ mode: 'coop', format: 'doubles', visibility: 'private' });
    await untilSent(h, 'createRoom');
    expect(h.sentAll().at(-1)).toEqual({
      v: PROTOCOL_VERSION,
      t: 'createRoom',
      mode: 'coop',
      format: 'doubles',
      visibility: 'private',
    });
    h.reply({ v: PROTOCOL_VERSION, t: 'roomCreated', code: 'AB2CD3' });
    await expectAsync(created).toBeResolvedTo('AB2CD3');
    // The generic advertise maps here with public visibility.
    const advertised = h.transport.advertise({
      sessionId: 'x',
      transport: 'online',
      hostName: 'Rot',
      mode: 'pvp-1v1',
      format: 'singles',
      maxSeats: 2,
      advertisedAt: 1,
    });
    await untilSent(h, 'createRoom', 2);
    expect(h.sentAll().at(-1)).toEqual({
      v: PROTOCOL_VERSION,
      t: 'createRoom',
      mode: 'pvp-1v1',
      format: 'singles',
      visibility: 'public',
    });
    h.reply({ v: PROTOCOL_VERSION, t: 'roomCreated', code: 'ZZ9ZZ9' });
    await expectAsync(advertised).toBeResolved();
  });

  it('rejects a room request on roomError, and times out when the server stays silent', async () => {
    const h = makeHarness();
    await h.transport.open();
    const created = h.transport.createRoom({ mode: 'pvp-1v1', format: 'singles', visibility: 'public' });
    await untilSent(h, 'createRoom');
    h.reply({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'limit' });
    await expectAsync(created).toBeRejectedWithError(/roomError:limit/);
    // No answer at all: the request times out after 10 s.
    const created2 = h.transport.createRoom({ mode: 'pvp-1v1', format: 'singles', visibility: 'public' });
    await untilSent(h, 'createRoom', 2);
    expect(h.scheduler.delays).toContain(10_000);
    h.scheduler.runNext();
    await expectAsync(created2).toBeRejectedWithError(/nicht/);
  });

  it('buffers offline session messages and flushes them after the re-attach', async () => {
    const h = makeHarness();
    await h.transport.open();
    h.sockets[0]!.drop();
    // Sent while offline: queued, not lost.
    h.transport.sendOnline({ v: PROTOCOL_VERSION, t: 'queueLeave' });
    h.scheduler.runNext();
    await tick(); // reconnected; the queue drains
    const sent = h.sentAll().map((m) => m['t']);
    expect(sent).toEqual(['hello', 'hello', 'queueLeave']);
  });

  it('delivers the cached welcome to a ClientSession that joins late (createRoom flow)', async () => {
    const h = makeHarness();
    await h.transport.open();
    h.reply(WELCOME); // the room attached us before any session existed
    await h.transport.connect('AB2CD3');
    const inbound: import('./transport').PeerMessage[] = [];
    h.transport.messages().subscribe((m) => inbound.push(m));
    // The ClientSession says hello — the server will not repeat its welcome
    // for an already-seated connection, the transport does.
    h.transport.send(HOST_PEER, encodeMessage({ v: PROTOCOL_VERSION, t: 'hello', protocol: PROTOCOL_VERSION, appVersion: '0.0.0', name: 'Rot', avatarId: 'red' }));
    expect(inbound.length).toBe(1);
    const msg = decodeMessage(inbound[0]!.msg) as WelcomeMessage;
    expect(msg.t).toBe('welcome');
    expect(msg.seat).toBe(1);
  });

  it('does not flush a cached welcome of another room', async () => {
    const h = makeHarness();
    await h.transport.open();
    h.reply(WELCOME); // room AB2CD3
    await h.transport.connect('ZZ9ZZ9'); // a different room
    const inbound: import('./transport').PeerMessage[] = [];
    h.transport.messages().subscribe((m) => inbound.push(m));
    h.transport.send(HOST_PEER, encodeMessage({ v: PROTOCOL_VERSION, t: 'hello', protocol: PROTOCOL_VERSION, appVersion: '0.0.0', name: 'Rot', avatarId: 'red' }));
    expect(inbound.length).toBe(0);
  });

  it('drops unknown message types and malformed frames without dying', async () => {
    const h = makeHarness();
    await h.transport.open();
    const inbound: import('./transport').PeerMessage[] = [];
    h.transport.messages().subscribe((m) => inbound.push(m));
    h.sockets[0]!.receive({ v: PROTOCOL_VERSION, t: 'fromTheFuture', x: 1 }, 'json');
    h.sockets[0]!.onmessage?.({ data: 'this is not json' });
    h.reply({ v: 3, t: 'welcome', sessionId: 'x', seat: 1 }); // old envelope version
    expect(inbound.length).toBe(0);
    // The connection survives.
    expect(h.states.at(-1)).toBe('online');
  });

  it('keeps and logs a serverDebug report without passing it on', async () => {
    const h = makeHarness();
    await h.transport.open();
    const inbound: import('./transport').PeerMessage[] = [];
    const online: OnlineHostMessage[] = [];
    h.transport.messages().subscribe((m) => inbound.push(m));
    h.transport.online$.subscribe((m) => online.push(m));
    spyOn(console, 'info');
    const info = { server: { protocol: PROTOCOL_VERSION }, connection: { id: 'c-1' } };
    h.reply({ v: PROTOCOL_VERSION, t: 'serverDebug', info });
    expect(h.transport.serverDebug as unknown).toEqual(info);
    expect(console.info).toHaveBeenCalledWith('[online] serverDebug', info);
    expect((globalThis as { __pkmnClashServerDebug?: unknown }).__pkmnClashServerDebug).toEqual(info);
    expect(inbound.length).toBe(0);
    expect(online.length).toBe(0);
    delete (globalThis as { __pkmnClashServerDebug?: unknown }).__pkmnClashServerDebug;
  });

  it('rejects inbound frames above 64 KiB before decoding (json and msgpack)', async () => {
    for (const format of ['json', 'msgpack'] as const) {
      const h = makeHarness(format);
      await h.transport.open();
      const inbound: import('./transport').PeerMessage[] = [];
      const online: unknown[] = [];
      h.transport.messages().subscribe((m) => inbound.push(m));
      h.transport.online$.subscribe((m) => online.push(m));
      // A well-formed envelope padded past the gateway's 64 KiB payload cap.
      h.sockets[0]!.receive(
        { v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [], rooms: [], rev: 1, queueCounts: {}, pad: 'x'.repeat(70 * 1024) },
        format,
      );
      expect(inbound.length).toBe(0);
      expect(online.length).toBe(0);
      // A normal frame still gets through afterwards: the connection survives.
      h.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [], rooms: [], rev: 2, queueCounts: {} });
      expect(online.length).toBe(1);
    }
  });

  it('a failed join commits no room code: a reconnect re-sends no joinRoom', async () => {
    const h = makeHarness();
    await h.transport.open();
    await h.transport.connect('NOPE99');
    await untilSent(h, 'joinRoom');
    h.reply({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'notFound' });
    await tick();
    expect(h.transport.currentRoomCode()).toBeNull();
    h.sockets[0]!.drop();
    h.scheduler.runNext();
    await tick();
    const sent = h.sentAll().map((m) => m['t']);
    expect(sent.filter((t) => t === 'joinRoom').length).toBe(1); // only the original attempt
    expect(sent.at(-1)).toBe('hello'); // the reconnect says hello, not joinRoom
  });

  it('clearRoom forgets the room so a reconnect does not re-attach it', async () => {
    const h = makeHarness();
    await h.transport.open();
    await h.transport.connect('AB2CD3');
    h.reply(WELCOME);
    h.transport.clearRoom();
    expect(h.tokens.loadRoom()).toBeNull();
    h.sockets[0]!.drop();
    h.scheduler.runNext();
    await tick();
    const sent = h.sentAll().map((m) => m['t']);
    expect(sent).toEqual(['hello', 'joinRoom', 'hello']); // no joinRoom after the reconnect
  });

  it('sends the profile update while online', async () => {
    const h = makeHarness();
    await h.transport.open();
    h.transport.updateProfile('Erika', 'erika');
    expect(h.sentAll().at(-1)).toEqual({ v: PROTOCOL_VERSION, t: 'setProfile', name: 'Erika', avatarId: 'erika' });
  });

  it('close() ends the connection without reconnecting', async () => {
    const h = makeHarness();
    await h.transport.open();
    let completed = 0;
    h.transport.online$.subscribe({ complete: () => completed++ });
    await h.transport.close();
    expect(h.states.at(-1)).toBe('offline');
    expect(h.sockets[0]!.readyState).toBe(WebSocket.CLOSED);
    expect(h.scheduler.pending).toBe(0);
    expect(completed).toBe(1);
    await expectAsync(h.transport.open()).toBeRejectedWithError(/geschlossen/);
  });

  it('a session view closes without tearing down the shared socket', async () => {
    const h = makeHarness();
    await h.transport.open();
    const view = new ServerTransportView(h.transport);
    await view.close();
    expect(h.sockets[0]!.readyState).toBe(WebSocket.OPEN);
    // The view delegates everything else to the base transport.
    expect(view.kind).toBe('online');
    await expectAsync(view.connect('AB2CD3')).toBeResolvedTo('host');
  });

  it('clock offset: median of the last five round trips, halved for the one-way estimate', () => {
    const clock = new ClockOffset();
    expect(clock.rttMs()).toBeNull();
    expect(clock.offsetMs()).toBeNull();
    for (const rtt of [10, 30, 20, 40, 60]) {
      clock.noteRoundTrip(0, rtt);
    }
    expect(clock.rttMs()).toBe(30);
    expect(clock.offsetMs()).toBe(15);
    clock.noteRoundTrip(0, 1000); // the sixth sample drops the oldest (10)
    expect(clock.rttMs()).toBe(40);
    // Negative round trips (a clock hiccup) clamp to zero.
    const clamp = new ClockOffset();
    clamp.noteRoundTrip(500, 100);
    expect(clamp.rttMs()).toBe(0);
    expect(clamp.offsetMs()).toBe(0);
  });
});
