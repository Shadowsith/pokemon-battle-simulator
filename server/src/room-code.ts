/**
 * Room codes and reattach tokens (plan online-server.md, W2-B). Codes are six
 * characters from an alphabet without the confusable O / 0 / I / 1 / L, unique
 * among the open rooms; both codes and resume tokens use `node:crypto`, never
 * `Math.random`.
 */

import { randomInt } from 'node:crypto';

/** Code length. */
export const ROOM_CODE_LENGTH = 6;

/** No O / 0 / I / 1 / L: nothing a player can misread over the phone. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Bytes of entropy in a resume token (256 bit). */
const RESUME_TOKEN_BYTES = 32;

/** Unbiased `[0, n)` from `node:crypto`; the default randomness of this module. */
export function cryptoRandomInt(n: number): number {
  return randomInt(n);
}

/** True when `code` could have come from {@link generateRoomCode}. */
export function isRoomCode(code: string): boolean {
  return (
    code.length === ROOM_CODE_LENGTH &&
    [...code].every((char) => ROOM_CODE_ALPHABET.includes(char))
  );
}

/**
 * A new room code that `isTaken` does not know. Collisions are re-rolled, so
 * codes stay unique among the open rooms even with few free codes left.
 */
export function generateRoomCode(
  isTaken: (code: string) => boolean,
  randomIntFn: (n: number) => number = cryptoRandomInt,
): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[randomIntFn(ROOM_CODE_ALPHABET.length)];
    }
    if (!isTaken(code)) return code;
  }
}

/**
 * The per-seat reattach token (256 bit, base64url): presented with
 * `joinRoom { code, resumeToken }` it maps onto the seat's `clientId` reattach
 * inside `HostSession`. Never logged at INFO or above.
 */
export function generateResumeToken(bytes: number = RESUME_TOKEN_BYTES): string {
  const buf = Buffer.alloc(bytes);
  // Bounded loop: randomInt never rejects, but a size check keeps this total.
  for (let i = 0; i < bytes; i++) {
    buf[i] = randomInt(256);
  }
  return buf.toString('base64url');
}
