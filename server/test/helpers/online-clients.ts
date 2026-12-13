/**
 * Integration helpers for the online specs (plan online-server.md, W4-A /
 * §5.4-5.5): a real `createApp` on a free port and client stacks built from
 * the app's real `ServerTransport` + `ClientSession` — Node 24's global
 * WebSocket, no transport fakes. Scripted clients answer every request with
 * the first legal option, exactly like the room specs' scripted guests.
 */

import { loadConfig } from '../../src/config';
import { createApp, type App, type AppOptions } from '../../src/app';
import { createRootLogger, setRootLogger } from '../../src/logger';
import type { RoomSummary } from '../../src/contracts';
import { encode } from '../../../src/app/core/multiplayer/codec';
import type { WelcomeMessage } from '../../../src/app/core/multiplayer/protocol';
import type { BattleEvent, EngineConfig, WireAnswer, WireRequest } from '../../../src/app/core/battle/engine/events';
import type { LogLine } from '../../../src/app/core/battle/log-line';
import { ClientSession } from '../../../src/app/core/multiplayer/client-session';
import { WEB_GRACE_MS } from '../../../src/app/core/multiplayer/session';
import { ServerTransport, ServerTransportView } from '../../../src/app/core/multiplayer/server-transport';
import {
  MemoryTokenStorage,
  ResumeTokenStore,
  type TokenStorage,
} from '../../../src/app/core/multiplayer/resume-token-store';
import { learnsetTable, legalMon, until, flush } from './fixtures';

export { learnsetTable, legalMon, until, flush };
export type { App } from '../../src/app';

/** The app version the spec clients speak (the room accepts whatever the gateway passed). */
export const SPEC_APP_VERSION = 'spec';

const apps: App[] = [];
const clients: OnlineClient[] = [];

/** Starts the composed server on a free port; closed by {@link closeOnlineApps}. */
export async function startOnlineApp(
  options?: AppOptions & { env?: Record<string, string | undefined> },
): Promise<{ app: App; url: string }> {
  setRootLogger(createRootLogger({ level: 'error' }));
  // The default per-IP cap (8) is a DoS guard, not part of these specs; the
  // anti-cheat suite alone opens more concurrent spec clients than that.
  const app = await createApp(
    loadConfig({ PORT: '0', LOG_LEVEL: 'error', MAX_CONNECTIONS_PER_IP: '64', ...options?.env }),
    options,
  );
  apps.push(app);
  return { app, url: `ws://127.0.0.1:${app.running.port}` };
}

/** Closes every app started in this spec file (register in `after`). */
export async function closeOnlineApps(): Promise<void> {
  // Clients first (a spec that threw may have left one connected; its
  // keepalive interval would otherwise keep the process alive).
  while (clients.length > 0) {
    const client = clients.pop()!;
    try {
      await client.close();
    } catch {
      // already gone
    }
  }
  while (apps.length > 0) await apps.pop()!.close();
}

/** The room summary with `code`, or undefined. */
export function roomOf(app: App, code: string): RoomSummary | undefined {
  return app.rooms.summaries().find((room) => room.code === code);
}

/** Waits until the room `code` reports `status`. */
export async function untilRoom(
  app: App,
  code: string,
  status: RoomSummary['status'],
  timeoutMs = 30_000,
): Promise<void> {
  await until(() => roomOf(app, code)?.status === status, timeoutMs);
}

/**
 * Waits until the client received the battle's result: the room reports
 * `finished` in the same server tick the final event is sent, so the client
 * needs a moment for the last frames to arrive.
 */
export async function untilOutcome(client: OnlineClient, timeoutMs = 10_000): Promise<void> {
  await until(() => [...client.eventsBySeq.values()].some((event) => event.patch?.outcome != null), timeoutMs);
}

/**
 * The answer the scripted clients give (AC: "always the first legal option"):
 * the first move, else the first switch, else nothing per position; the first
 * party option on a pick.
 */
export function firstLegalAnswer(request: WireRequest): WireAnswer {
  if (request.kind === 'commands') {
    return {
      kind: 'commands',
      cmds: request.requests.map((req) => {
        const move = req.moves[0];
        if (move) return { kind: 'move', moveId: move.moveId, target: null };
        const to = req.switches[0];
        return to === undefined ? null : { kind: 'switch', to };
      }),
    };
  }
  return { kind: 'pick', partyIdx: request.options[0] };
}

/** The log keys of one battle event's log line (nested joins flattened). */
export function logKeysOf(line: LogLine | null | undefined): string[] {
  if (!line) return [];
  if ('join' in line) return line.join.flatMap(logKeysOf);
  return [line.key];
}

