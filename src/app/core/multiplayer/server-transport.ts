import { EMPTY, Observable, Subject } from 'rxjs';
import { decode as wireDecode, encode as wireEncode, type WireFormat } from './codec';
import type { Message, WelcomeMessage } from './protocol';
import type {
  CreateRoomMessage,
  JoinRoomMessage,
  OnlineClientMessage,
  OnlineHostMessage,
  ServerDebugInfo,
} from './protocol-online';
import type { MultiplayerTransport, PeerEvent, PeerId, PeerMessage, SessionInfo } from './transport';
import { ResumeTokenStore } from './resume-token-store';
import { environment } from '../../../environments/environment';

/**
 * `ServerTransport` (plan online-server.md, D2 / task W3-B): the client back
 * end for the dedicated online server. One WebSocket for everything — lobby,
 * queue, room and the in-room session traffic — mapped onto the LAN-shaped
 * {@link MultiplayerTransport}:
 *
 * - `advertise` ≙ `createRoom` (resolves on `roomCreated`); the typed
 *   {@link createRoom} also carries the visibility the generic
 *   `SessionInfo` has no field for.
 * - `connect(code)` ≙ `joinRoom { code, resumeToken }` (reattach after a drop).
 * - `send` / `messages` / `peerEvents` carry the session messages a
 *   `ClientSession` expects; the server is the single peer `'host'`.
 * - Online-only messages (lobby, queue, room) stream through the extra typed
 *   {@link online$} observable / {@link sendOnline}.
 *
 * The transport owns the connection: it reconnects with exponential backoff
 * and jitter (0.5 s → 8 s, ~10 tries), re-says `hello` with the stored client
 * id and re-attaches the room through its `resumeToken`. Messages sent while
 * offline are buffered and flushed after the re-attach (the room's team would
 * otherwise be lost).
 */

/** The server is the only peer of this transport. */
export const HOST_PEER: PeerId = 'host';

/** Connection state of the server socket, mirrored into the service's status signal. */
export type ServerConnectionState = 'connecting' | 'online' | 'reconnecting' | 'outdated' | 'offline';

/** Reconnect policy (plan W3-B): 0.5 s doubling up to 8 s, at most ~10 tries. */
const BASE_RETRY_MS = 500;
const MAX_RETRY_MS = 8_000;
const MAX_ATTEMPTS = 10;
/** Outbound messages buffered while the connection is down. */
const MAX_QUEUED = 50;
/** How long a createRoom / joinRoom answer may take. */
const REQUEST_TIMEOUT_MS = 10_000;
/**
 * Inbound frame cap, matching the gateway's 64 KiB payload limit
 * (REVIEW-OS-A-security #5): frames above it are rejected before decoding, in
 * both wire modes, so a hostile server cannot make the client parse a huge
 * frame (`JSON.parse` in json mode is otherwise unbounded).
 */
const MAX_INBOUND_FRAME_BYTES = 64 * 1024;

/** Message types of the room session (everything a `ClientSession` dispatches). */
const SESSION_TYPES = new Set([
  'welcome',
  'reject',
  'lobby',
  'teamRejected',
  'start',
  'events',
  'request',
  'snapshot',
  'ping',
  'runState',
  'tournament',
  'mgStart',
  'mgFrame',
  'mgEnd',
  'toLobby',
  'leave',
]);

export interface ServerTransportOptions {
  /** WebSocket endpoint of the online server (`environment.serverUrl`). */
  readonly url: string;
  /** Wire codec of the online protocol (`environment.wireFormat`; `json` is the debug mode). */
  readonly wireFormat: WireFormat;
  /** The app version every hello carries (the room checks it against its own). */
  readonly appVersion: string;
  /** The lobby profile (hello); updated through {@link ServerTransport.updateProfile}. */
  readonly name: string;
  readonly avatarId: string;
  /**
   * Declares the connection as an AI agent (agent-mcp) with this model; every
   * hello carries it and the server then marks the player " (AI)". The app
   * leaves it unset.
   */
  readonly aiModel?: string;
  /** Resume token / client id persistence. */
  readonly tokens: ResumeTokenStore;
  /**
   * Session JWT of a signed-in account, read at every hello (a login while
   * connected takes effect on the next connection). Undefined = guest only.
   */
  readonly sessionToken?: () => string | null;
  /** Injectable for specs: opens the socket. */
  readonly openSocket?: (url: string) => WebSocket;
  /** Injectable for specs: one-shot timer (returns its cancel). */
  readonly schedule?: (delayMs: number, fn: () => void) => () => void;
  /** Injectable for specs: jitter source in [0, 1) (crypto-based by default, never `Math.random`). */
  readonly random?: () => number;
  /** Every connection state change (mirrored into the service status). */
  readonly onState?: (state: ServerConnectionState) => void;
  /** A reconnect succeeded; the lobby listener re-subscribes (fresh snapshot). */
  readonly onReconnected?: () => void;
}

