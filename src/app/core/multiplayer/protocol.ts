import { BattleFormat } from '../battle/battle-format';
import {
  BattleEvent,
  CoopRunChoice,
  EngineCommand,
  EngineConfig,
  MultiplayerMode,
  NpcMon,
  SlotRef,
  TeamPreview,
  WireAnswer,
  WireRequest
} from '../battle/engine/events';
import { TeamPokemon } from '../models/team.model';
import { knownNatureId } from '../models/nature.model';
import type { TournamentConfig } from '../models/tournament.model';
import { MgButtonInput, MinigameEvent, MinigameResult, MinigameStartConfig } from '../minigames/minigame-types';
import { PeerId } from './transport';

/**
 * The multiplayer wire protocol (docs/multiplayer-concept.md, section E):
 * versioned JSON messages. Every envelope carries `v` (protocol version) and
 * `t` (message type). `encodeMessage` / `decodeMessage` convert between
 * messages and the bytes a {@link MultiplayerTransport} moves; the LAN back
 * end additionally frames the bytes (framing.ts).
 */

// Bumped to 6 with the online server (protocol-online.ts): the lobby / queue /
// room messages and `welcome.resumeToken`. The LAN paths are unchanged; peers
// need equal versions anyway.
export const PROTOCOL_VERSION = 6;

// The online additions (lobby, queue, room, session lifecycle) live in
// protocol-online.ts and are re-exported here.
export * from './protocol-online';
import type { AiPlayer, OnlineClientMessage, OnlineHostMessage } from './protocol-online';

// --- lobby -----------------------------------------------------------------

/** One seat in the lobby list sent by the host. */
export interface LobbySeat {
  seat: number;
  /** Transport peer id; null for the host's own seat. */
  peer: PeerId | null;
  name: string;
  avatarId: string;
  teamPreview: TeamPreview | null;
  ready: boolean;
  connected: boolean;
  /** Minigame mode: the species this seat picked (dex number). */
  species?: number;
}

/** One spectator in the lobby list sent by the host (a peer without a seat). */
export interface LobbySpectator {
  name: string;
  avatarId: string;
  connected: boolean;
}

// --- client → host -----------------------------------------------------------

export interface HelloMessage {
  v: number;
  t: 'hello';
  protocol: number;
  appVersion: string;
  name: string;
  avatarId: string;
  /** Stable per joining device, so the host can give a reconnecting guest its seat back. */
  clientId?: string;
  /** 'spectator' joins without a seat (lobby spectators); default 'player'. */
  role?: 'player' | 'spectator';
  /**
   * Declares this connection as an AI agent (agent-mcp). The server then keeps
   * the model in the lobby entry and appends " (AI)" to the display name;
   * omitting it means a human player.
   */
  ai?: AiPlayer;
  /**
   * Session JWT of a signed-in account (`/auth/session`). Optional: without it
   * the connection plays as a guest. The server verifies it here, so the name
   * and the "guest" marker of the lobby entry come from the account, not from
   * the client.
   */
  sessionToken?: string;
}
export interface SetTeamMessage {
  v: number;
  t: 'setTeam';
  /** Validated host-side (team-validation.ts); unknown here. */
  team: unknown;
}
export interface ReadyMessage {
  v: number;
  t: 'ready';
  on: boolean;
}
/** A seat confirms it wants a rematch after the battle ended. */
export interface RematchMessage {
  v: number;
  t: 'rematch';
  on: boolean;
}
/**
 * Back to the lobby after a battle ended. A guest asks the host for it; the
 * host then reopens the lobby (every seat unready, no battle running) and sends
 * it to every guest, so all devices leave the result screen together.
 */