/** One battle event reduced to what a stream comparison needs: seq, call, log keys. */
export function eventSignature(event: BattleEvent): string {
  const call = event.call ? event.call.m : '-';
  return `${event.seq}|${call}|${logKeysOf(event.patch?.log).join(',')}`;
}

/** A request message as the sessions hand it to the battle page. */
export interface RecordedRequest {
  battle?: string;
  request: WireRequest;
}

export interface OnlineClientOptions {
  readonly name: string;
  readonly avatarId?: string;
  /**
   * Hook called for every request. Return true when the spec handled it;
   * otherwise the client answers with the first legal option.
   */
  readonly onRequest?: (client: OnlineClient, msg: RecordedRequest) => boolean;
  /** Extra storage for the resume tokens (a rejoining client can inherit one). */
  readonly storage?: TokenStorage;
}

/**
 * One client of the online specs: the app's real `ServerTransport` (global
 * WebSocket) with a `ClientSession` riding on a `ServerTransportView`, wired
 * exactly like `OnlineSessionService.enterRoom` does. Records welcomes,
 * start, requests and the (deduplicated) event stream; the raw sockets stay
 * reachable so specs can send hostile frames or cut the connection.
 */
export class OnlineClient {
  readonly transport: ServerTransport;
  private readonly view: ServerTransportView;
  readonly tokenStore: ResumeTokenStore;
  private readonly opts: OnlineClientOptions;
  session: ClientSession | null = null;

  readonly welcomes: WelcomeMessage[] = [];
  readonly lobbies: { seats: { seat: number; teamPreview: unknown; ready: boolean }[] }[] = [];
  readonly requests: RecordedRequest[] = [];
  readonly teamRejections: string[] = [];
  startConfig: EngineConfig | null = null;
  /** Every battle event by seq (a reattach resends missed events; deduplicated here). */
  readonly eventsBySeq = new Map<number, BattleEvent>();
  /** Every socket this client opened (one per reconnect), with its close code once closed. */
  readonly sockets: { ws: WebSocket; closeCode: number | null }[] = [];

  constructor(url: string, opts: OnlineClientOptions) {
    this.opts = opts;
    clients.push(this);
    this.tokenStore = new ResumeTokenStore(opts.storage ?? new MemoryTokenStorage());
    this.transport = new ServerTransport({
      url,
      wireFormat: 'msgpack',
      appVersion: SPEC_APP_VERSION,
      name: opts.name,
      avatarId: opts.avatarId ?? 'red',
      tokens: this.tokenStore,
      openSocket: (target) => this.openSocket(target),
    });
    this.view = new ServerTransportView(this.transport);
  }

  get seat(): number {
    return this.welcomes.at(-1)?.seat ?? -1;
  }

  get lastSocket(): WebSocket {
    const last = this.sockets.at(-1);
    if (!last) throw new Error('client never connected');
    return last.ws;
  }

  /** `true` once the last socket was closed by the server or the network. */
  get dropped(): boolean {
    const last = this.sockets.at(-1);
    return !!last && last.ws.readyState === WebSocket.CLOSED;
  }

  /** The close code of the last socket, once it closed (1008 = policy). */
  get lastCloseCode(): number | null {
    return this.sockets.at(-1)?.closeCode ?? null;
  }

  /** The event stream signature (sorted by seq). */
  signature(): string[] {
    return [...this.eventsBySeq.keys()].sort((a, b) => a - b).map((seq) => eventSignature(this.eventsBySeq.get(seq)!));
  }

  /** Opens the connection (idempotent; the transport also opens on demand). */
  async open(): Promise<void> {
    await this.transport.open();
  }

  /** Creates a room and joins it; resolves with the first welcome. */
  async hostRoom(
    mode: 'pvp-1v1' | 'coop',
    format: 'singles' | 'doubles' = mode === 'coop' ? 'doubles' : 'singles',
    visibility: 'public' | 'private' = 'private',
  ): Promise<WelcomeMessage> {
    const code = await this.transport.createRoom({ mode, format, visibility });
    return this.joinCode(code);
  }

