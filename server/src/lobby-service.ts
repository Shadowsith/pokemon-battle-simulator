/**
 * Online lobby (docs/multiplayer-server-concept.md, section E; plan task
 * W2-C): the in-memory player and public-room lists, one `lobbySnapshot` per
 * `enterLobby`, and batched `lobbyDelta` messages (at most one per client per
 * flush interval) with a revision number. A client that sees a revision gap
 * re-sends `enterLobby` and receives a fresh snapshot (the resync path).
 *
 * Room changes arrive through the shared `LobbyEvents` interface (the room
 * manager, W2-B, holds a `LobbyEvents` reference); player changes come from
 * the gateway (W2-A) and the matchmaking service. Nothing is persisted.
 */

import type { BattleFormat } from '../../src/app/core/battle/battle-format';
import { DEFAULT_TRAINER_AVATAR } from '../../src/app/core/models/trainer.model';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type {
  LobbyDeltaMessage,
  LobbyPlayer,
  LobbyRoom,
  LobbySnapshotMessage,
  OnlineMode,
} from '../../src/app/core/multiplayer/protocol-online';
import { ONLINE_MODES, onlineSideOf } from '../../src/app/core/multiplayer/protocol-online';
import type {
  Connection,
  LobbyEvents,
  RoomSummary,
} from './contracts';
import { ServerLogger } from './logger';
import {
  foldName,
  NameRules,
  DEFAULT_NAME_RULES,
  stripAiMarker,
  uniqueName,
  validateAvatarId,
  validateProfileName,
  withAiMarker,
} from './names';
import { Scheduler, SystemScheduler } from './lobby/clock';

export interface LobbyOptions {
  /** Players sent in one snapshot (doc: 200, "the first 200"). */
  maxPlayers: number;
  /** Open rooms sent in one snapshot, newest first (doc: 100). */
  maxOpenRooms: number;
  /** Running rooms sent in one snapshot, longest running first (doc: 100). */
  maxRunningRooms: number;
  /** Delta batching interval per client (doc: 500 ms). */
  flushIntervalMs: number;
  nameRules: NameRules;
  /**
   * Folded names that are owned by accounts (`users.nickname_folded`). A guest
   * joining or renaming gets a suffixed name instead, so no guest can pass for
   * a registered player. A signed-in player's own name is excluded by the
   * lobby (the account owns it).
   */
  registeredNames?: () => ReadonlySet<string>;
}

export const DEFAULT_LOBBY_OPTIONS: LobbyOptions = {
  maxPlayers: 200,
  maxOpenRooms: 100,
  maxRunningRooms: 100,
  flushIntervalMs: 500,
  nameRules: DEFAULT_NAME_RULES,
};

/** Result of a `setProfile` request; `name` is the unique display name. */
export type SetProfileResult =
  | { ok: true; name: string; avatarId: string }
  | { ok: false; reason: 'name' | 'avatar'; details: string };

/** Search info of a queued player (`LobbyPlayer.search`). */
export interface PlayerSearch {
  mode: OnlineMode;
  format: BattleFormat;
  since: number;
}

/** One tracked room: the wire view plus lobby-side list metadata. */
interface RoomRecord {
  room: LobbyRoom;
  addedAt: number;
  /** Clock value when the room was first seen running; sets the sort order. */
  runningSince?: number;
  /** Currently visible in the lists (false: private, unsupported, finished). */
  listed: boolean;
}

/** One tracked player: the wire view plus the folded name (uniqueness). */
interface PlayerRecord {
  player: LobbyPlayer;
  /** Folded uniqueness base, i.e. the name without the AI marker. */
  folded: string;
  /** The device id from `hello`; reconnects with the same id replace the old record. */
  clientId: string | undefined;
}

/** Online modes the lobby can list (`LobbyRoom.mode` is `OnlineMode`). */
const LISTED_MODES: readonly OnlineMode[] = ONLINE_MODES;

/** Type guard: only rooms with an `OnlineMode` mode can be listed (M1). */
function isListedSummary(summary: RoomSummary): summary is RoomSummary & { mode: OnlineMode } {
  return (LISTED_MODES as readonly string[]).includes(summary.mode);
}

/**
 * Builds the wire view of a room summary. The creator sits first
 * (`summary.seats[0]`); `startedAt` comes from the lobby clock because
 * `RoomSummary` carries no timestamp.
 */
