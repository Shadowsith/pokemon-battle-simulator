import { trainerLabel } from '../models/trainer.model';

/**
 * Online display name rules, mirrored from the server (`server/src/names.ts`):
 * 3–16 code points after NFKC, Unicode letters, digits, space, `-` and `_`,
 * no leading or trailing space. The server stays the authority (block list,
 * uniqueness suffix); this only keeps the client from sending a name the
 * server would replace with "Gast".
 */
const MIN_LENGTH = 3;
const MAX_LENGTH = 16;
const ALLOWED = /^[\p{L}\p{N} _-]+$/u;
const DISALLOWED_CHAR = /[^\p{L}\p{N} _-]/gu;
const FALLBACK_NAME = 'Gast';

export function isValidOnlineName(raw: string): boolean {
  const name = raw.normalize('NFKC');
  const length = [...name].length;
  return length >= MIN_LENGTH && length <= MAX_LENGTH && name.trim() === name && ALLOWED.test(name);
}

/**
 * The name a player without an own online name appears under: the label of
 * their trainer sprite, cleaned to the server's rules ("Lt. Surge" →
 * "Lt Surge", over-long labels cut to 16 characters).
 */
export function guestOnlineName(avatarId: string): string {
  const cleaned = trainerLabel(avatarId)
    .normalize('NFKC')
    .replace(DISALLOWED_CHAR, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = [...cleaned].slice(0, MAX_LENGTH).join('').trim();
  return isValidOnlineName(cut) ? cut : FALLBACK_NAME;
}

/** The online name actually used: the own name from the settings, else the sprite's label. */
export function effectiveOnlineName(ownName: string, avatarId: string): string {
  return isValidOnlineName(ownName) ? ownName.normalize('NFKC') : guestOnlineName(avatarId);
}