/**
 * One-way clock-offset estimate against the server (the M2 minigame
 * helper of the W3-B brief): the median round trip of the last five
 * request/response pairs, halved ("ping RTT / 2"). The protocol has no
 * client ping, so the samples come from the pairs the transport itself
 * starts (`joinRoom` → `welcome`, `createRoom` → `roomCreated`,
 * `enterLobby` → `lobbySnapshot`); a true server-clock skew needs a
 * server-side timestamp and stays an M2 server addition.
 */
export class ClockOffset {
  private static readonly SAMPLES = 5;
  private readonly rtts: number[] = [];

  /** Records one completed round trip (negative values clamp to zero). */
  noteRoundTrip(sentAt: number, receivedAt: number): void {
    this.rtts.push(Math.max(0, receivedAt - sentAt));
    if (this.rtts.length > ClockOffset.SAMPLES) this.rtts.shift();
  }

  /** Median of the last five round trips; null before the first sample. */
  rttMs(): number | null {
    if (this.rtts.length === 0) return null;
    const sorted = [...this.rtts].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)]!;
  }

  /** The one-way estimate: median RTT / 2. */
  offsetMs(): number | null {
    const rtt = this.rttMs();
    return rtt === null ? null : rtt / 2;
  }
}

/**
 * A per-session view of the {@link ServerTransport}: a room `ClientSession`
 * closes its view without tearing down the shared socket — leaving a room is
 * not a disconnect.
 */
export class ServerTransportView implements MultiplayerTransport {
  readonly kind = 'online' as const;

  constructor(private readonly base: ServerTransport) {}

  advertise(session: SessionInfo): Promise<void> {
    return this.base.advertise(session);
  }

  discover(): Observable<SessionInfo[]> {
    return EMPTY;
  }

  connect(sessionId: string): Promise<PeerId> {
    return this.base.connect(sessionId);
  }

  send(peer: PeerId | 'all', msg: Uint8Array): void {
    this.base.send(peer, msg);
  }

  messages(): Observable<PeerMessage> {
    return this.base.messages();
  }

  peerEvents(): Observable<PeerEvent> {
    return this.base.peerEvents();
  }

  /** Completes nothing and keeps the socket: the session's own close did the rest. */
  async close(): Promise<void> {
    // The underlying socket is owned by the OnlineSessionService connection.
  }
}

/** What a pending `createRoom` waits for. */
interface RoomWaiter {
  resolve(code: string): void;
  reject(err: Error): void;
  cancel(): void;
}

/** The lazily loaded protocol module (see {@link ServerTransport.open}). */
interface ProtocolModule {
  readonly encodeMessage: (msg: Message) => Uint8Array;
  readonly version: number;
}

export class ServerTransport implements MultiplayerTransport {
  readonly kind = 'online' as const;

  /** Online-only messages (lobby, queue, room) of the server. */
  readonly online$: Observable<OnlineHostMessage>;

  /** Round-trip samples / one-way estimate for the M2 minigames. */
  readonly clock = new ClockOffset();