function lobbyRoomOf(
  summary: RoomSummary & { mode: OnlineMode },
  addedAt: number,
  runningSince: number | undefined,
): LobbyRoom {
  const owner = summary.seats[0];
  const running = summary.status === 'running';
  return {
    code: summary.code,
    ownerId: owner?.playerId ?? '',
    ownerName: owner?.name ?? '',
    ownerAvatarId: owner?.avatarId ?? DEFAULT_TRAINER_AVATAR,
    mode: summary.mode,
    format: summary.format,
    seatsTaken: summary.seatsTaken,
    seatsTotal: summary.seatsTotal,
    state: running ? 'running' : summary.seatsTaken >= summary.seatsTotal ? 'full' : 'waiting',
    ...(running
      ? {
          participants: summary.seats.map((seat, index) => ({
            playerId: seat.playerId,
            name: seat.name,
            avatarId: seat.avatarId,
            side: onlineSideOf(summary.mode, index),
          })),
          startedAt: runningSince ?? addedAt,
        }
      : {}),
  };
}

/** True when a summary belongs in the lobby lists at all. */
function listable(summary: RoomSummary): boolean {
  return summary.visibility === 'public' && summary.status !== 'finished' && isListedSummary(summary);
}

export class LobbyService implements LobbyEvents {
  private static readonly log = ServerLogger.for('LobbyService');

  private readonly options: LobbyOptions;
  private readonly scheduler: Scheduler;
  private readonly players = new Map<string, PlayerRecord>();
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly subscribers = new Map<string, Connection>();
  private readonly queueCounts = new Map<string, number>();
  /** Room code → the player ids seated (and connected) in it, for the player status. */
  private readonly roomMembers = new Map<string, Set<string>>();
  /** Coalesced, not yet flushed player ops, in occurrence order. */
  private readonly pendingPlayers = new Map<string, { kind: 'add' | 'update'; player: LobbyPlayer }>();
  private readonly pendingPlayersRemoved = new Set<string>();
  private readonly pendingRooms = new Map<string, { kind: 'add' | 'update'; room: LobbyRoom }>();
  private readonly pendingRoomsRemoved = new Set<string>();
  /** Number of deltas published so far; also the snapshot revision. */
  private rev = 0;
  private readonly cancelFlush: () => void;

  constructor(options: Partial<LobbyOptions> = {}, scheduler: Scheduler = new SystemScheduler()) {
    this.options = { ...DEFAULT_LOBBY_OPTIONS, ...options };
    this.scheduler = scheduler;
    // The flush callback runs guarded (REVIEW-OS-W2-security n2): a throw is
    // logged, never an uncaught exception that kills the process.
    this.cancelFlush = scheduler.every(this.options.flushIntervalMs, () => {
      try {
        this.flush();
      } catch (err) {
        LobbyService.log.error('flush', 'lobby flush failed', { err });
      }
    });
  }

  dispose(): void {
    this.cancelFlush();
    this.subscribers.clear();
  }

  // --- player lifecycle (gateway / router, W2-A) ----------------------------

  /** Registers an online connection as a lobby player; idempotent. */
  addPlayer(conn: Connection): LobbyPlayer {
    const existing = this.players.get(conn.id);
    if (existing) return existing.player;
    // No reconcile by `clientId` here: a live connection is never removed
    // for another one with the same device id (a duplicated browser tab
    // shares it, and the first tab would silently lose the lobby). A stale
    // connection of a reconnecting device is probed and dropped by the
    // gateway (`Gateway.probeTwins`), which removes its player.
    const name = this.uniqueDisplayName(
      conn.profile.name,
      conn.profile.ai !== undefined,
      // A signed-in player owns their nickname; only guests are pushed aside.
      conn.profile.guest ? undefined : foldName(stripAiMarker(conn.profile.name)),
    );
    const avatarId = validateAvatarId(conn.profile.avatarId).ok
      ? conn.profile.avatarId
      : DEFAULT_TRAINER_AVATAR;
    const ai = conn.profile.ai;
    const record: PlayerRecord = {
      player: {
        id: conn.id,
        name,
        avatarId,
        guest: conn.profile.guest,
        status: this.memberStatus(conn.id),
        ...(ai === undefined ? {} : { ai }),
      },
      folded: foldName(stripAiMarker(name)),
      clientId: conn.clientId,
    };
    this.players.set(conn.id, record);
    this.publishPlayer(record.player, 'add');
    LobbyService.log.debug('addPlayer', 'player online', { players: this.players.size });
    return record.player;
  }

