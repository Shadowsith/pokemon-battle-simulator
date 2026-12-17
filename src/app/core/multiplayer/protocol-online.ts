import { BattleFormat } from '../battle/battle-format';

/**
 * Online-server protocol additions (docs/multiplayer-server-concept.md,
 * section D): lobby, random battle queue, rooms and session lifecycle. These
 * messages travel over `ServerTransport` with the same `{ v, t }` envelope as
 * protocol.ts; that file re-exports this one.
 */

/** Online modes (a subset of MultiplayerMode). */
export type OnlineMode = 'pvp-1v1' | 'pvp-2v2' | 'coop';

/** Every online mode, in the order the dialogs offer them. */
export const ONLINE_MODES: readonly OnlineMode[] = ['pvp-1v1', 'pvp-2v2', 'coop'];

/** Players an online room of `mode` seats (2 vs 2: four, else two). */
export function onlineRoomSeats(mode: OnlineMode): number {
  return mode === 'pvp-2v2' ? 4 : 2;
}

/**
 * The side the `index`-th player of a room (in seat order) fights on: coop
 * keeps both on the player side, 2 vs 2 puts the first two against the next two.
 */
export function onlineSideOf(mode: OnlineMode, index: number): 'player' | 'opponent' {
  if (mode === 'coop') return 'player';
  if (mode === 'pvp-2v2') return index < 2 ? 'player' : 'opponent';
  return index === 0 ? 'player' : 'opponent';
}

/** Doc: the server rejects older apps with this reason. */
export type RejectReason = 'outdated' | (string & {});

// --- shared shapes -------------------------------------------------------------

/** One player in the online lobby list. */
export interface LobbyPlayer {
  /** Random per-connection id, never the account or provider id. */
  id: string;
  name: string;
  avatarId: string;
  guest: boolean;
  status: 'lobby' | 'searching' | 'room' | 'battle';
  /** Only while status is 'searching': what they are queuing for. */
  search?: { mode: OnlineMode; format: BattleFormat; since: number };
  /** Set for an AI agent (MCP player); its `name` then ends with " (AI)". */
  ai?: AiPlayer;
}

/**
 * An AI player: a connection that plays through the agent MCP and therefore
 * has to say which model it is (`hello.ai`). The server keeps the model in the
 * lobby entry (badge) and appends " (AI)" to the display name, so the marker
 * cannot be dropped by a client.
 */
export interface AiPlayer {
  /** Reported model label, e.g. "Claude Opus 4.5" or "DeepSeek 4.1 Flash". */
  model: string;
}

/** One room as the lobby lists it (code only included for public rooms). */
export interface LobbyRoom {
  code: string;
  ownerId: string;
  ownerName: string;
  ownerAvatarId: string;
  mode: OnlineMode;
  format: BattleFormat;
  seatsTaken: number;
  seatsTotal: number;
  state: 'waiting' | 'full' | 'running';
  /** Only for running games. */
  participants?: { playerId: string; name: string; avatarId: string; side: 'player' | 'opponent'; npc?: boolean }[];
  startedAt?: number;
  progress?: string;
}

// --- client → server -----------------------------------------------------------

/** Subscribe to the online lobby; answered with one lobbySnapshot. */
export interface EnterLobbyMessage {
  v: number;
  t: 'enterLobby';
}
/** Unsubscribe from the lobby (the player stays listed with their status). */
export interface LeaveLobbyMessage {
  v: number;
  t: 'leaveLobby';
}
/** Change nickname / sprite while in the lobby. */
export interface SetProfileMessage {
  v: number;
  t: 'setProfile';
  name: string;
  avatarId: string;
}
/** Queue for a random battle with this mode / format / team. */
export interface QueueJoinMessage {
  v: number;
  t: 'queueJoin';
  mode: OnlineMode;
  format: BattleFormat;
  /** Validated server-side (team-validation.ts); unknown here. */
  team: unknown;
}
/** Leave the random battle queue (answered with queueStatus idle). */
export interface QueueLeaveMessage {
  v: number;
  t: 'queueLeave';
}
/** Create a room and move into it (one open room per player). */
export interface CreateRoomMessage {
  v: number;
  t: 'createRoom';
  mode: OnlineMode;
  format: BattleFormat;
  visibility: 'public' | 'private';
}
/** Join a room by code, or reattach after a drop with the resumeToken. */
export interface JoinRoomMessage {
  v: number;
  t: 'joinRoom';
  code: string;
  resumeToken?: string;
}
/** Close a room (its creator or the server on cleanup). */
export interface CloseRoomMessage {
  v: number;
  t: 'closeRoom';
  code: string;
}

export type OnlineClientMessage =
  | EnterLobbyMessage
  | LeaveLobbyMessage
  | SetProfileMessage
  | QueueJoinMessage
  | QueueLeaveMessage
  | CreateRoomMessage
  | JoinRoomMessage
  | CloseRoomMessage;

