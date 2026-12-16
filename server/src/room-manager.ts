/**
 * `RoomManager` (plan online-server.md, W2-B): owns every room, hands out the
 * unique room codes, enforces one open room per player, routes validated
 * inbound messages (the gateway hands them over after the Valibot layer) and
 * broadcasts `serverShutdown` before the process goes away. Implements the
 * `RoomFactory` / `MessageRouter` contracts of `contracts.ts` so the gateway
 * (W2-A) and the lobby / matchmaking services (W2-C) code against it.
 */

import type { NpcTrainer } from '../../src/app/core/battle/engine/events';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { DexSource } from '../../src/app/core/multiplayer/dex-source';
import type {
  Connection,
  CreateRoomOptions,
  InboundMessage,
  LobbyEvents,
  MessageRouter,
  PrivateMatchOptions,
  RoomFactory,
  RoomHandle,
  RoomSummary,
} from './contracts';
import { ServerLogger } from './logger';
import { generateRoomCode } from './room-code';
import { Room, type RoomBattleDeps, type RoomLimits } from './room';
import type { RoomClock } from './room/clock';
import { SystemClock } from './room/clock';
import { loadLearnsets, resolveLearnsetsPath } from './room/room-dex';
import { rollNpcTrainer } from './room/npc-team';

/** Why a create / join / close request failed (the protocol's roomError reasons). */
export type RoomErrorReason = 'notFound' | 'full' | 'started' | 'limit';

/** Thrown for a failed room request; the router turns it into a `roomError`. */
export class RoomRequestError extends Error {
  constructor(readonly reason: RoomErrorReason, message: string) {
    super(message);
    this.name = 'RoomRequestError';
  }
}

/** What a room is created from (given to the deps / npc providers). */
export interface RoomCreateInfo {
  code: string;
  mode: CreateRoomOptions['mode'];
  format: CreateRoomOptions['format'];
  visibility: CreateRoomOptions['visibility'];
}

export interface RoomManagerOptions {
  readonly limits: RoomLimits;
  /** The client app version rooms accept; the gateway checked the protocol. */
  readonly appVersion?: string;
  /** Learnset source; defaults to the learnsets file, loaded once. */
  readonly dex?: DexSource;
  /** Data directory override for the learnsets file (config `DATA_DIR`). */
  readonly dataDir?: string;
  /** Injected clock so specs run cleanup with `node:test` fake timers. */
  readonly clock?: RoomClock;
  /** Engine services, per room; defaults to fresh instances. */
  readonly deps?: RoomBattleDeps | ((info: RoomCreateInfo) => RoomBattleDeps);
  /** NPC roll for coop rooms; defaults to the server's minimal roller. */
  readonly npc?: (size: number) => NpcTrainer;
  readonly log?: ServerLogger;
  /** Lobby notifications (W2-C): room added / changed / removed. */
  readonly events?: LobbyEvents;
}

const DEFAULT_APP_VERSION = '0.0.0'; // matches the app's APP_VERSION

/**
 * Hard-limit key: the connection id, never the client-supplied `clientId`
 * (REVIEW-OS-A-security #2: `clientId` is public — it used to be published in
 * room summaries — so keying one-open-room on it lets a second connection
 * saying hello with a victim's `clientId` block the victim's `createRoom`).
 */
function playerKey(conn: Connection): string {
  return conn.id;
}

export class RoomManager implements RoomFactory, MessageRouter {
  private readonly log: ServerLogger;
  private readonly rooms = new Map<string, Room>();
  /** Room code → the owning player's key (survives the owner's reattach). */
  private readonly ownerKeyByRoom = new Map<string, string>();
  /** One open room per player: player key → their open room. */
  private readonly openRoomByPlayer = new Map<string, Room>();
  /** The room a connection currently sits in. */
  private readonly roomByConn = new Map<string, Room>();

  /** Number of live rooms (diagnostics: `DEBUG_CLIENT`). */
  get roomCount(): number {
    return this.rooms.size;
  }

  constructor(private readonly opts: RoomManagerOptions) {
    this.log = opts.log ?? ServerLogger.for('RoomManager');
  }

  // --- RoomFactory -------------------------------------------------------------

  async createRoom(owner: Connection, opts: CreateRoomOptions): Promise<RoomHandle> {
    const open = this.openRoomByPlayer.get(playerKey(owner));
    if (open) {
      this.log.warn('createRoom', 'player already has an open room', { conn: owner.id });
      throw new RoomRequestError('limit', 'one open room per player');
    }
    // Creating a room leaves the room the connection sat in so far.
    this.leaveCurrent(owner);
    const room = await this.newRoom(owner, {
      mode: opts.mode,
      format: opts.format,
      visibility: opts.visibility,
    });
    this.openRoomByPlayer.set(playerKey(owner), room);
    this.opts.events?.roomAdded(room.summary());
    return room;
  }