  /** Removes a connection's player (disconnect); also unsubscribes it. */
  removePlayer(conn: Connection): void {
    this.playerRemoved(conn.id);
  }

  /** `setProfile`: validates, makes the name unique, publishes the change. */
  setProfile(conn: Connection, name: string, avatarId: string): SetProfileResult {
    const record = this.players.get(conn.id);
    if (!record) return { ok: false, reason: 'name', details: 'Spieler ist nicht angemeldet' };
    // A signed-in player's name comes from the account (gateway): renaming
    // would only last until the next hello, so the lobby refuses it here.
    if (!conn.profile.guest) {
      return { ok: false, reason: 'name', details: 'Der Name gehört zu einem Konto' };
    }
    // The AI marker belongs to the server (protocol-online.ts, AiPlayer): a
    // rename of an AI player keeps it, a human cannot send one at all.
    const ai = conn.profile.ai !== undefined;
    const nameCheck = validateProfileName(stripAiMarker(name), this.options.nameRules);
    if (!nameCheck.ok) return { ok: false, reason: 'name', details: nameCheck.details };
    const avatarCheck = validateAvatarId(avatarId);
    if (!avatarCheck.ok) return { ok: false, reason: 'avatar', details: avatarCheck.details };
    const unique = withAiMarker(
      uniqueName(nameCheck.name, this.takenFolded(record.player.id), this.options.nameRules.maxLength),
      ai,
    );
    record.player = { ...record.player, name: unique, avatarId };
    record.folded = foldName(stripAiMarker(unique));
    // Rooms and the queue read the connection's profile (seat name / sprite
    // in the battle); without this a renamed player kept fighting under the
    // hello's name.
    conn.updateProfile(unique, avatarId);
    this.publishPlayer(record.player, 'update');
    return { ok: true, name: unique, avatarId };
  }

  /** Status change by the matchmaking service / room manager ('searching' …). */
  setPlayerStatus(conn: Connection, status: LobbyPlayer['status'], search?: PlayerSearch): void {
    const record = this.players.get(conn.id);
    if (!record) return;
    record.player = {
      ...record.player,
      status,
      search: status === 'searching' ? search : undefined,
    };
    this.publishPlayer(record.player, 'update');
  }

  /** The lobby's display record of a connection (display name is unique). */
  playerOf(conn: Connection): LobbyPlayer | undefined {
    return this.players.get(conn.id)?.player;
  }

  // --- subscription (protocol: enterLobby / leaveLobby) ----------------------

  /** `enterLobby`: fresh snapshot (also the resync path after a rev gap). */
  enterLobby(conn: Connection): void {
    this.addPlayer(conn);
    this.subscribers.set(conn.id, conn);
    // selfId: the client marks its own entry ("Du") even when the server
    // shortened or suffixed its name.
    conn.send({ ...this.snapshot(), selfId: conn.id });
  }

  /** `leaveLobby`: stop the deltas; the player stays listed with its status. */
  leaveLobby(conn: Connection): void {
    this.subscribers.delete(conn.id);
  }

  // --- LobbyEvents (room manager W2-B; player events from the router) --------

  roomAdded(summary: RoomSummary): void {
    this.syncMembers(summary);
    if (!isListedSummary(summary)) return;
    const listed = listable(summary);
    const addedAt = this.scheduler.now();
    this.rooms.set(summary.code, {
      room: lobbyRoomOf(summary, addedAt, undefined),
      addedAt,
      runningSince: summary.status === 'running' ? addedAt : undefined,
      listed,
    });
    const record = this.rooms.get(summary.code)!;
    if (listed) this.publishRoom(record.room, 'add');
  }

  roomChanged(summary: RoomSummary): void {
    this.syncMembers(summary);
    if (!isListedSummary(summary)) return;
    const record = this.rooms.get(summary.code);
    if (!record) return;
    if (summary.status === 'running' && record.runningSince === undefined) {
      record.runningSince = this.scheduler.now();
    }
    const wasListed = record.listed;
    const listed = listable(summary);
    const room = lobbyRoomOf(summary, record.addedAt, record.runningSince);
    record.room = room;
    record.listed = listed;
    if (listed) this.publishRoom(room, 'update');
    // A removal is only published when the room was actually listed before
    // (REVIEW-OS-W2-code m1).
    else if (wasListed) this.publishRoomRemoved(summary.code);
  }

