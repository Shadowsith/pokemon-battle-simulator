/**
 * Interfaces the Wave 2 server modules (gateway, rooms, lobby, matchmaking)
 * code against, so they can be built in parallel. All message types come from
 * the shared protocol modules (`protocol.ts` re-exports `protocol-online.ts`;
 * the shared `WelcomeMessage` already carries the optional `resumeToken`).
 */

import type { BattleFormat } from '../../src/app/core/battle/battle-format';
import type { NpcTrainer } from '../../src/app/core/battle/engine/events';
import type {
  ClientMessage,
  HostMessage,
  WelcomeMessage,
} from '../../src/app/core/multiplayer/protocol';
import type {
  AiPlayer,
  LobbyPlayer,
  LobbyRoom,
  OnlineClientMessage,
  OnlineHostMessage,
  OnlineMode,
} from '../../src/app/core/multiplayer/protocol-online';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';

export type { LobbyPlayer, LobbyRoom, OnlineClientMessage, OnlineHostMessage, OnlineMode };
export type RoomVisibility = 'public' | 'private';

// --- messages ------------------------------------------------------------------

/** Everything a server can send to a client (the online `welcome` included). */
export type ServerMessage = HostMessage | OnlineHostMessage | WelcomeMessage;
/** Everything a client can send after the schema layer (W1-B) has validated it. */
export type InboundMessage = ClientMessage | OnlineClientMessage;

// --- gateway contracts ---------------------------------------------------------

/** Player identity of a connection (from `hello` / `setProfile`, validated). */
export interface PlayerProfile {
  name: string;
  avatarId: string;
  guest: boolean;
  /**
   * Set when the connection declared itself an AI agent (`hello.ai`); the name
   * then already carries the server's " (AI)" marker.
   */
  ai?: AiPlayer;
}

/** One accepted client connection, owned by the gateway (W2-A). */
export interface Connection {
  /** Connection id, e.g. `c-41`; unique for the process lifetime. */
  readonly id: string;
  /** Client IP (already resolved through trusted proxies). */
  readonly ip: string;
  /** Stable per-device id from `hello`, once known. */
  readonly clientId: string | undefined;
  readonly profile: PlayerProfile;
  /**
   * Applies an accepted `setProfile` (validated, unique display name). Rooms
   * seat a player under `profile`, so a rename must reach it, not only the
   * lobby's player record.
   */
  updateProfile(name: string, avatarId: string): void;
  send(msg: ServerMessage): void;
  close(code: number, reason: string): void;
}

/**
 * Handles plain HTTP requests on the same port as the WebSocket gateway (the
 * login API lives here). `handle` returns false for a path it does not own, so
 * the server can fall through to its 404.
 */
export interface RequestRouter {
  handle(request: IncomingMessage, response: ServerResponse): boolean;
}

/** The HTTP `upgrade` event, handed to the gateway. */
export interface UpgradeContext {
  request: IncomingMessage;
  socket: Duplex;
  head: Buffer;
}

/** Implemented by the gateway (W2-A); main.ts only delegates. */
export interface UpgradeHandler {
  handleUpgrade(ctx: UpgradeContext): void;
}

/** What the gateway calls per validated inbound message. */
export interface MessageRouter {
  route(conn: Connection, msg: InboundMessage): void;
  /**
   * The gateway calls this when a connection's socket closed: rooms start the
   * seat's grace, matchmaking starts its queue grace, the lobby removes the
   * player.
   */
  connectionClosed(conn: Connection): void;
}

// --- room contracts -------------------------------------------------------------

/** Room state for the lobby tabs: open (waiting) / running / finished. */
export type RoomStatus = 'open' | 'running' | 'finished';

/** Seat summary of a room for the lobby lists. */
export interface RoomSeatSummary {
  playerId: string;
  name: string;
  avatarId: string;
  connected: boolean;
}

/** Immutable snapshot of what the lobby shows about a room. */
export interface RoomSummary {
  code: string;
  mode: OnlineMode;
  format: BattleFormat;
  visibility: RoomVisibility;
  status: RoomStatus;
  seatsTaken: number;
  seatsTotal: number;
  seats: readonly RoomSeatSummary[];
}

/** Options of `createRoom`. */
export interface CreateRoomOptions {
  mode: OnlineMode;
  format: BattleFormat;
  visibility: RoomVisibility;
}

/** Options of a matchmaking-created private room. */
export interface PrivateMatchOptions {
  mode: OnlineMode;
  format: BattleFormat;
  /**
   * The teams validated at `queueJoin` (player `a` / `b`), handed to the room
   * so the battle can auto-start after the `matchFound` countdown without the
   * clients resending `setTeam` / `ready`.
   */
  teams?: { a: unknown; b: unknown };
}

/** A room as the room manager (W2-B) exposes it. */
export interface RoomHandle {
  readonly code: string;
  readonly mode: OnlineMode;
  readonly format: BattleFormat;
  readonly visibility: RoomVisibility;
  /** The server-rolled NPC of a coop room (sent as `matchFound.npc`). */
  readonly npcTrainer?: NpcTrainer;
  /** Snapshot for the lobby (players, seats, status). */
  summary(): RoomSummary;
  /** Seat a connection; `resumeToken` reattaches the seat it belongs to. */
  attach(conn: Connection, resumeToken?: string): void;
  detach(conn: Connection): void;
  /** One validated inbound message from an attached connection. */
  handle(conn: Connection, msg: InboundMessage): void;
  /**
   * Matchmaking handoff: start the battle from the handed-over teams once the
   * `matchFound` countdown ends (optional; the room may also start when both
   * seats sent `setTeam` + `ready`).
   */
  startMatch?(): void;
  /** Close the room; every attached connection is notified. */
  close(reason: string): void;
}

/** Room creation, implemented by the room manager (W2-B). */
export interface RoomFactory {
  createRoom(owner: Connection, opts: CreateRoomOptions): Promise<RoomHandle>;
  /** A matchmaking match: both players already seated, private room. */
  createPrivateMatch(a: Connection, b: Connection, opts: PrivateMatchOptions): Promise<RoomHandle>;
}

// --- lobby contracts ---------------------------------------------------------------

/** Events the lobby service (W2-C) emits; room and player changes. */
export interface LobbyEvents {
  roomAdded(room: RoomSummary): void;
  roomChanged(room: RoomSummary): void;
  roomRemoved(code: string): void;
  playerChanged(player: LobbyPlayer): void;
  playerRemoved(playerId: string): void;
}