  async createPrivateMatch(a: Connection, b: Connection, opts: PrivateMatchOptions): Promise<RoomHandle> {
    // A matched player leaves the room they sat in and gives up a waiting
    // room of their own (REVIEW-OS-W2-code m4, REVIEW-OS-W2-security m6).
    // Refusing the match instead would requeue both at the front and fail the
    // same pair again on every tick, blocking the whole queue.
    for (const conn of [a, b]) {
      this.leaveCurrent(conn);
      const open = this.openRoomByPlayer.get(playerKey(conn));
      if (open) {
        open.leave(conn);
        this.openRoomByPlayer.delete(playerKey(conn));
      }
    }
    const room = await this.newRoom(a, {
      mode: opts.mode,
      format: opts.format,
      visibility: 'private',
      teams: opts.teams,
    });
    this.opts.events?.roomAdded(room.summary());
    if (room.attach(b)) this.roomByConn.set(b.id, room); // `newRoom` already seated the first player
    return room;
  }

  // --- room requests -------------------------------------------------------------

  /** `joinRoom { code, resumeToken? }`: unknown rooms and tokens answer `notFound`. */
  joinRoom(conn: Connection, code: string, resumeToken?: string): void {
    const room = this.rooms.get(code);
    if (!room) {
      this.log.info('joinRoom', 'unknown room', {});
      throw new RoomRequestError('notFound', 'unknown room');
    }
    // Joining another room releases the connection's previous room
    // (REVIEW-OS-W2-code m3).
    const current = this.roomByConn.get(conn.id);
    if (current && current !== room) this.leaveCurrent(conn);
    if (room.attach(conn, resumeToken)) this.roomByConn.set(conn.id, room);
  }

  /** `closeRoom`: only the creator closes; anyone else learns nothing. */
  closeRoom(conn: Connection, code: string): void {
    const room = this.rooms.get(code);
    if (!room || this.ownerKeyByRoom.get(code) !== playerKey(conn)) {
      throw new RoomRequestError('notFound', 'unknown room');
    }
    room.close('owner');
  }

  // --- MessageRouter -------------------------------------------------------------

  /**
   * One validated inbound message. The room slice (`createRoom`, `joinRoom`,
   * `closeRoom`) is handled here; everything else goes to the room the
   * connection sits in. Lobby and queue messages are the lobby service's
   * (W2-C), not routed here.
   */
  route(conn: Connection, msg: InboundMessage): void {
    try {
      switch (msg.t) {
        case 'createRoom':
          void this.createRoom(conn, { mode: msg.mode, format: msg.format, visibility: msg.visibility })
            .then((room) => {
              // `newRoom` already mapped the owner's connection to the room.
              conn.send({ v: PROTOCOL_VERSION, t: 'roomCreated', code: room.code });
            })
            .catch((err) => this.sendError(conn, err));
          return;
        case 'joinRoom':
          try {
            this.joinRoom(conn, msg.code, msg.resumeToken);
          } catch (err) {
            this.sendError(conn, err);
          }
          return;
        case 'closeRoom':
          try {
            this.closeRoom(conn, msg.code);
          } catch (err) {
            this.sendError(conn, err);
          }
          return;
        default: {
          const room = this.roomByConn.get(conn.id);
          if (!room) {
            this.log.debug('route', 'message outside a room ignored', { t: msg.t });
            return;
          }
          room.handle(conn, msg);
          // A graceful `leave` (the socket stays open for the lobby): the room
          // detached the connection (drop-with-grace path), now free its room
          // membership and one-open-room slot instead of waiting for the
          // socket close.
          if (msg.t === 'leave') this.leaveRoom(conn, room);
        }
      }
    } catch (err) {
      this.log.error('route', 'routing failed', { err });
    }
  }

  /**
   * The connection moves on to another room: it leaves its current one for
   * good (a waiting room frees the seat at once instead of holding it for a
   * reconnect that never comes).
   */
  private leaveCurrent(conn: Connection): void {
    const current = this.roomByConn.get(conn.id);
    if (!current) return;
    current.leave(conn);
    this.leaveRoom(conn, current);
  }

  /** A graceful `leave`: free the connection's room membership and one-open-room slot. */
  private leaveRoom(conn: Connection, room: Room): void {
    this.roomByConn.delete(conn.id);
    if (this.openRoomByPlayer.get(playerKey(conn)) === room) {
      this.openRoomByPlayer.delete(playerKey(conn));
    }
  }

