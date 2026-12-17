/**
 * Pure nickname / avatar validation for the online lobby
 * (docs/multiplayer-server-concept.md, section E; plan task W2-C). Names are
 * NFKC-normalised, restricted to Unicode letters, digits, space, `-` and `_`,
 * case- and confusable-folded for uniqueness and the block list, and made
 * unique by appending a numeric suffix. Avatar ids must be known trainer
 * sprites (`trainer.model.ts` is framework-free and part of the server
 * program). No state, no Angular — this also runs inside the client specs.
 */

import { isTrainerAvatarId } from '../../src/app/core/models/trainer.model';

export interface NameRules {
  minLength: number;
  maxLength: number;
  /** Folded terms a name may not contain (substring match on the folded form). */
  blockList: readonly string[];
}

/** A small default block list for obvious German / English insults. */
export const DEFAULT_BLOCK_LIST: readonly string[] = [
  'arsch',
  'arschloch',
  'bastard',
  'hitler',
  'hure',
  'idiot',
  'nazi',
  'nigger',
  'schlampe',
  'verpiss',
  'wixxer',
  'cunt',
  'fuck',
  'kike',
  'retard',
  'shit',
];

export const DEFAULT_NAME_RULES: NameRules = {
  minLength: 3,
  maxLength: 16,
  blockList: DEFAULT_BLOCK_LIST,
};

export type NameRejectReason = 'length' | 'characters' | 'spaces' | 'blocked';

export type NameValidation =
  | { ok: true; name: string; folded: string }
  | { ok: false; reason: NameRejectReason; details: string };

/**
 * Latin look-alikes from the Cyrillic and Greek blocks that can make a name
 * pass for a different one (doc example: "Аsh" with a Cyrillic А). Keyed by
 * code point; applied before case folding.
 */
/** One Latin look-alike: a Cyrillic or Greek code point and its Latin double. */
const CONFUSABLE_PAIRS: readonly (readonly [string, string])[] = [
  // Cyrillic letters that look like Latin ones.
  ['А', 'A'], ['В', 'B'], ['Е', 'E'], ['К', 'K'], ['М', 'M'], ['Н', 'H'],
  ['О', 'O'], ['Р', 'P'], ['С', 'C'], ['Т', 'T'], ['У', 'Y'], ['Х', 'X'],
  ['а', 'a'], ['в', 'b'], ['е', 'e'], ['к', 'k'], ['м', 'm'], ['н', 'h'],
  ['о', 'o'], ['р', 'p'], ['с', 'c'], ['т', 't'], ['у', 'y'], ['х', 'x'],
  ['і', 'i'], ['ѕ', 's'], ['ј', 'j'], ['һ', 'h'], ['ԁ', 'd'],
  // Greek letters that look like Latin ones.
  ['Α', 'A'], ['Β', 'B'], ['Ε', 'E'], ['Η', 'H'], ['Κ', 'K'], ['Μ', 'M'],
  ['Ν', 'N'], ['Ο', 'O'], ['Ρ', 'P'], ['Τ', 'T'], ['Υ', 'Y'], ['Χ', 'X'],
  ['α', 'a'], ['β', 'b'], ['ε', 'e'], ['ν', 'v'], ['κ', 'k'], ['ο', 'o'],
  ['ρ', 'p'], ['τ', 't'], ['υ', 'y'], ['χ', 'x'],
];

const CONFUSABLES: ReadonlyMap<number, string> = new Map<number, string>(
  CONFUSABLE_PAIRS.map(([from, to]) => [from.codePointAt(0)!, to] as const),
);

/** NFKC normalisation of a raw name. */
export function normalizeName(raw: string): string {
  return raw.normalize('NFKC');
}

/**
 * Uniqueness / block list form: NFKC, confusable fold (Cyrillic and Greek
 * look-alikes to Latin), then case folding. "Ash", "Аsh" (Cyrillic А) and
 * "ASH" all fold to "ash".
 */
export function foldName(name: string): string {
  const normalized = normalizeName(name);
  let folded = '';
  for (const char of normalized) {
    folded += CONFUSABLES.get(char.codePointAt(0)!) ?? char;
  }
  return folded.toLowerCase();
}

/** True for exactly the characters a nickname may contain. */
function allowedCharacters(name: string): boolean {
  return /^[\p{L}\p{N} _-]+$/u.test(name);
}

/**
 * Validates a nickname after NFKC normalisation: 3–16 code points, Unicode
 * letters, digits, space, `-`, `_`, no leading / trailing space, no blocked
 * term (substring match on the folded form).
 */
