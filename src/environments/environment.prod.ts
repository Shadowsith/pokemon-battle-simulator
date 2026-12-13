import type { WireFormat } from '../app/core/multiplayer/codec';
import { MemoryTokenStorage, type TokenStorage } from '../app/core/multiplayer/resume-token-store';

/**
 * Production environment of the online client (plan online-server.md, W3-B).
 * `angular.json` swaps this file in for `environment.ts` wholesale, so it is
 * self-contained on purpose — the dev file's contents plus `production`.
 */

/** See environment.ts: the browser session store keeps the online resume token. */
function tokenStorage(): TokenStorage {
  const store = globalThis.sessionStorage;
  if (store === undefined || store === null) return new MemoryTokenStorage();
  return {
    get: (key) => store.getItem(key),
    set: (key, value) => store.setItem(key, value),
    remove: (key) => store.removeItem(key),
  };
}

export const environment = {
  production: true,
  /**
   * WebSocket endpoint of the dedicated online server. Empty = online
   * disabled (SessionService.available() is false, the multiplayer page hides
   * its "Online" entry): the deploy sets the real `wss://` URL here at build
   * time — shipping a localhost default would fail quietly in production
   * (REVIEW-OS-A-code #3 / REVIEW-OS-A-security #7). Dev keeps
   * `ws://localhost:8787` in environment.ts.
   */
  serverUrl: '',
  /** Wire format of the online protocol; `json` is the debugging mode (D6). */
  wireFormat: 'msgpack' as WireFormat,
  /** Platform storage of the online resume token / client id. */
  tokenStorage,
};