  /** The gateway closed a connection: release it from its room. */
  detach(conn: Connection): void {
    const room = this.roomByConn.get(conn.id);
    if (!room) return;
    this.roomByConn.delete(conn.id);
    room.detach(conn);
  }

  /** `MessageRouter.connectionClosed`: the room-side half is `detach`. */
  connectionClosed(conn: Connection): void {
    this.detach(conn);
  }

  /** The room a connection sits in, if any (the lobby asks for profiles). */
  roomOf(conn: Connection): RoomHandle | undefined {
    return this.roomByConn.get(conn.id);
  }

  /** Every live room's summary (the lobby snapshot; W2-C filters visibility). */
  summaries(): RoomSummary[] {
    return [...this.rooms.values()].map((room) => room.summary());
  }

  /**
   * Graceful shutdown (SIGTERM, wired by `main.ts` in W2-A): every room tells
   * its players `serverShutdown` and closes.
   */
  async shutdown(): Promise<void> {
    for (const room of [...this.rooms.values()]) {
      room.notifyShutdown();
      room.close('shutdown');
    }
    this.rooms.clear();
    this.ownerKeyByRoom.clear();
    this.openRoomByPlayer.clear();
    this.roomByConn.clear();
  }

  // --- internals -----------------------------------------------------------------

  private async newRoom(
    owner: Connection,
    info: Omit<RoomCreateInfo, 'code'> & { teams?: { a: unknown; b: unknown } },
  ): Promise<Room> {
    // Global room cap (REVIEW-OS-W2-security m3): defense in depth behind the
    // one-open-room-per-player rule.
    if (this.rooms.size >= this.opts.limits.maxRooms) {
      throw new RoomRequestError('limit', 'room cap reached');
    }
    const code = generateRoomCode((candidate) => this.rooms.has(candidate));
    // The learnsets file loads once per process; both the dex and the default
    // NPC roller are derived from it. The path resolves for the bundled build
    // too (REVIEW-OS-W2-code M2).
    const learnsets = await loadLearnsets(
      this.opts.dataDir !== undefined ? resolveLearnsetsPath({ dataDir: this.opts.dataDir }) : undefined,
    );
    const deps =
      typeof this.opts.deps === 'function'
        ? this.opts.deps({ code, ...info })
        : this.opts.deps;
    const npc = this.opts.npc ?? ((size: number) => rollNpcTrainer(size, { table: learnsets.table }));
    const room = new Room({
      code,
      mode: info.mode,
      // The app's lobby host forces doubles for coop and 2 vs 2 (two trainers
      // per side); the room mirrors that, whatever the create message claimed.
      format: info.mode === 'coop' || info.mode === 'pvp-2v2' ? 'doubles' : info.format,
      visibility: info.visibility,
      owner,
      appVersion: this.opts.appVersion ?? DEFAULT_APP_VERSION,
      dex: this.opts.dex ?? learnsets.dex,
      limits: this.opts.limits,
      teams: info.teams,
      clock: this.opts.clock ?? new SystemClock(),
      deps,
      npc,
      log: this.log,
      callbacks: {
        changed: (summary) => this.onChanged(room, summary),
        closed: (closedCode) => this.onClosed(room, closedCode),
      },
    });
    this.rooms.set(code, room);
    this.ownerKeyByRoom.set(code, playerKey(owner));
    this.roomByConn.set(owner.id, room);
    await room.open();
    room.attach(owner);
    this.log.info('newRoom', 'room created', { code, mode: info.mode });
    return room;
  }

  private onChanged(room: Room, summary: RoomSummary): void {
    this.opts.events?.roomChanged(summary);
    // The player may open a new room once theirs is no longer waiting.
    const ownerKey = this.ownerKeyByRoom.get(room.code) ?? playerKey(room.owner);
    if (summary.status !== 'open' && this.openRoomByPlayer.get(ownerKey) === room) {
      this.openRoomByPlayer.delete(ownerKey);
    }
  }

  private onClosed(room: Room, code: string): void {
    this.rooms.delete(code);
    const ownerKey = this.ownerKeyByRoom.get(code) ?? playerKey(room.owner);
    this.ownerKeyByRoom.delete(code);
    if (this.openRoomByPlayer.get(ownerKey) === room) {
      this.openRoomByPlayer.delete(ownerKey);
    }
    for (const [connId, known] of this.roomByConn) {
      if (known === room) this.roomByConn.delete(connId);
    }
    this.opts.events?.roomRemoved(code);
  }

  private sendError(conn: Connection, err: unknown): void {
    if (err instanceof RoomRequestError) {
      conn.send({ v: PROTOCOL_VERSION, t: 'roomError', reason: err.reason });
      return;
    }
    this.log.error('sendError', 'unexpected room error', { err });
    conn.send({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'notFound' });
  }
}