  private readonly opts: Required<Pick<ServerTransportOptions, 'openSocket' | 'schedule' | 'random'>> &
    ServerTransportOptions;
  private readonly messages$ = new Subject<PeerMessage>();
  private readonly peerEvents$ = new Subject<PeerEvent>();
  private readonly onlineSub = new Subject<OnlineHostMessage>();
  private socket: WebSocket | null = null;
  private opening: Promise<void> | null = null;
  private state: ServerConnectionState = 'offline';
  private closed = false;
  private reconnectAttempt = 0;
  private retryTimer: (() => void) | null = null;
  /** A connection was lost once; the next success is a reconnect (re-enter lobby). */
  private dropped = false;
  /** The room this client sits in; the target of a reconnect re-attach. */
  private roomCode: string | null = null;
  /** The code of the in-flight `joinRoom` (committed to `roomCode` on its welcome). */
  private pendingJoinCode: string | null = null;
  /** The room's last welcome, re-delivered to a session that joins late. */
  private welcome: { code: string; msg: WelcomeMessage } | null = null;
  /** Outbound messages buffered while the connection is down. */
  private readonly queued: object[] = [];
  private roomWaiter: RoomWaiter | null = null;
  /** `joinRoom` send time of the current code (a clock sample on the welcome). */
  private joinSentAt: { code: string; at: number } | null = null;
  private debugInfo: ServerDebugInfo | null = null;
  private name: string;
  private avatarId: string;
  /**
   * The protocol module loads on first connect: it transitively carries the
   * dex data (`@pkmn/sim`), which must stay out of the initial bundle (the
   * route provider statically imports this transport's service).
   */
  private protocol: ProtocolModule | null = null;

  constructor(options: ServerTransportOptions) {
    this.opts = {
      ...options,
      openSocket: options.openSocket ?? ((url: string) => new WebSocket(url)),
      schedule:
        options.schedule ??
        ((delayMs: number, fn: () => void) => {
          const timer = setTimeout(fn, delayMs);
          return () => clearTimeout(timer);
        }),
      random: options.random ?? randomFraction,
    };
    this.name = options.name;
    this.avatarId = options.avatarId;
    this.online$ = this.onlineSub.asObservable();
  }

  /** The protocol version of the loaded module (0 before the first connect). */
  get protocolVersion(): number {
    return this.protocol?.version ?? 0;
  }

  /** Loads the protocol module once (lazily: it pulls the dex data). */
  private async loadProtocol(): Promise<void> {
    if (this.protocol === null) {
      const { encodeMessage, PROTOCOL_VERSION } = await import('./protocol');
      this.protocol = { encodeMessage, version: PROTOCOL_VERSION };
    }
  }

  /** Opens the socket (idempotent) and says `hello`; resolves once the connection is up. */
  async open(): Promise<void> {
    await this.loadProtocol();
    if (this.closed) throw new Error('Transport geschlossen.');
    if (this.state === 'outdated') throw new Error('Die App ist veraltet.');
    if (this.socketAlive()) return;
    if (this.opening !== null) return this.opening;
    if (this.state === 'offline') this.setState('connecting');
    const attempt = this.dial();
    this.opening = attempt;
    try {
      await attempt;
      this.cancelRetry();
      this.reconnectAttempt = 0;
      this.setState('online');
      this.flushQueued();
      if (this.dropped) {
        this.dropped = false;
        this.opts.onReconnected?.();
      }
    } finally {
      this.opening = null;
    }
  }

  /** Lobby profile change: remembered for every (re-)hello, sent while online. */
  updateProfile(name: string, avatarId: string): void {
    this.name = name;
    this.avatarId = avatarId;
    if (this.socketAlive() && this.protocol !== null) {
      this.wireSend({ v: this.protocol.version, t: 'setProfile', name, avatarId });
    }
  }

  /** Sends one online-only client message (lobby, queue, room). */
  sendOnline(msg: OnlineClientMessage): void {
    this.wireSend(msg as unknown as object);
  }

  /**
   * Creates a room on the server and resolves with its code (`roomCreated`).
   * The generic `advertise` maps here with public visibility — `SessionInfo`
   * has no visibility field.
   */
  async createRoom(opts: Omit<CreateRoomMessage, 'v' | 't'>): Promise<string> {
    await this.open();
    return this.requestRoom({ v: this.protocol!.version, t: 'createRoom', ...opts });
  }

  /** The last welcome of the current room, if any (diagnostics / specs). */
  currentRoomCode(): string | null {
    return this.roomCode;
  }

