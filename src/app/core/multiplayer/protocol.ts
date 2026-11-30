import { BattleFormat } from '../battle/battle-format';
import {
  BattleEvent,
  EngineCommand,
  EngineConfig,
  MultiplayerMode,
  Request,
  SlotRef,
  TeamPreview
} from '../battle/engine/events';
import { TeamPokemon } from '../models/team.model';
import { PeerId } from './transport';

/**
 * The multiplayer wire protocol (docs/multiplayer-concept.md, section E):
 * versioned JSON messages. Every envelope carries `v` (protocol version) and
 * `t` (message type). `encodeMessage` / `decodeMessage` convert between
 * messages and the bytes a {@link MultiplayerTransport} moves; the LAN back
 * end additionally frames the bytes (framing.ts).
 */

export const PROTOCOL_VERSION = 1;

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
}

// --- client → host -----------------------------------------------------------

export interface HelloMessage {
  v: number;
  t: 'hello';
  protocol: number;
  appVersion: string;
  name: string;
  avatarId: string;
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
export interface CommandMessage {
  v: number;
  t: 'command';
  requestId: string;
  slot: SlotRef;
  cmd: EngineCommand;
}
export interface AckMessage {
  v: number;
  t: 'ack';
  seq: number;
}
export interface PongMessage {
  v: number;
  t: 'pong';
}

export type ClientMessage =
  | HelloMessage
  | SetTeamMessage
  | ReadyMessage
  | CommandMessage
  | AckMessage
  | PongMessage;

// --- host → client -----------------------------------------------------------

export interface WelcomeMessage {
  v: number;
  t: 'welcome';
  sessionId: string;
  seat: number;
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
}
export interface TeamRejectedMessage {
  v: number;
  t: 'teamRejected';
  reason: string;
}
export interface StartMessage {
  v: number;
  t: 'start';
  config: EngineConfig;
}
export interface EventsMessage {
  v: number;
  t: 'events';
  fromSeq: number;
  events: BattleEvent[];
}
export interface RequestMessage {
  v: number;
  t: 'request';
  request: Request;
}
export interface SnapshotMessage {
  v: number;
  t: 'snapshot';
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

export type HostMessage =
  | WelcomeMessage
  | RejectMessage
  | LobbyMessage
  | TeamRejectedMessage
  | StartMessage
  | EventsMessage
  | RequestMessage
  | SnapshotMessage
  | PingMessage
  | RunStateMessage;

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
    bool(x['connected'])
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
    isObj(x['teams'])
  );
}

function isRequest(x: unknown): x is Request {
  if (!isObj(x) || !str(x['requestId']) || !isSlotRef(x['slot']) || !num(x['owner'])) return false;
  const kind = x['kind'];
  if (kind !== 'command' && kind !== 'replacement') return false;
  const opts = x['options'];
  return isObj(opts) && arr(opts['moves']) && arr(opts['switches']);
}

function isBattleEvent(x: unknown): x is BattleEvent {
  return isObj(x) && num(x['seq']) && str(x['t']);
}

function guardMessage(raw: unknown): Message | null {
  if (!isObj(raw) || raw['v'] !== PROTOCOL_VERSION || !str(raw['t'])) return null;
  const msg = raw as unknown as Message;
  switch (msg.t) {
    case 'hello':
      return num(raw['protocol']) && str(raw['appVersion']) && str(raw['name']) && str(raw['avatarId'])
        ? (msg as HelloMessage)
        : null;
    case 'setTeam':
      return 'team' in raw ? (msg as SetTeamMessage) : null;
    case 'ready':
      return bool(raw['on']) ? (msg as ReadyMessage) : null;
    case 'command':
      return str(raw['requestId']) && isSlotRef(raw['slot']) && isEngineCommand(raw['cmd'])
        ? (msg as CommandMessage)
        : null;
    case 'ack':
      return num(raw['seq']) ? (msg as AckMessage) : null;
    case 'pong':
      return msg as PongMessage;
    case 'welcome':
      return str(raw['sessionId']) && num(raw['seat']) ? (msg as WelcomeMessage) : null;
    case 'reject':
      return str(raw['reason']) ? (msg as RejectMessage) : null;
    case 'lobby':
      return (raw['mode'] === 'pvp-1v1' || raw['mode'] === 'pvp-2v2' || raw['mode'] === 'coop' || raw['mode'] === 'coop-run') &&
        (raw['format'] === 'singles' || raw['format'] === 'doubles') &&
        arr(raw['seats']) &&
        raw['seats'].every(isLobbySeat)
        ? (msg as LobbyMessage)
        : null;
    case 'teamRejected':
      return str(raw['reason']) ? (msg as TeamRejectedMessage) : null;
    case 'start':
      return isEngineConfig(raw['config']) ? (msg as StartMessage) : null;
    case 'events':
      return num(raw['fromSeq']) && arr(raw['events']) && raw['events'].every(isBattleEvent)
        ? (msg as EventsMessage)
        : null;
    case 'request':
      return isRequest(raw['request']) ? (msg as RequestMessage) : null;
    case 'snapshot':
      return num(raw['seq']) && 'view' in raw ? (msg as SnapshotMessage) : null;
    case 'ping':
      return num(raw['seq']) ? (msg as PingMessage) : null;
    case 'runState':
      return 'run' in raw && 'carry' in raw ? (msg as RunStateMessage) : null;
    default:
      return null;
  }
}

/** Teams travel as plain data; this is the JSON shape after sanitizeMon. */
export type WireTeam = TeamPokemon[];
