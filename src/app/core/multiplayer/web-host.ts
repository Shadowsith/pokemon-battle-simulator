/**
 * Web guest mode (docs/local-webserver-concept.md, 5.2): the app runs in a
 * normal browser because a multiplayer host served it its own web build.
 * `WebHostContext.detect()` reads the `pbsim-web-host` meta tag the host
 * injects into index.html, plus the access token from the QR URL. It runs
 * once at startup, before Angular bootstraps — the transport choice in
 * `SessionService.ensureTransport()` depends on it.
 */

import { trainerLabel } from '../models/trainer.model';

const META_NAME = 'pbsim-web-host';
/** Kept across a reload and page changes within the served app. */
const TOKEN_KEY = 'pbsim.webHostToken';
/** The web guest's nickname (optional, docs/local-webserver-concept.md, 5.4). */
const NICKNAME_KEY = 'pbsim.webNickname';

export class WebHostContext {
  /** true: this browser tab was served by a multiplayer host. */
  static active = false;
  /** Access token from the QR URL; the WebSocket upgrade needs it. */
  static token = '';

  static detect(): void {
    if (typeof document === 'undefined' || !document.querySelector(`meta[name="${META_NAME}"]`)) return;
    const token = new URLSearchParams(location.search).get('k') ?? '';
    this.token = token || WebHostContext.storedToken();
    if (token) {
      try {
        sessionStorage.setItem(TOKEN_KEY, token);
      } catch {
        // Storage unavailable (older Safari in private mode throws): the token
        // still lives in memory, only a reload loses it.
      }
    }
    this.active = true;
  }

  private static storedToken(): string {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  }
}

/**
 * Nickname rules of the local multiplayer (3–16 characters, trimmed). The
 * nickname is optional: without one a web guest appears under the label of
 * its trainer sprite ({@link playerDisplayName}).
 */
export function isValidNickname(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length >= 3 && trimmed.length <= 16;
}

/** An empty field means "no nickname"; anything else must follow the rules. */
export function isAcceptableNickname(name: string): boolean {
  return name.trim() === '' || isValidNickname(name);
}

/** The name shown for a player: the nickname if one was entered, else the trainer sprite's label. */
export function playerDisplayName(nickname: string, avatarId: string): string {
  return isValidNickname(nickname) ? nickname.trim() : trainerLabel(avatarId);
}

export function loadNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveNickname(name: string): void {
  try {
    localStorage.setItem(NICKNAME_KEY, name.trim());
  } catch {
    // Storage unavailable (private mode): the name still works for this session.
  }
}