  /** A room session left: forget the room so a reconnect does not re-attach it. */
  clearRoom(): void {
    this.roomCode = null;
    this.pendingJoinCode = null;
    this.welcome = null;
    this.opts.tokens.clearRoom();
  }

  // --- MultiplayerTransport -----------------------------------------------------

  advertise(session: SessionInfo): Promise<void> {
    return this.createRoom({
      mode: session.mode as CreateRoomMessage['mode'],
      format: session.format,
      visibility: 'public',
    }).then(() => undefined);
  }

  /** The server lobby is no DNS-SD list; it streams through `online$`. */
  discover(): Observable<SessionInfo[]> {
    return EMPTY;
  }

  /** Join by code ≙ `joinRoom { code, resumeToken }`; resolves with the host peer. */
  async connect(sessionId: string): Promise<PeerId> {
    await this.open();
    this.sendJoinRoom(sessionId);
    return HOST_PEER;
  }

  send(_peer: PeerId | 'all', msg: Uint8Array): void {
    const obj = this.parseSessionBytes(msg);
    if (obj === null) return;
    if (obj['t'] === 'hello') this.flushWelcome();
    this.wireSend(obj);
  }

  messages(): Observable<PeerMessage> {
    return this.messages$.asObservable();
  }

  peerEvents(): Observable<PeerEvent> {
    return this.peerEvents$.asObservable();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.cancelRetry();
    this.roomWaiter?.reject(new Error('Keine Verbindung zum Server.'));
    this.roomWaiter = null;
    if (this.socket !== null) {
      this.forget(this.socket);
      try {
        this.socket.close();
      } catch {
        // already gone
      }
      this.socket = null;
    }
    this.setState('offline');
    this.messages$.complete();
    this.peerEvents$.complete();
    this.onlineSub.complete();
  }

  // --- connection ------------------------------------------------------------

