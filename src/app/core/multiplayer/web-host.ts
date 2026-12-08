/**
 * Web guest mode (docs/local-webserver-concept.md, 5.2): the app runs in a
 * normal browser because a multiplayer host served it its own web build.
 * `WebHostContext.detect()` reads the `pbsim-web-host` meta tag the host
 * injects into index.html, plus the access token from the QR URL. It runs
 * once at startup, before Angular bootstraps — the transport choice in
 * `SessionService.ensureTransport()` depends on it.
 */

const META_NAME = 'pbsim-web-host';
/** Kept across a reload and page changes within the served app. */
const TOKEN_KEY = 'pbsim.webHostToken';
/** The web guest's nickname (mandatory, docs/local-webserver-concept.md, 5.4). */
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
 * Nickname rules of the local multiplayer (3–16 characters, trimmed). Web
 * guests must enter one: on the iPhone no avatar was chosen, and several
 * iPhones would all appear under the same default name.
 */
export function isValidNickname(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length >= 3 && trimmed.length <= 16;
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
