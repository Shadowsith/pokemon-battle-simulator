import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The web server's access token (docs/local-webserver-concept.md, 7) stays
 * the same for one app installation: created once, the first time the web
 * server opens, and kept in the app's user data directory. A QR code printed
 * or a link saved on a guest device keeps working across restarts.
 */

const TOKEN_FILE = 'web-server-token';
const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

export function newWebToken(): string {
  return randomBytes(16).toString('hex'); // 128 bit
}

/**
 * The stored token of `dir`, or a fresh one written there. Without a
 * directory (plain Node, no Electron app) or when the file can't be written,
 * the token lives in memory only.
 */
export function persistentWebToken(dir: string | null): string {
  if (!dir) return newWebToken();
  const file = join(dir, TOKEN_FILE);
  try {
    const stored = readFileSync(file, 'utf8').trim();
    if (TOKEN_PATTERN.test(stored)) return stored;
  } catch {
    // not created yet
  }
  const token = newWebToken();
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, token, { encoding: 'utf8', mode: 0o600 });
  } catch (e) {
    console.warn('[LocalMultiplayer] web token not stored', e);
  }
  return token;
}