  private socketAlive(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  /** Opens a socket, wires its handlers and says hello once it is up. */
  private async dial(): Promise<void> {
    if (this.socketAlive()) return;
    const socket = this.opts.openSocket(this.opts.url);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    socket.onmessage = (ev) => this.onFrame(ev.data);
    await new Promise<void>((resolve, reject) => {
      const settle = (err?: Error) => {
        socket.onopen = null;
        socket.onerror = null;
        if (err !== undefined) reject(err);
        else resolve();
      };
      socket.onopen = () => settle();
      socket.onerror = () => settle(new Error('Verbindung zum Server fehlgeschlagen.'));
      socket.onclose = () => {
        settle(new Error('Verbindung zum Server geschlossen.'));
        this.onSocketClosed(socket);
      };
    });
    this.sayHello();
  }

  private sayHello(): void {
    const version = this.protocol!.version;
    const aiModel = this.opts.aiModel;
    const sessionToken = this.opts.sessionToken?.() ?? null;
    this.wireSend({
      v: version,
      t: 'hello',
      protocol: version,
      appVersion: this.opts.appVersion,
      name: this.name,
      avatarId: this.avatarId,
      clientId: this.opts.tokens.clientId(),
      ...(aiModel === undefined ? {} : { ai: { model: aiModel } }),
      ...(sessionToken === null ? {} : { sessionToken }),
    });
  }

  private onSocketClosed(socket: WebSocket): void {
    if (this.socket === socket) this.socket = null;
    if (this.closed || this.state === 'outdated') return;
    this.scheduleReconnect();
  }

  /** Backoff: 0.5 s doubling to 8 s, up to 50 % jitter (crypto), ~10 tries. */
  private scheduleReconnect(): void {
    this.reconnectAttempt++;
    this.dropped = true;
    if (this.reconnectAttempt > MAX_ATTEMPTS) {
      this.peerEvents$.next({ peer: HOST_PEER, state: 'lost' });
      this.setState('offline');
      return;
    }
    this.setState('reconnecting');
    const base = Math.min(MAX_RETRY_MS, BASE_RETRY_MS * 2 ** (this.reconnectAttempt - 1));
    const delay = base * (1 + 0.5 * this.opts.random());
    this.cancelRetry();
    this.retryTimer = this.opts.schedule(Math.round(delay), () => {
      this.retryTimer = null;
      void this.retry();
    });
  }

  private async retry(): Promise<void> {
    if (this.closed || this.state === 'outdated') return;
    try {
      await this.dial();
    } catch {
      return; // the failed dial already scheduled the next attempt
    }
    this.cancelRetry();
    this.reconnectAttempt = 0;
    this.setState('online');
    if (this.roomCode !== null) this.sendJoinRoom(this.roomCode);
    this.flushQueued();
    if (this.dropped) {
      this.dropped = false;
      this.opts.onReconnected?.();
    }
  }

  private cancelRetry(): void {
    if (this.retryTimer !== null) {
      this.retryTimer();
      this.retryTimer = null;
    }
  }

  private setState(state: ServerConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.opts.onState?.(state);
  }

  private forget(socket: WebSocket): void {
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
  }

  // --- room requests ---------------------------------------------------------

  /**
   * Sends `joinRoom`, keeping the send time for the clock sample. The room
   * code is committed only when the welcome for it arrives (REVIEW-OS-A-code
   * #2): a `roomError` then leaves no stale code, so a reconnect after a
   * failed join sends no `joinRoom`.
   */
  private sendJoinRoom(code: string): void {
    const stored = this.opts.tokens.loadRoom();
    const msg: JoinRoomMessage = {
      v: this.protocol!.version,
      t: 'joinRoom',
      code,
      ...(stored !== null && stored.code === code ? { resumeToken: stored.resumeToken } : {}),
    };
    this.pendingJoinCode = code;
    this.joinSentAt = { code, at: this.now() };
    this.wireSend(msg);
  }

  /** One room request answered by `roomCreated` (or `roomError` / a timeout). */
  private requestRoom(msg: CreateRoomMessage): Promise<string> {
    const sentAt = this.now();
    return new Promise<string>((resolve, reject) => {
      const timer = this.opts.schedule(REQUEST_TIMEOUT_MS, () => {
        if (this.roomWaiter === waiter) this.roomWaiter = null;
        reject(new Error('Der Server antwortet nicht.'));
      });
      const waiter: RoomWaiter = {
        resolve: (code) => {
          this.clock.noteRoundTrip(sentAt, this.now());
          resolve(code);
        },
        reject,
        cancel: timer,
      };
      this.roomWaiter = waiter;
      this.wireSend(msg);
    });
  }

  // --- wire -------------------------------------------------------------------

  /** Encodes and sends one message; buffers it while the connection is down. */
  private wireSend(obj: object): void {
    if (this.closed) return;
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      this.queued.push(obj);
      if (this.queued.length > MAX_QUEUED) this.queued.shift();
      return;
    }
    try {
      if (this.opts.wireFormat === 'json') {
        socket.send(JSON.stringify(obj));
      } else {
        socket.send(wireEncode(obj, 'msgpack'));
      }
    } catch {
      // A protocol message is JSON-compatible by construction; drop instead of throwing.
    }
  }

  private flushQueued(): void {
    if (this.queued.length === 0 || !this.socketAlive()) return;
    const pending = this.queued.splice(0);
    for (const msg of pending) this.wireSend(msg);
  }