export interface ToLobbyMessage {
  v: number;
  t: 'toLobby';
}
/** The answer to a {@link RequestMessage}. */
export interface CommandMessage {
  v: number;
  t: 'command';
  /** Which battle this answer belongs to (parallel tournament battles). */
  battle?: string;
  requestId: string;
  answer: WireAnswer;
}
export interface AckMessage {
  v: number;
  t: 'ack';
  battle?: string;
  seq: number;
}
export interface PongMessage {
  v: number;
  t: 'pong';
}
/** Sent on a clean close, so the other side ends the battle at once instead of waiting out the grace period. */
export interface LeaveMessage {
  v: number;
  t: 'leave';
}

/**
 * A spectator asks the host for a fresh snapshot of `battle` (default 'main'),
 * e.g. after switching the watched side. Seats do not need it: their
 * reconnect catch-up is driven by the host.
 */
export interface ResyncMessage {
  v: number;
  t: 'resync';
  battle?: string;
}

/** Tournament: this seat wants to fight its open match (the final: the host starts it once both did). */
export interface TournamentFightMessage {
  v: number;
  t: 'tournamentFight';
  round: number;
  index: number;
}
/** Tournament: the outcome of this seat's NPC match, played on its own device. */
export interface TournamentReportMessage {
  v: number;
  t: 'tournamentReport';
  round: number;
  index: number;
  won: boolean;
}

/** Minigame mode: this seat picked its Pokémon (cosmetic only). */
export interface MgPickMessage {
  v: number;
  t: 'mgPick';
  species: number;
}
/** Minigame mode: this seat's button presses since the last message (the host stamps slot and step). */
export interface MgInputMessage {
  v: number;
  t: 'mgInput';
  inputs: MgButtonInput[];
}

export type ClientMessage =
  | HelloMessage
  | TournamentFightMessage
  | TournamentReportMessage
  | MgPickMessage
  | MgInputMessage
  | SetTeamMessage
  | ReadyMessage
  | RematchMessage
  | ToLobbyMessage
  | CommandMessage
  | AckMessage
  | PongMessage
  | LeaveMessage
  | OnlineClientMessage
  | ResyncMessage;

// --- host → client -----------------------------------------------------------

export interface WelcomeMessage {
  v: number;
  t: 'welcome';
  sessionId: string;
  seat: number;
  /** Online server: opaque token to reattach this seat after a drop. */
  resumeToken?: string;
  /** True when the joining peer was accepted as a spectator (seat -1). */
  spectator?: boolean;
}
export interface RejectMessage {
  v: number;
  t: 'reject';
  reason: string;
}
export interface LobbyMessage {
  v: number;
  t: 'lobby';
  mode: MultiplayerMode;
  format: BattleFormat;
  seats: LobbySeat[];
  /** The spectators watching this session (a peer without a seat). */
  spectators?: LobbySpectator[];
  /** Coop run: the challenge and region. */
  run?: CoopRunChoice;
  /** Tournament: the host's settings (size, opponent rules). */
  tournament?: TournamentConfig;
  /** Minigame mode: the game id the host chose. */
  game?: string;
}
export interface TeamRejectedMessage {
  v: number;
  t: 'teamRejected';
  reason: string;
}
export interface StartMessage {
  v: number;
  t: 'start';
  /** Which battle this starts ('main' outside tournaments, "round:index" in one). */
  battle?: string;
  config: EngineConfig;
}
export interface EventsMessage {
  v: number;
  t: 'events';
  battle?: string;
  fromSeq: number;
  events: BattleEvent[];
}
export interface RequestMessage {
  v: number;
  t: 'request';
  battle?: string;
  request: WireRequest;
}
export interface SnapshotMessage {
  v: number;
  t: 'snapshot';
  battle?: string;
  seq: number;
  /** Opaque engine view state for a reconnecting client. */
  view: unknown;
}
export interface PingMessage {
  v: number;
  t: 'ping';
  seq: number;
}
export interface RunStateMessage {
  v: number;
  t: 'runState';
  run: unknown;
  carry: unknown;
}

/** Tournament: the whole tournament (entrants + bracket), sent after every change; the guest sanitizes it. */
export interface TournamentStateMessage {
  v: number;
  t: 'tournament';
  state: unknown;
}

