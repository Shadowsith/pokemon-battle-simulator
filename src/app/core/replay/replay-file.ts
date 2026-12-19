import { Capacitor } from '@capacitor/core';
import { Side } from '../battle/battle-format';
import { BattleEvent } from '../battle/engine/events';
import { ReplayAppInfo, SavedReplay } from './replay.model';

/**
 * The `.crply` file: one JSON object (UTF-8, no compression), modelled on the
 * simulator's `SimulationFile` (`kind` + `version` + payload), so it can be
 * opened in any text editor. Serialising and parsing live here; migrating
 * older file versions in `replay-migrations.ts`.
 */

/** Marks the file; anything else is rejected on import. */
export const REPLAY_FILE_KIND = 'pkmn-clash-replay';

/** The replay file format version a build writes; see "Versioning" in the concept. */
export const REPLAY_FILE_VERSION = 1;

/** The file extension of a replay. */
export const REPLAY_FILE_EXTENSION = '.crply';

/** The file as it travels: envelope around the {@link SavedReplay} payload. */
export interface ReplayFileEnvelope {
  kind: string;
  version: number;
  replay: SavedReplay;
}

/** Why a file was rejected, so the UI can pick the right message. */
export type ReplayFileErrorKind = 'invalid' | 'newer';

/** Thrown by {@link parseReplayFile} when a file is not a readable replay. */
export class ReplayFileError extends Error {
  constructor(readonly kind: ReplayFileErrorKind) {
    super(`not a readable replay file (${kind})`);
  }
}

/** The app's own version and shell, written into the header. */
function appInfo(): ReplayAppInfo {
  // package.json still carries 0.0.0; a version constant, once one exists, belongs here.
  return { version: '0.0.0', build: shell() };
}

/** The shell the app runs in, from Capacitor's platform tag. */
function shell(): string {
  try {
    const platform = Capacitor.getPlatform();
    return platform && platform !== 'web' ? platform : 'web';
  } catch {
    return 'web';
  }
}

/**
 * The replay as a compact `.crply` file. No indentation: pretty-printing would
 * roughly double the size. The summary's `bytes` is the length of the returned
 * string, filled in here so it always matches what was written.
 */
export function toReplayFile(replay: SavedReplay): string {
  const content: SavedReplay = { ...replay, summary: { ...replay.summary, bytes: 0 } };
  const envelope: ReplayFileEnvelope = { kind: REPLAY_FILE_KIND, version: REPLAY_FILE_VERSION, replay: content };
  const sized = JSON.stringify(envelope);
  envelope.replay = { ...content, summary: { ...content.summary, bytes: sized.length } };
  return JSON.stringify(envelope);
}

/**
 * Reads a `.crply` file (already as text). Validates the envelope: `kind`
 * must match, `version` may not be newer than this build knows (the
 * `ReplayMigrator` lifts older ones), the events are an array with strictly
 * increasing `seq` and every call names its method. Unknown extra fields are
 * kept (forward compatible). Anything half-readable is rejected whole.
 * @throws ReplayFileError when the file is not a readable replay.
 */
export function parseReplayFile(text: string): SavedReplay {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ReplayFileError('invalid');
  }
  if (!isRecord(raw) || raw['kind'] !== REPLAY_FILE_KIND) throw new ReplayFileError('invalid');
  const version = raw['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ReplayFileError('invalid');
  }
  if (version > REPLAY_FILE_VERSION) throw new ReplayFileError('newer');
  const replay = raw['replay'];
  if (!isRecord(replay) || !validReplay(replay)) throw new ReplayFileError('invalid');
  return replay as unknown as SavedReplay;
}

/** Structural validation of the payload (`parseReplayFile` has checked the envelope). */
function validReplay(replay: Record<string, unknown>): boolean {
  return (
    typeof replay['id'] === 'string' &&
    !!replay['id'] &&
    typeof replay['name'] === 'string' &&
    typeof replay['createdAt'] === 'string' &&
    isRecord(replay['header']) &&
    validHeader(replay['header'] as Record<string, unknown>) &&
    Array.isArray(replay['events']) &&
    validEvents(replay['events'] as unknown[]) &&
    isRecord(replay['summary'])
  );
}

function validHeader(header: Record<string, unknown>): boolean {
  const viewer = header['viewer'];
  return (
    typeof header['mode'] === 'string' &&
    (header['format'] === 'singles' || header['format'] === 'doubles') &&
    typeof header['seed'] === 'string' &&
    typeof header['protocol'] === 'number' &&
    isRecord(viewer) &&
    REPLAY_SIDES.includes(viewer['side'] as Side) &&
    (viewer['role'] === 'player' || viewer['role'] === 'guest' || viewer['role'] === 'spectator')
  );
}

function validEvents(events: unknown[]): boolean {
  let last = 0;
  for (const event of events) {
    if (!isRecord(event)) return false;
    const seq = event['seq'];
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= last) return false;
    last = seq;
    const call = event['call'];
    if (call !== null && (!isRecord(call) || typeof call['m'] !== 'string')) return false;
  }
  return true;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * The default file name of an exported replay:
 * `replay-<slug of its name>-<YYYY-MM-DD>.crply`.
 */
export function replayFileName(name: string, date = new Date()): string {
  const slug = name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `replay-${slug || 'battle'}-${day}${REPLAY_FILE_EXTENSION}`;
}

/** A fresh recording's default name: "{{player}} vs. {{opponent}}". */
export function replayDefaultName(player: string, opponent: string): string {
  return `${player} vs. ${opponent}`;
}

/** The side values a viewer may name (validation and tests). */
export const REPLAY_SIDES: readonly Side[] = ['player', 'opponent'];

export { appInfo as replayAppInfo };