  /** Bytes a `ClientSession` encoded (JSON) back into a message object. */
  private parseSessionBytes(msg: Uint8Array): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(msg)) as Record<string, unknown>;
      return parsed && typeof parsed === 'object' && typeof parsed['t'] === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  private now(): number {
    return Date.now();
  }

  private onFrame(data: unknown): void {
    if (this.closed) return;
    const bytes = typeof data === 'string' ? data : new Uint8Array(data as ArrayBuffer);
    if (bytes.length > MAX_INBOUND_FRAME_BYTES) return; // over the gateway cap: drop before decoding
    const decoded = wireDecode(bytes, this.opts.wireFormat);
    if (!decoded.ok) return; // malformed frame: the connection is the server's problem, not ours
    const msg = decoded.value as Record<string, unknown>;
    if (msg['v'] !== this.protocol?.version || typeof msg['t'] !== 'string') return;
    this.route(msg);
  }

  private route(msg: Record<string, unknown>): void {
    const t = msg['t'] as string;
    switch (t) {
      case 'welcome':
        this.onWelcome(msg as unknown as WelcomeMessage);
        return;
      case 'serverDebug':
        this.onServerDebug(msg['info'] as ServerDebugInfo);
        return;
      case 'roomCreated': {
        const waiter = this.roomWaiter;
        if (waiter !== null) {
          this.roomWaiter = null;
          waiter.cancel();
          waiter.resolve(msg['code'] as string);
        }
        return;
      }
      case 'roomError': {
        const waiter = this.roomWaiter;
        if (waiter !== null) {
          this.roomWaiter = null;
          waiter.cancel();
          waiter.reject(new Error(`roomError:${String(msg['reason'])}`));
        }
        this.pendingJoinCode = null; // the join failed: nothing to flush on a session hello
        this.onlineSub.next(msg as unknown as OnlineHostMessage);
        return;
      }
      case 'reject':
        if (msg['reason'] === 'outdated') {
          // This build speaks an old protocol; retrying cannot help.
          this.cancelRetry();
          const socket = this.socket;
          if (socket !== null) {
            this.forget(socket);
            try {
              socket.close();
            } catch {
              // already gone
            }
            this.socket = null;
          }
          this.setState('outdated');
        }
        this.forwardSession(msg);
        return;
      case 'lobbySnapshot':
      case 'lobbyDelta':
      case 'queueStatus':
      case 'matchFound':
      case 'queueError':
      case 'serverShutdown':
        this.onlineSub.next(msg as unknown as OnlineHostMessage);
        return;
      default:
        if (SESSION_TYPES.has(t)) this.forwardSession(msg);
        // Everything else is unknown to this build: dropped.
    }
  }

  /**
   * The server's diagnostics report (server runs with `DEBUG_CLIENT=true`),
   * once per connection after `hello`: logged to the console and kept as
   * `globalThis.__pkmnClashServerDebug` for inspection (devtools, Playwright).
   */
  private onServerDebug(info: ServerDebugInfo): void {
    this.debugInfo = info;
    console.info('[online] serverDebug', info);
    (globalThis as { __pkmnClashServerDebug?: ServerDebugInfo }).__pkmnClashServerDebug = info;
  }

  /** The last `serverDebug` report of this transport (null: server debug is off). */
  get serverDebug(): ServerDebugInfo | null {
    return this.debugInfo;
  }

  private onWelcome(welcome: WelcomeMessage): void {
    if (welcome.resumeToken !== undefined) {
      this.opts.tokens.saveRoom(welcome.sessionId, welcome.resumeToken);
    }
    this.roomCode = welcome.sessionId; // commit the room code on its welcome
    this.pendingJoinCode = null;
    this.welcome = { code: welcome.sessionId, msg: welcome };
    if (this.joinSentAt !== null && this.joinSentAt.code === welcome.sessionId) {
      this.clock.noteRoundTrip(this.joinSentAt.at, this.now());
      this.joinSentAt = null;
    }
    this.peerEvents$.next({ peer: HOST_PEER, state: 'connected' });
    this.forwardSession(welcome);
  }

  /**
   * A session that joins after the room already welcomed this connection (the
   * createRoom flow) gets the cached welcome with its own hello — the server
   * does not repeat a welcome for an already-seated connection.
   */
  private flushWelcome(): void {
    if (this.welcome === null || this.pendingJoinCode === null || this.welcome.code !== this.pendingJoinCode) return;
    this.forwardSession(this.welcome.msg);
  }

  private forwardSession(msg: Record<string, unknown> | WelcomeMessage): void {
    this.messages$.next({ peer: HOST_PEER, msg: this.protocol!.encodeMessage(msg as Message) });
  }
}

/** Crypto-based fraction in [0, 1) — never `Math.random` (OS-RULES 4). */
function randomFraction(): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0]! / 2 ** 32;
}

/** The default transport config comes from the environment (W3-B). */
export function serverTransportDefaults(): Pick<ServerTransportOptions, 'url' | 'wireFormat'> {
  return { url: environment.serverUrl, wireFormat: environment.wireFormat };
}
