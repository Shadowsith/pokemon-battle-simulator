/**
 * WebSocket gateway (docs/multiplayer-server-concept.md, gateway /
 * "Security and abuse"): origin check and per-IP / global connection caps
 * before the upgrade, then per connection a `hello` deadline, a token-bucket
 * rate limit per message type, a ws ping/pong heartbeat and the inbound
 * pipeline: decode (codec limits) → Valibot schema → `MessageRouter` dispatch.
 *
 * Close code decisions (documented per the brief):
 * - malformed MessagePack → 1007 (invalid frame payload data),
 * - schema violation / rate limit / missing or wrong `hello` / outdated
 *   protocol → 1008 (policy violation).
 * Only the offending connection is closed; every other connection is
 * unaffected.
 */

import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { Duplex } from 'node:stream';
import { ServerLogger } from './logger';
import type { ServerConfig } from './config';
import type { InboundMessage, MessageRouter, PlayerProfile, UpgradeContext, UpgradeHandler } from './contracts';
import { Connection } from './connection';
import { ConnectionRateLimiter } from './rate-limiter';
import { resolveClientIp } from './client-ip';
import { decode } from '../../src/app/core/multiplayer/codec';
import { parseClientMessage } from '../../src/app/core/multiplayer/schemas';
import { PROTOCOL_VERSION, type HelloMessage } from '../../src/app/core/multiplayer/protocol';
import { DEFAULT_TRAINER_AVATAR } from '../../src/app/core/models/trainer.model';
import {
  cleanAiModel,
  DEFAULT_NAME_RULES,
  validateAvatarId,
  validateProfileName,
  withAiMarker,
} from './names';
import { ClientDebugReport, type UpgradeDetails } from './debug-info';

/** ws heartbeat: ping every 15 s, terminate after two missed pongs. */
export interface GatewayOptions {
  pingIntervalMs?: number;
  maxMissedPings?: number;
  /** Injectable clock for the per-connection rate limiters (specs). */
  now?: () => number;
  /**
   * How long an older connection with the same `clientId` gets to answer a
   * ws ping once the device says hello again, before it is terminated as a
   * stale socket (default 5 s).
   */
  twinProbeMs?: number;
  /** Live room count for the `DEBUG_CLIENT` report (the app passes the room manager's). */
  roomCount?: () => number;
  /**
   * Resolves a `hello.sessionToken` to the signed-in account. Undefined when
   * the login is switched off; an invalid token is treated as "guest" and
   * never closes the connection.
   */
  resolveAccount?: (sessionToken: string) => Promise<GatewayAccount | undefined>;
}

/** What the gateway needs to know about a signed-in connection. */
export interface GatewayAccount {
  /** The account's unique nickname; it replaces the name the client sent. */
  readonly nickname: string;
}

interface ConnectionState {
  readonly conn: Connection;
  readonly ws: WebSocket;
  readonly limiter: ConnectionRateLimiter;
  helloDone: boolean;
  /** True while an async `hello` (account token) is still being resolved. */
  helloPending: boolean;
  /**
   * Frames that arrived while the async hello was in flight. A client
   * pipelines `hello` + `enterLobby`, so they are kept (bounded) and delivered
   * once the profile exists.
   */
  pending: InboundMessage[];
  helloTimer: NodeJS.Timeout;
  awaitingPong: boolean;
  missedPings: number;
  closed: boolean;
  /** Upgrade request details, kept only while `DEBUG_CLIENT` is on. */
  readonly upgrade: UpgradeDetails | undefined;
}

/** Frames kept while an async hello resolves (a client pipelines a few). */
const MAX_PENDING_HELLO_FRAMES = 32;

const CLOSE_MALFORMED = 1007;
const CLOSE_POLICY = 1008;

/** One frame's bytes as a single buffer, whatever `ws` delivered. */
function frameBytes(data: RawData): Uint8Array {
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return Buffer.concat(data);
  return data;
}