export function validateProfileName(raw: string, rules: NameRules = DEFAULT_NAME_RULES): NameValidation {
  const name = normalizeName(raw);
  const length = [...name].length;
  if (length < rules.minLength || length > rules.maxLength) {
    return {
      ok: false,
      reason: 'length',
      details: `${length} Zeichen (erlaubt: ${rules.minLength}–${rules.maxLength})`,
    };
  }
  if (!allowedCharacters(name)) {
    return { ok: false, reason: 'characters', details: 'Nur Buchstaben, Ziffern, Leerzeichen, - und _' };
  }
  if (name.startsWith(' ') || name.endsWith(' ')) {
    return { ok: false, reason: 'spaces', details: 'Keine Leerzeichen am Anfang oder Ende' };
  }
  const folded = foldName(name);
  const blocked = rules.blockList.find((term) => folded.includes(foldName(term)));
  if (blocked !== undefined) {
    return { ok: false, reason: 'blocked', details: `Der Name enthält „${blocked}“` };
  }
  return { ok: true, name, folded };
}

/** Highest suffix tried by {@link uniqueName} before giving up. */
const MAX_SUFFIX = 999;

/**
 * Makes a valid name unique among `taken` (already used *folded* names) by
 * appending " 2", " 3", … The base is shortened first so that even
 * "<base> 999" stays within `maxLength` code points (REVIEW-OS-W2-security
 * n3); after suffix 999 the colliding base name is returned as-is.
 */
export function uniqueName(name: string, taken: ReadonlySet<string>, maxLength = DEFAULT_NAME_RULES.maxLength): string {
  // A free name stays whole; only a suffixed one is cut to make room.
  if (!taken.has(foldName(name))) return name;
  const suffixRoom = ` ${MAX_SUFFIX}`.length;
  const maxBase = Math.max(1, maxLength - suffixRoom);
  const base = [...name].length > maxBase ? [...name].slice(0, maxBase).join('') : name;
  if (!taken.has(foldName(base))) return base;
  for (let n = 2; n <= MAX_SUFFIX; n++) {
    const candidate = `${base} ${n}`;
    if (!taken.has(foldName(candidate))) return candidate;
  }
  return base;
}

/**
 * The marker every AI player's display name carries ("Ahsoka (AI)"). The
 * server appends it, never the client, so an AI cannot hide behind a human
 * name; the name validation rejects parentheses, so a human cannot fake it
 * either.
 */
export const AI_NAME_SUFFIX = ' (AI)';

/** Longest accepted AI model label (`AiPlayer.model`). */
export const AI_MODEL_MAX_LENGTH = 48;

/** A name without a trailing " (AI)" marker (the uniqueness base). */
export function stripAiMarker(name: string): string {
  return name.replace(/ \(ai\)$/i, '').trimEnd();
}

/** The display name of a player: the AI marker is appended for AI players. */
export function withAiMarker(name: string, ai: boolean): string {
  const base = stripAiMarker(name);
  return ai ? `${base}${AI_NAME_SUFFIX}` : base;
}

/**
 * Cleans a reported model label: control characters and repeated whitespace
 * collapse to single spaces, the length is capped. Returns null when nothing
 * usable is left — a connection without a model is refused as AI player.
 */
export function cleanAiModel(raw: string): string | null {
  // eslint-disable-next-line no-control-regex
  const model = [...raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/gu, ' ').trim()]
    .slice(0, AI_MODEL_MAX_LENGTH)
    .join('')
    .trim();
  return model.length >= 2 ? model : null;
}

export interface AvatarRules {
  /** Bound of the raw id string before the membership check. */
  maxIdLength: number;
}

export const DEFAULT_AVATAR_RULES: AvatarRules = { maxIdLength: 64 };

export type AvatarValidation =
  | { ok: true; avatarId: string }
  | { ok: false; reason: 'avatar'; details: string };

/**
 * Validates an avatar id: a bounded string that must be a known trainer
 * sprite. `knownIds` overrides the framework-free list of `trainer.model.ts`
 * (specs inject their own list); membership is always enforced.
 */
export function validateAvatarId(
  raw: string,
  opts: { rules?: AvatarRules; knownIds?: readonly string[] } = {},
): AvatarValidation {
  const rules = opts.rules ?? DEFAULT_AVATAR_RULES;
  if (raw.length > rules.maxIdLength) {
    return { ok: false, reason: 'avatar', details: `Zu lang (maximal ${rules.maxIdLength} Zeichen)` };
  }
  const known = opts.knownIds !== undefined ? opts.knownIds.includes(raw) : isTrainerAvatarId(raw);
  if (!known) {
    return { ok: false, reason: 'avatar', details: 'Unbekannter Trainer-Avatar' };
  }
  return { ok: true, avatarId: raw };
}