  roomRemoved(code: string): void {
    this.dropMembers(code);
    const record = this.rooms.get(code);
    if (!record) return;
    this.rooms.delete(code);
    if (record.listed) this.publishRoomRemoved(code);
  }

  playerChanged(player: LobbyPlayer): void {
    const record = this.players.get(player.id);
    if (!record) return;
    record.player = { ...player };
    record.folded = foldName(stripAiMarker(player.name));
    this.publishPlayer(record.player, 'update');
  }

  playerRemoved(playerId: string): void {
    if (!this.players.has(playerId)) return;
    this.players.delete(playerId);
    this.subscribers.delete(playerId);
    // The removal is always published when the addition already flushed; when
    // both happen inside one flush window the pending add is dropped and the
    // removal rides along (clients ignore removals of unknown ids, and a
    // snapshot taken in between needs the removal — REVIEW-OS-W2-code m1).
    this.pendingPlayers.delete(playerId);
    this.pendingPlayersRemoved.add(playerId);
    LobbyService.log.debug('playerRemoved', 'player offline', { players: this.players.size });
  }

  // --- player status from room membership ------------------------------------

  /**
   * Keeps the players' status in step with the rooms (private ones included):
   * a seated, connected player is 'room' while the room waits and 'battle'
   * while it fights; whoever is no longer seated goes back to 'lobby'.
   */
  private syncMembers(summary: RoomSummary): void {
    const status: LobbyPlayer['status'] = summary.status === 'running' ? 'battle' : 'room';
    const now = new Set(summary.seats.filter((seat) => seat.connected).map((seat) => seat.playerId));
    const before = this.roomMembers.get(summary.code) ?? new Set<string>();
    for (const id of before) {
      if (!now.has(id)) this.memberLeft(id, summary.code);
    }
    if (now.size === 0) this.roomMembers.delete(summary.code);
    else this.roomMembers.set(summary.code, now);
    for (const id of now) this.setStatusById(id, status);
  }

  /** The status of a player that (re)appears: seated somewhere, or in the lobby. */
  private memberStatus(playerId: string): LobbyPlayer['status'] {
    for (const [code, members] of this.roomMembers) {
      if (members.has(playerId)) return this.rooms.get(code)?.room.state === 'running' ? 'battle' : 'room';
    }
    return 'lobby';
  }

  private dropMembers(code: string): void {
    const members = this.roomMembers.get(code);
    this.roomMembers.delete(code);
    for (const id of members ?? []) this.memberLeft(id, code);
  }

  /** A player left the room `code`: back to 'lobby' unless another room seats them. */
  private memberLeft(playerId: string, code: string): void {
    for (const [other, members] of this.roomMembers) {
      if (other !== code && members.has(playerId)) return;
    }
    const record = this.players.get(playerId);
    if (record && (record.player.status === 'room' || record.player.status === 'battle')) {
      this.setStatusById(playerId, 'lobby');
    }
  }

  private setStatusById(playerId: string, status: LobbyPlayer['status']): void {
    const record = this.players.get(playerId);
    if (!record || record.player.status === status) return;
    record.player = { ...record.player, status, search: undefined };
    this.publishPlayer(record.player, 'update');
  }

  // --- queue counts (matchmaking service) -------------------------------------

  /** `queueCounts` of the snapshot, keyed `"<mode>/<format>"`. */
  setQueueCount(mode: OnlineMode, format: BattleFormat, count: number): void {
    const key = `${mode}/${format}`;
    if (count > 0) this.queueCounts.set(key, count);
    else this.queueCounts.delete(key);
  }

  // --- snapshot ----------------------------------------------------------------

  /** A fresh snapshot; the same content every `enterLobby` receives. */
  snapshot(): LobbySnapshotMessage {
    const open = [...this.rooms.values()]
      .filter((record) => record.listed && record.room.state !== 'running')
      .sort((a, b) => b.addedAt - a.addedAt) // newest first
      .map((record) => record.room)
      .slice(0, this.options.maxOpenRooms);
    const running = [...this.rooms.values()]
      .filter((record) => record.listed && record.room.state === 'running')
      .sort((a, b) => (a.runningSince ?? a.addedAt) - (b.runningSince ?? b.addedAt)) // longest first
      .map((record) => record.room)
      .slice(0, this.options.maxRunningRooms);
    return {
      v: PROTOCOL_VERSION,
      t: 'lobbySnapshot',
      players: [...this.players.values()].map((record) => record.player).slice(0, this.options.maxPlayers),
      rooms: [...open, ...running],
      rev: this.rev,
      queueCounts: Object.fromEntries(this.queueCounts),
    };
  }