  /** Joins (or reattaches) the room `code`; resolves with the welcome. */
  async joinCode(code: string): Promise<WelcomeMessage> {
    await this.open();
    const session = new ClientSession({
      transport: this.view,
      role: 'client',
      name: this.opts.name,
      avatarId: this.opts.avatarId ?? 'red',
      appVersion: SPEC_APP_VERSION,
      target: {
        sessionId: code,
        transport: 'online',
        hostName: '',
        mode: 'pvp-1v1',
        format: 'singles',
        maxSeats: 2,
        advertisedAt: Date.now(),
      },
      graceMs: WEB_GRACE_MS,
    });
    session.joined$.subscribe((welcome) => this.welcomes.push(welcome));
    session.teamRejected$.subscribe((reason) => this.teamRejections.push(reason));
    session.lobby$.subscribe((msg) => this.lobbies.push(msg as { seats: { seat: number; teamPreview: unknown; ready: boolean }[] }));
    session.start$.subscribe((config) => (this.startConfig = config));
    session.events$.subscribe((msg) => {
      for (const event of msg.events) this.eventsBySeq.set(event.seq, event);
    });
    session.requests$.subscribe((msg) => {
      const recorded: RecordedRequest = { battle: msg.battle, request: msg.request };
      this.requests.push(recorded);
      if (this.opts.onRequest?.(this, recorded)) return;
      this.answer(recorded);
    });
    this.session = session;
    return session.join();
  }

  /** Sends the scripted first-legal answer for one request. */
  answer(requested: RecordedRequest): void {
    this.session?.sendAnswer(requested.request.requestId, firstLegalAnswer(requested.request), requested.battle);
  }

  setTeam(team: unknown): void {
    this.session?.setTeam(team);
  }

  setReady(on: boolean): void {
    this.session?.setReady(on);
  }

  /** Sends one raw message object on the current socket (msgpack binary). */
  sendRaw(obj: unknown): void {
    this.lastSocket.send(encode(obj, 'msgpack'));
  }

  /**
   * Cuts the current socket without closing the transport: the connection
   * drops, and the transport reconnects (rejoining with its resumeToken).
   */
  dropSocket(): void {
    this.lastSocket.close();
  }

  /**
   * Drops for good: cut the socket, then close transport and session so
   * nothing reconnects — the seat waits out its grace period alone.
   */
  dropForGood(): void {
    try {
      this.lastSocket.close();
    } catch {
      // already gone
    }
    this.transport.close();
    void this.session?.close().catch(() => undefined);
    this.session = null;
  }

  /** Graceful close: `leave` to the room, then transport down. */
  async close(): Promise<void> {
    if (this.session !== null) {
      await this.session.close().catch(() => undefined);
      this.session = null;
    }
    await this.transport.close().catch(() => undefined);
  }

  private openSocket(target: string): WebSocket {
    const ws = new WebSocket(target);
    const entry = { ws, closeCode: null as number | null };
    this.sockets.push(entry);
    ws.addEventListener('close', (ev: CloseEvent) => {
      entry.closeCode = ev.code;
    });
    return ws;
  }
}

/** Creates one connected client (no room yet). */
export async function connectClient(url: string, opts: OnlineClientOptions): Promise<OnlineClient> {
  const client = new OnlineClient(url, opts);
  await client.open();
  return client;
}

/**
 * Two clients in a battle room of the app: host creates, guest joins by code,
 * both send a strictly legal one-Pokémon team, wait for the lobby previews and
 * ready up — the room auto-starts the battle.
 */
export async function makeBattleRoom(
  url: string,
  opts: {
    mode?: 'pvp-1v1' | 'coop';
    format?: 'singles' | 'doubles';
    species?: [string, string];
    host?: OnlineClientOptions;
    guest?: OnlineClientOptions;
  } = {},
): Promise<{ code: string; host: OnlineClient; guest: OnlineClient }> {
  const mode = opts.mode ?? 'pvp-1v1';
  const format = opts.format ?? (mode === 'coop' ? 'doubles' : 'singles');
  const species = opts.species ?? ['blastoise', 'charizard'];
  const table = await learnsetTable();
  const host = new OnlineClient(url, { name: 'Anna', ...opts.host });
  const hostWelcome = await host.hostRoom(mode, format);
  const code = hostWelcome.sessionId;
  const guest = new OnlineClient(url, { name: 'Ben', ...opts.guest });
  await guest.joinCode(code);
  for (const [client, id] of [
    [host, species[0]],
    [guest, species[1]],
  ] as const) {
    client.setTeam([legalMon(table, id!)]);
  }
  await until(
    () =>
      host.lobbies.length > 0 &&
      host.lobbies.at(-1)!.seats.filter((s) => s.seat > 0).every((s) => s.teamPreview !== null),
    15_000,
  );
  host.setReady(true);
  guest.setReady(true);
  return { code, host, guest };
}