/** Minigame mode: a round starts (game, seed, lanes). Sent like a battle's `start`. */
export interface MgStartMessage {
  v: number;
  t: 'mgStart';
  config: MinigameStartConfig;
}
/** Minigame mode: one simulated step on the host (events plus the full view for this guest). */
export interface MgFrameMessage {
  v: number;
  t: 'mgFrame';
  step: number;
  events: MinigameEvent[];
  view: unknown;
}
/** Minigame mode: the round is over; the host's final ranking. */
export interface MgEndMessage {
  v: number;
  t: 'mgEnd';
  results: MinigameResult[];
}

export type HostMessage =
  | TournamentStateMessage
  | MgStartMessage
  | MgFrameMessage
  | MgEndMessage
  | WelcomeMessage
  | RejectMessage
  | LobbyMessage
  | TeamRejectedMessage
  | StartMessage
  | EventsMessage
  | RequestMessage
  | SnapshotMessage
  | PingMessage
  | RunStateMessage
  | ToLobbyMessage
  | LeaveMessage
  | OnlineHostMessage;

export type Message = ClientMessage | HostMessage;

// --- codec -------------------------------------------------------------------

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeMessage(msg: Message): Uint8Array {
  return encoder.encode(JSON.stringify(msg));
}

/** Decode one message; null when the bytes are not a valid protocol message. */
export function decodeMessage(bytes: Uint8Array): Message | null {
  let raw: unknown;
  try {
    raw = JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
  return guardMessage(raw);
}

// --- validation ----------------------------------------------------------------

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === 'string';
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const bool = (x: unknown): x is boolean => typeof x === 'boolean';
const arr = Array.isArray;

const MODES: readonly MultiplayerMode[] = ['pvp-1v1', 'pvp-2v2', 'coop', 'coop-run', 'tournament', 'minigame'];

const SLOT_REF = /^[po][01]$/;
const isSlotRef = (x: unknown): x is SlotRef => str(x) && SLOT_REF.test(x);

function isEngineCommand(x: unknown): x is EngineCommand {
  if (!isObj(x)) return false;
  if (x['kind'] === 'move') return str(x['moveId']) && (x['target'] === null || isSlotRef(x['target']));
  if (x['kind'] === 'switch') return num(x['to']) && x['to'] >= 0;
  return false;
}

function isTeamPreview(x: unknown): x is TeamPreview {
  return (
    isObj(x) &&
    num(x['count']) &&
    arr(x['species']) &&
    x['species'].every(num) &&
    arr(x['items']) &&
    x['items'].every((i) => i === null || str(i))
  );
}

function isLobbySeat(x: unknown): x is LobbySeat {
  return (
    isObj(x) &&
    num(x['seat']) &&
    (x['peer'] === null || str(x['peer'])) &&
    str(x['name']) &&
    str(x['avatarId']) &&
    (x['teamPreview'] === null || isTeamPreview(x['teamPreview'])) &&
    bool(x['ready']) &&
    bool(x['connected']) &&
    (x['species'] === undefined || num(x['species']))
  );
}

/** A spectator entry of the lobby list (name, avatar, connection state). */
export function isLobbySpectator(x: unknown): x is LobbySpectator {
  return isObj(x) && str(x['name']) && str(x['avatarId']) && bool(x['connected']);
}

/** The mgStart payload (minigame-types.ts); the guest trusts the host and only shape-checks. */
function isMgStartConfig(x: unknown): x is MinigameStartConfig {
  return (
    isObj(x) &&
    str(x['game']) &&
    str(x['seed']) &&
    (x['difficulty'] === 'easy' || x['difficulty'] === 'normal' || x['difficulty'] === 'hard') &&
    arr(x['seats']) &&
    x['seats'].every(
      (s) =>
        isObj(s) && num(s['slot']) && num(s['species']) && str(s['kind']) && num(s['seat']) && str(s['name']) && str(s['avatarId']),
    )
  );
}

function isMgEvent(x: unknown): x is MinigameEvent {
  return isObj(x) && str(x['kind']) && (x['slot'] === undefined || num(x['slot'])) && (x['value'] === undefined || num(x['value']));
}

/** One coop NPC party member on the wire (species, moves, item, optional nature). */
function isNpcMon(x: unknown): x is NpcMon {
  return (
    isObj(x) &&
    num(x['speciesNum']) &&
    str(x['name']) &&
    arr(x['types']) &&
    x['types'].every(str) &&
    arr(x['moves']) &&
    x['moves'].every(str) &&
    (x['item'] === null || str(x['item'])) &&
    (x['nature'] === undefined || knownNatureId(x['nature']) !== undefined)
  );
}

function isEngineConfig(x: unknown): x is EngineConfig {
  if (!isObj(x)) return false;
  return (
    str(x['sessionId']) &&
    str(x['mode']) &&
    (x['format'] === 'singles' || x['format'] === 'doubles') &&
    str(x['seed']) &&
    arr(x['seats']) &&
    isObj(x['teams']) &&
    (x['npc'] === undefined ||
      (isObj(x['npc']) &&
        str(x['npc']['avatarId']) &&
        (x['npc']['name'] === undefined || str(x['npc']['name'])) &&
        arr(x['npc']['team']) &&
        x['npc']['team'].every(isNpcMon)))
  );
}

const isPartyIdx = (x: unknown): x is number => num(x) && x >= 0;

function isWireCommandRequest(x: unknown): boolean {
  return (
    isObj(x) &&
    isSlotRef(x['slot']) &&
    arr(x['moves']) &&
    x['moves'].every(
      (o) => isObj(o) && str(o['moveId']) && (o['pp'] === null || num(o['pp'])) && (o['locked'] === null || str(o['locked']))
    ) &&
    arr(x['switches']) &&
    x['switches'].every(isPartyIdx)
  );
}

function isRequest(x: unknown): x is WireRequest {
  if (!isObj(x) || !str(x['requestId']) || !num(x['afterSeq'])) return false;
  switch (x['kind']) {
    case 'commands':
      return bool(x['announce']) && arr(x['requests']) && x['requests'].every(isWireCommandRequest);
    case 'replacement':
    case 'baton':
    case 'pivot':
      return isSlotRef(x['slot']) && arr(x['options']) && x['options'].every(isPartyIdx);
    default:
      return false;
  }
}

function isAnswer(x: unknown): x is WireAnswer {
  if (!isObj(x)) return false;
  switch (x['kind']) {
    case 'commands':
      return arr(x['cmds']) && x['cmds'].every((c) => c === null || isEngineCommand(c));
    case 'pick':
      return num(x['partyIdx']);
    case 'forfeit':
      return true;
    default:
      return false;
  }
}

/** Events are only shape-checked: they come from the trusted host and are just replayed. */
function isBattleEvent(x: unknown): x is BattleEvent {
  return isObj(x) && num(x['seq']) && (x['call'] === null || (isObj(x['call']) && str(x['call']['m'])));
}

function guardMessage(raw: unknown): Message | null {
  if (!isObj(raw) || raw['v'] !== PROTOCOL_VERSION || !str(raw['t'])) return null;
  const msg = raw as unknown as Message;
  switch (msg.t) {
    case 'hello':
      return num(raw['protocol']) &&
        str(raw['appVersion']) &&
        str(raw['name']) &&
        str(raw['avatarId']) &&
        (raw['clientId'] === undefined || str(raw['clientId'])) &&
        (raw['role'] === undefined || raw['role'] === 'player' || raw['role'] === 'spectator')
        ? (msg as HelloMessage)
        : null;
    case 'setTeam':
      return 'team' in raw ? (msg as SetTeamMessage) : null;
    case 'ready':
      return bool(raw['on']) ? (msg as ReadyMessage) : null;
    case 'rematch':
      return bool(raw['on']) ? (msg as RematchMessage) : null;
    case 'command':
      return (raw['battle'] === undefined || str(raw['battle'])) && str(raw['requestId']) && isAnswer(raw['answer'])
        ? (msg as CommandMessage)
        : null;
    case 'ack':
      return (raw['battle'] === undefined || str(raw['battle'])) && num(raw['seq']) ? (msg as AckMessage) : null;
    case 'pong':
      return msg as PongMessage;
    case 'leave':
      return msg as LeaveMessage;
    case 'toLobby':
      return msg as ToLobbyMessage;
    case 'resync':
      return raw['battle'] === undefined || str(raw['battle']) ? (msg as ResyncMessage) : null;
    case 'welcome':
      return str(raw['sessionId']) && num(raw['seat']) && (raw['spectator'] === undefined || bool(raw['spectator']))
        ? (msg as WelcomeMessage)
        : null;
    case 'reject':
      return str(raw['reason']) ? (msg as RejectMessage) : null;
    case 'lobby':
      return MODES.includes(raw['mode'] as MultiplayerMode) &&
        (raw['format'] === 'singles' || raw['format'] === 'doubles') &&
        arr(raw['seats']) &&
        raw['seats'].every(isLobbySeat) &&
        (raw['spectators'] === undefined || (arr(raw['spectators']) && raw['spectators'].every(isLobbySpectator))) &&
        (raw['game'] === undefined || str(raw['game']))
        ? (msg as LobbyMessage)
        : null;
    case 'teamRejected':
      return str(raw['reason']) ? (msg as TeamRejectedMessage) : null;
    case 'start':
      return (raw['battle'] === undefined || str(raw['battle'])) && isEngineConfig(raw['config'])
        ? (msg as StartMessage)
        : null;
    case 'events':
      return (raw['battle'] === undefined || str(raw['battle'])) &&
        num(raw['fromSeq']) &&
        arr(raw['events']) &&
        raw['events'].every(isBattleEvent)
        ? (msg as EventsMessage)
        : null;
    case 'request':
      return (raw['battle'] === undefined || str(raw['battle'])) && isRequest(raw['request'])
        ? (msg as RequestMessage)
        : null;
    case 'snapshot':
      return (raw['battle'] === undefined || str(raw['battle'])) && num(raw['seq']) && 'view' in raw
        ? (msg as SnapshotMessage)
        : null;
    case 'ping':
      return num(raw['seq']) ? (msg as PingMessage) : null;
    case 'tournament':
      return 'state' in raw ? (msg as TournamentStateMessage) : null;
    case 'tournamentFight':
      return num(raw['round']) && num(raw['index']) ? (msg as TournamentFightMessage) : null;
    case 'tournamentReport':
      return num(raw['round']) && num(raw['index']) && bool(raw['won']) ? (msg as TournamentReportMessage) : null;
    case 'runState':
      return 'run' in raw && 'carry' in raw ? (msg as RunStateMessage) : null;
    case 'mgPick':
      return num(raw['species']) ? (msg as MgPickMessage) : null;
    case 'mgInput':
      return arr(raw['inputs']) &&
        raw['inputs'].every((i) => isObj(i) && str(i['button']) && (i['kind'] === 'down' || i['kind'] === 'up'))
        ? (msg as MgInputMessage)
        : null;
    case 'mgStart':
      return isMgStartConfig(raw['config']) ? (msg as MgStartMessage) : null;
    case 'mgFrame':
      return num(raw['step']) && arr(raw['events']) && raw['events'].every(isMgEvent) && 'view' in raw
        ? (msg as MgFrameMessage)
        : null;
    case 'mgEnd':
      return arr(raw['results']) && raw['results'].every((r) => isObj(r) && num(r['slot']) && num(r['score']) && num(r['place']))
        ? (msg as MgEndMessage)
        : null;
    default:
      return null;
  }
}

/** Teams travel as plain data; this is the JSON shape after sanitizeMon. */
export type WireTeam = TeamPokemon[];