  // --- delta batching ------------------------------------------------------------

  /** Queues a player op; an `add` that is already pending stays an `add`. */
  private publishPlayer(player: LobbyPlayer, kind: 'add' | 'update'): void {
    const pending = this.pendingPlayers.get(player.id);
    this.pendingPlayers.set(player.id, { kind: pending?.kind === 'add' ? 'add' : kind, player });
    this.pendingPlayersRemoved.delete(player.id);
  }

  private publishRoom(room: LobbyRoom, kind: 'add' | 'update'): void {
    const pending = this.pendingRooms.get(room.code);
    this.pendingRooms.set(room.code, { kind: pending?.kind === 'add' ? 'add' : kind, room });
    this.pendingRoomsRemoved.delete(room.code);
  }

  private publishRoomRemoved(code: string): void {
    this.pendingRooms.delete(code);
    this.pendingRoomsRemoved.add(code);
  }

  /**
   * One flush tick: coalesces the pending ops into at most one `lobbyDelta`
   * per client and bumps the revision once. Empty ticks publish nothing.
   */
  private flush(): void {
    if (
      this.pendingPlayers.size === 0 &&
      this.pendingPlayersRemoved.size === 0 &&
      this.pendingRooms.size === 0 &&
      this.pendingRoomsRemoved.size === 0
    ) {
      return;
    }
    this.rev++;
    const delta: LobbyDeltaMessage = { v: PROTOCOL_VERSION, t: 'lobbyDelta', rev: this.rev };
    const added = [...this.pendingPlayers.values()].filter((op) => op.kind === 'add').map((op) => op.player);
    const updated = [...this.pendingPlayers.values()].filter((op) => op.kind === 'update').map((op) => op.player);
    if (added.length > 0) delta.playersAdded = added;
    if (updated.length > 0) delta.playersUpdated = updated;
    if (this.pendingPlayersRemoved.size > 0) delta.playersRemoved = [...this.pendingPlayersRemoved];
    const roomsAdded = [...this.pendingRooms.values()].filter((op) => op.kind === 'add').map((op) => op.room);
    const roomsUpdated = [...this.pendingRooms.values()].filter((op) => op.kind === 'update').map((op) => op.room);
    if (roomsAdded.length > 0) delta.roomsAdded = roomsAdded;
    if (roomsUpdated.length > 0) delta.roomsUpdated = roomsUpdated;
    if (this.pendingRoomsRemoved.size > 0) delta.roomsRemoved = [...this.pendingRoomsRemoved];
    for (const conn of this.subscribers.values()) conn.send(delta);
    this.pendingPlayers.clear();
    this.pendingPlayersRemoved.clear();
    this.pendingRooms.clear();
    this.pendingRoomsRemoved.clear();
  }

  /** Folded names of everyone but `exceptId` (used for suffixing). */
  private takenFolded(exceptId?: string, exceptFolded?: string): Set<string> {
    const taken = new Set<string>();
    for (const [id, record] of this.players) {
      if (id !== exceptId) taken.add(record.folded);
    }
    for (const folded of this.options.registeredNames?.() ?? []) {
      if (folded !== exceptFolded) taken.add(folded);
    }
    return taken;
  }

  /**
   * A validated, unique display name for a freshly connected player. The
   * uniqueness base never contains the AI marker, so "Ahsoka" and "Ahsoka
   * (AI)" cannot coexist; the marker is appended afterwards
   * (`AI_NAME_SUFFIX`, appended by the server only).
   */
  private uniqueDisplayName(rawName: string, ai: boolean, ownFolded?: string): string {
    const check = validateProfileName(stripAiMarker(rawName), this.options.nameRules);
    const base = check.ok ? check.name : 'Gast';
    return withAiMarker(
      uniqueName(base, this.takenFolded(undefined, ownFolded), this.options.nameRules.maxLength),
      ai,
    );
  }
}