// --- server → client -----------------------------------------------------------

/** The full lobby state, sent on enterLobby and after a rev gap. */
export interface LobbySnapshotMessage {
  v: number;
  t: 'lobbySnapshot';
  players: LobbyPlayer[];
  rooms: LobbyRoom[];
  /** Revision of this snapshot; the first delta carries rev + 1. */
  rev: number;
  /** How many players are searching per queue, keyed `"<mode>/<format>"`. */
  queueCounts: Record<string, number>;
  /**
   * The receiving player's own id in `players` (optional: older servers
   * omit it, and the client then matches its entry by name and sprite).
   */
  selfId?: string;
}

/** One batched lobby change; rev increases by one per delta. */
export interface LobbyDeltaMessage {
  v: number;
  t: 'lobbyDelta';
  rev: number;
  playersAdded?: LobbyPlayer[];
  playersUpdated?: LobbyPlayer[];
  playersRemoved?: string[];
  roomsAdded?: LobbyRoom[];
  roomsUpdated?: LobbyRoom[];
  /** Room codes removed since the last delta. */
  roomsRemoved?: string[];
}

/** State of the player's random battle search. */
export interface QueueStatusMessage {
  v: number;
  t: 'queueStatus';
  state: 'searching' | 'idle' | 'timeout';
  mode?: OnlineMode;
  format?: BattleFormat;
  waitingSince?: number;
  searchingCount?: number;
  /** Requeued at the front of the queue after a match fell through. */
  requeued?: boolean;
  /** True on the "no match yet — keep searching?" prompt after 3 minutes. */
  prompt?: boolean;
}

/** A match was found; the battle starts after the countdown. */
export interface MatchFoundMessage {
  v: number;
  t: 'matchFound';
  roomCode: string;
  mode: OnlineMode;
  format: BattleFormat;
  players: { playerId: string; name: string; avatarId: string; side: 'player' | 'opponent' }[];
  /** Coop vs NPC: the server-rolled opponent. */
  npc?: { name: string; avatarId: string };
  startsInMs: number;
}

/** The queue request failed; the player never entered the queue. */
export interface QueueErrorMessage {
  v: number;
  t: 'queueError';
  reason: 'team' | 'busy' | 'unsupportedMode' | 'limit';
  details?: string;
}

/** The room was created; the creator (and joiners) now sit in it. */
export interface RoomCreatedMessage {
  v: number;
  t: 'roomCreated';
  code: string;
}

/** A create / join / close request failed. */
export interface RoomErrorMessage {
  v: number;
  t: 'roomError';
  reason: 'notFound' | 'full' | 'started' | 'limit';
}

/** Broadcast before the server goes away (SIGTERM): reconnect later. */
export interface ServerShutdownMessage {
  v: number;
  t: 'serverShutdown';
}

/**
 * Diagnostics the server sends once after an accepted `hello`, only when it
 * runs with `DEBUG_CLIENT=true` (server/README.md). Meant for debugging a
 * deployment (origin, proxy, IP resolution, limits) from the client side; the
 * client only logs it. Never carries tokens or secrets.
 */
export interface ServerDebugInfo {
  server: {
    node: string;
    protocol: number;
    wireFormat: 'msgpack' | 'json';
    logLevel: string;
    /** ISO time the server process started. */
    startedAt: string;
    uptimeSec: number;
    /** Server clock at the time of the message (ISO), for clock skew checks. */
    now: string;
  };
  connection: {
    id: string;
    /** Client IP after the trusted proxy rules. */
    ip: string;
    /** TCP peer address (the proxy when there is one). */
    remoteAddress: string;
    /** Whether the TCP peer is listed in `TRUSTED_PROXIES`. */
    viaTrustedProxy: boolean;
    origin: string | null;
    userAgent: string | null;
    forwardedFor: string | null;
    realIp: string | null;
    host: string | null;
    clientId: string | null;
    appVersion: string;
    /** Name / avatar after the server's validation (guest fallbacks applied). */
    name: string;
    avatarId: string;
  };
  config: {
    /** Empty: every origin is accepted. */
    allowedOrigins: string[];
    trustedProxyCount: number;
    limits: Record<string, number>;
  };
  stats: {
    connections: number;
    connectionsFromIp: number;
    rooms: number | null;
  };
}

export interface ServerDebugMessage {
  v: number;
  t: 'serverDebug';
  info: ServerDebugInfo;
}

export type OnlineHostMessage =
  | ServerDebugMessage
  | LobbySnapshotMessage
  | LobbyDeltaMessage
  | QueueStatusMessage
  | MatchFoundMessage
  | QueueErrorMessage
  | RoomCreatedMessage
  | RoomErrorMessage
  | ServerShutdownMessage;

/** Every online message in both directions. */
export type OnlineMessage = OnlineClientMessage | OnlineHostMessage;