export class Gateway implements UpgradeHandler {
  private readonly log = ServerLogger.for('Gateway');
  private readonly wss: WebSocketServer;
  private readonly router: MessageRouter | undefined;
  private readonly pingIntervalMs: number;
  private readonly maxMissedPings: number;
  private readonly now: () => number;
  private readonly twinProbeMs: number;
  private readonly roomCount: (() => number) | undefined;
  private readonly resolveAccount: ((sessionToken: string) => Promise<GatewayAccount | undefined>) | undefined;
  private readonly debugReport: ClientDebugReport | undefined;
  private readonly connections = new Map<string, ConnectionState>();
  private readonly perIp = new Map<string, number>();
  private nextId = 0;
  private readonly heartbeat: NodeJS.Timeout;

  constructor(
    private readonly config: ServerConfig,
    router?: MessageRouter,
    options: GatewayOptions = {},
  ) {
    this.router = router;
    this.pingIntervalMs = options.pingIntervalMs ?? 15_000;
    this.maxMissedPings = options.maxMissedPings ?? 2;
    this.now = options.now ?? (() => Date.now());
    this.twinProbeMs = options.twinProbeMs ?? 5_000;
    this.roomCount = options.roomCount;
    this.resolveAccount = options.resolveAccount;
    this.debugReport = config.debugClient ? new ClientDebugReport(config) : undefined;
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: config.limits.maxPayload,
      perMessageDeflate: false,
    });
    this.wss.on('error', (err) => this.log.error('wss', 'websocket server error', { err }));
    if (config.allowedOrigins.length === 0) {
      this.log.warn('ctor', 'ALLOWED_ORIGINS is empty; accepting every origin (dev only)');
    }
    if (this.debugReport !== undefined) {
      this.log.warn('ctor', 'DEBUG_CLIENT is on; every client receives a serverDebug report (debugging only)');
    }
    this.heartbeat = setInterval(() => this.pingAll(), this.pingIntervalMs);
    this.heartbeat.unref();
  }

  /** Number of currently open connections (caps, specs). */
  get connectionCount(): number {
    return this.connections.size;
  }

  /** Stops the heartbeat; open sockets are closed by their owners. */
  dispose(): void {
    clearInterval(this.heartbeat);
  }

  handleUpgrade({ request, socket, head }: UpgradeContext): void {
    if (!this.originAllowed(request.headers['origin'])) {
      this.log.warn('handleUpgrade', 'rejecting upgrade: origin not allowed', {
        origin: request.headers['origin'],
        ip: resolveClientIp(request.headers, request.socket.remoteAddress ?? 'unknown', this.config.trustedProxies),
      });
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }
    const ip = resolveClientIp(request.headers, request.socket.remoteAddress ?? 'unknown', this.config.trustedProxies);
    if ((this.perIp.get(ip) ?? 0) >= this.config.limits.maxConnectionsPerIp) {
      this.log.warn('handleUpgrade', 'rejecting upgrade: per-IP connection cap reached', { ip });
      rejectUpgrade(socket, 429, 'Too Many Requests');
      return;
    }
    if (this.connections.size >= this.config.limits.maxConnections) {
      this.log.warn('handleUpgrade', 'rejecting upgrade: global connection cap reached', { ip });
      rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }
    const upgrade: UpgradeDetails | undefined =
      this.debugReport === undefined
        ? undefined
        : { headers: request.headers, remoteAddress: request.socket.remoteAddress ?? 'unknown' };
    this.wss.handleUpgrade(request, socket, head, (ws) => this.onConnection(ws, ip, upgrade));
  }

  private originAllowed(origin: string | string[] | undefined): boolean {
    if (this.config.allowedOrigins.length === 0) return true;
    if (typeof origin !== 'string') return false;
    const lowered = origin.toLowerCase();
    return this.config.allowedOrigins.some((allowed) => allowed.toLowerCase() === lowered);
  }

  private onConnection(ws: WebSocket, ip: string, upgrade: UpgradeDetails | undefined): void {
    const conn = new Connection(ws, `c-${++this.nextId}`, ip, this.config.wireFormat, this.config.limits.maxBufferedBytes);
    const limiter = new ConnectionRateLimiter(undefined, this.now);
    const state: ConnectionState = {
      conn,
      ws,
      limiter,
      helloDone: false,
      helloPending: false,
      pending: [],
      helloTimer: setTimeout(() => {
        this.log.warn('helloTimeout', 'no hello in time; closing', { ip, id: conn.id });
        this.close(state, CLOSE_POLICY, 'hello timeout');
      }, this.config.limits.helloTimeoutMs),
      awaitingPong: false,
      missedPings: 0,
      closed: false,
      upgrade,
    };
    state.helloTimer.unref();
    ws.on('message', (data, isBinary) => this.onFrame(state, data, isBinary));
    ws.on('pong', () => {
      state.awaitingPong = false;
      state.missedPings = 0;
    });
    ws.on('close', () => this.onClose(state));
    ws.on('error', (err) => this.log.debug('onError', 'socket error', { err, ip, id: conn.id }));
    this.connections.set(conn.id, state);
    this.perIp.set(ip, (this.perIp.get(ip) ?? 0) + 1);
    this.log.info('connect', 'client connected', { ip, id: conn.id });
  }

  private onFrame(state: ConnectionState, data: RawData, isBinary: boolean): void {
    if (state.closed) return;
    // An old JSON build sends text frames while the server speaks MessagePack:
    // exactly one JSON reject, then close (doc, wire-format version check).
    if (!isBinary && this.config.wireFormat === 'msgpack') {
      this.log.info('onFrame', 'text frame from an old build; rejecting as outdated', {
        ip: state.conn.ip,
        id: state.conn.id,
      });
      state.ws.send(JSON.stringify(rejectOutdated()));
      this.close(state, CLOSE_POLICY, 'outdated');
      return;
    }
    const decoded = decode(frameBytes(data), this.config.wireFormat);
    if (!decoded.ok) {
      this.log.warn('onFrame', 'malformed payload; closing', { ip: state.conn.ip, id: state.conn.id });
      this.close(state, CLOSE_MALFORMED, 'malformed payload');
      return;
    }
    const parsed = parseClientMessage(decoded.value);
    if (!parsed.ok) {
      this.log.warn('onFrame', 'schema violation; closing', {
        ip: state.conn.ip,
        id: state.conn.id,
        error: stripControls(parsed.error),
      });
      this.close(state, CLOSE_POLICY, 'schema violation');
      return;
    }
    const msg = parsed.msg;
    // The envelope `v` must match too (REVIEW-OS-W2-security n1): the schemas
    // only bound it, the room transport enforces it on its own path.
    if (msg.v !== PROTOCOL_VERSION) {
      this.log.info('onFrame', 'outdated envelope version; rejecting', {
        ip: state.conn.ip,
        id: state.conn.id,
        v: msg.v,
      });
      state.conn.send(rejectOutdated());
      this.close(state, CLOSE_POLICY, 'outdated');
      return;
    }
    if (!state.limiter.allow(msg.t)) {
      this.log.warn('onFrame', 'rate limit exceeded; closing', { ip: state.conn.ip, t: msg.t });
      this.close(state, CLOSE_POLICY, 'rate limit exceeded');
      return;
    }
    if (!state.helloDone) {
      // An async hello (account token) is in flight: keep the frame instead of
      // starting a second hello or routing it into services without a profile.
      if (state.helloPending) {
        if (state.pending.length < MAX_PENDING_HELLO_FRAMES) state.pending.push(msg as InboundMessage);
        else this.log.warn('onFrame', 'dropping frame while hello is pending', { ip: state.conn.ip });
        return;
      }
      void this.onHello(state, msg);
      return;
    }
    this.dispatch(state, msg);
  }

  /** Everything after the hello: route the message (or ignore a repeat hello). */
  private dispatch(state: ConnectionState, msg: InboundMessage): void {
    if (msg.t === 'hello') {
      this.log.debug('onFrame', 'repeated hello ignored', { ip: state.conn.ip, id: state.conn.id });
      return;
    }
    if (this.router === undefined) {
      this.log.debug('onFrame', 'no router attached; dropping message', { t: msg.t, ip: state.conn.ip });
      return;
    }
    this.router.route(state.conn, msg);
  }

  /**
   * The first message must be `hello` with the current protocol version.
   * Asynchronous only when the hello carries a session token: the account is
   * resolved first, so every consumer of the profile sees the final name and
   * the `guest` flag from the start.
   */
  private async onHello(state: ConnectionState, msg: InboundMessage): Promise<void> {
    if (msg.t !== 'hello') {
      this.log.warn('onHello', 'first message was not hello; closing', {
        ip: state.conn.ip,
        t: msg.t,
      });
      this.close(state, CLOSE_POLICY, 'expected hello');
      return;
    }
    const hello = msg as HelloMessage;
    if (hello.protocol !== PROTOCOL_VERSION) {
      this.log.info('onHello', 'rejecting outdated protocol', {
        ip: state.conn.ip,
        protocol: hello.protocol,
      });
      state.conn.send(rejectOutdated());
      this.close(state, CLOSE_POLICY, 'outdated');
      return;
    }
    // An AI agent (agent-mcp) must say which model it is; without a usable
    // label the connection is refused, so no AI can play as an anonymous
    // human. A human client never sends `ai`.
    const aiModel = hello.ai === undefined ? null : cleanAiModel(hello.ai.model);
    if (hello.ai !== undefined && aiModel === null) {
      this.log.warn('onHello', 'AI hello without a usable model; closing', {
        ip: state.conn.ip,
        id: state.conn.id,
      });
      this.close(state, CLOSE_POLICY, 'ai model required');
      return;
    }
    state.helloPending = true;
    const account = await this.verifySession(hello.sessionToken, state);
    if (state.closed) return;
    state.helloPending = false;
    clearTimeout(state.helloTimer);
    state.helloDone = true;
    // Validate once at the single entry point (REVIEW-OS-W2-security M2): every
    // downstream consumer (rooms, matchmaking, lobby lists) inherits a clean
    // profile; invalid values fall back to the guest defaults.
    const nameCheck = validateProfileName(hello.name, DEFAULT_NAME_RULES);
    const avatarCheck = validateAvatarId(hello.avatarId);
    // A signed-in connection is named by its account: the client cannot pick
    // another display name, and the lobby entry is not marked as a guest.
    const displayName = account === undefined ? nameCheck.ok ? nameCheck.name : 'Gast' : account.nickname;
    const profile: PlayerProfile = {
      // The AI marker is added here, not by the client (protocol-online.ts,
      // AiPlayer): every consumer of the profile shows the same marked name.
      name: withAiMarker(displayName, aiModel !== null),
      avatarId: avatarCheck.ok ? avatarCheck.avatarId : DEFAULT_TRAINER_AVATAR,
      guest: account === undefined,
      ...(aiModel === null ? {} : { ai: { model: aiModel } }),
    };
    state.conn.completeHello(hello.clientId, profile);
    if (hello.clientId !== undefined) this.probeTwins(state, hello.clientId);
    this.log.info('onHello', 'hello accepted', {
      ip: state.conn.ip,
      id: state.conn.id,
      protocol: hello.protocol,
      appVersion: stripControls(hello.appVersion),
      ai: aiModel === null ? undefined : aiModel,
      account: account === undefined ? undefined : displayName,
    });
    this.sendDebugReport(state, stripControls(hello.appVersion));
    // Deliver what the client sent while the account check was running.
    const queued = state.pending;
    state.pending = [];
    for (const msg of queued) {
      if (state.closed) return;
      this.dispatch(state, msg);
    }
  }

  /**
   * Resolves `hello.sessionToken`. A missing resolver, a missing token or a
   * rejected token all mean "guest": a login problem must never cost a player
   * the connection.
   */
  private async verifySession(
    sessionToken: string | undefined,
    state: ConnectionState,
  ): Promise<GatewayAccount | undefined> {
    if (sessionToken === undefined || this.resolveAccount === undefined) return undefined;
    try {
      const account = await this.resolveAccount(sessionToken);
      if (account === undefined) {
        this.log.info('onHello', 'session token rejected; continuing as guest', {
          ip: state.conn.ip,
          id: state.conn.id,
        });
      }
      return account;
    } catch (err) {
      this.log.warn('onHello', 'session token check failed; continuing as guest', {
        ip: state.conn.ip,
        id: state.conn.id,
        err,
      });
      return undefined;
    }
  }

  /** `DEBUG_CLIENT`: the diagnostics report right after an accepted hello. */
  private sendDebugReport(state: ConnectionState, appVersion: string): void {
    if (this.debugReport === undefined || state.upgrade === undefined) return;
    const { conn } = state;
    let rooms: number | null = null;
    try {
      rooms = this.roomCount?.() ?? null;
    } catch {
      rooms = null; // diagnostics must never break a connection
    }
    conn.send(
      this.debugReport.build(
        state.upgrade,
        { id: conn.id, ip: conn.ip, clientId: conn.clientId, profile: conn.profile, appVersion },
        {
          connections: this.connections.size,
          connectionsFromIp: this.perIp.get(conn.ip) ?? 0,
          rooms,
        },
      ),
    );
    this.log.debug('sendDebugReport', 'serverDebug sent', { ip: conn.ip, id: conn.id });
  }

  /**
   * A device said hello again while an older connection with its `clientId`
   * is still open: usually that one is a dead socket the heartbeat has not
   * caught yet (a reconnect after a network change), sometimes a second tab.
   * The older connection is pinged at once; a dead one is terminated after
   * `twinProbeMs` (its close removes the ghost from lobby, queue and room),
   * a live one keeps running as a separate player.
   */
  private probeTwins(fresh: ConnectionState, clientId: string): void {
    for (const state of this.connections.values()) {
      if (state === fresh || state.closed || !state.helloDone || state.conn.clientId !== clientId) continue;
      state.awaitingPong = true;
      try {
        state.ws.ping();
      } catch {
        continue; // dying already; its close event cleans up
      }
      const timer = setTimeout(() => {
        if (state.closed || !state.awaitingPong) return;
        this.log.info('probeTwins', 'terminating stale connection of a reconnected device', {
          ip: state.conn.ip,
          id: state.conn.id,
        });
        state.ws.terminate();
      }, this.twinProbeMs);
      timer.unref();
    }
  }

  private close(state: ConnectionState, code: number, reason: string): void {
    if (state.closed) return;
    state.closed = true;
    clearTimeout(state.helloTimer);
    state.conn.close(code, reason);
  }

  private onClose(state: ConnectionState): void {
    if (state.closed && !this.connections.has(state.conn.id)) return;
    state.closed = true;
    clearTimeout(state.helloTimer);
    this.connections.delete(state.conn.id);
    const ip = state.conn.ip;
    const remaining = (this.perIp.get(ip) ?? 1) - 1;
    if (remaining <= 0) this.perIp.delete(ip);
    else this.perIp.set(ip, remaining);
    this.log.info('disconnect', 'client disconnected', { ip, id: state.conn.id });
    // The connection-closed hook across the gateway contract
    // (REVIEW-OS-W2-code M1): rooms start the seat's grace, matchmaking its
    // queue grace, the lobby removes the player.
    if (state.helloDone && this.router !== undefined) {
      try {
        this.router.connectionClosed(state.conn);
      } catch (err) {
        this.log.error('onClose', 'router connectionClosed failed', { err, id: state.conn.id });
      }
    }
  }

  /** Pings every open socket; a socket that missed `maxMissedPings` pongs is terminated. */
  private pingAll(): void {
    for (const state of this.connections.values()) {
      if (state.closed) continue;
      if (state.awaitingPong) {
        state.missedPings++;
        if (state.missedPings >= this.maxMissedPings) {
          this.log.warn('pingAll', 'terminating dead socket', { ip: state.conn.ip, id: state.conn.id });
          state.ws.terminate();
          continue;
        }
      } else {
        state.missedPings = 0;
      }
      state.awaitingPong = true;
      try {
        state.ws.ping();
      } catch {
        // Socket is dying; the close event cleans the state up.
      }
    }
  }
}

/** The doc's reject for outdated builds: `{ v, t: 'reject', reason: 'outdated' }`. */
function rejectOutdated(): { v: number; t: 'reject'; reason: 'outdated' } {
  return { v: PROTOCOL_VERSION, t: 'reject', reason: 'outdated' };
}

/** User-influenced strings never inject log lines (doc, log injection). */
function stripControls(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

function rejectUpgrade(socket: Duplex, status: number, reason: string): void {
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}
