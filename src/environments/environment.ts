import type { WireFormat } from '../app/core/multiplayer/codec';
import { MemoryTokenStorage, type TokenStorage } from '../app/core/multiplayer/resume-token-store';

/**
 * Client-only storage binding of the online session bits (plan
 * online-server.md, W3-B): web builds keep the resume token in the
 * browser's per-tab session store (the Capacitor WebView has the same
 * store); a platform without one falls back to memory. A native
 * preference-store binding (Capacitor Preferences) drops in here once the
 * dependency is added — `TokenStorage` is the only seam.
 */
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
  production: false,
  /**
   * WebSocket endpoint of the dedicated online server: the public host, so a
   * plain `ng serve` / `ionic serve` (default configuration `online`) plays on
   * clash.devmay.de. Only `--configuration development` swaps in
   * environment.development.ts with the local server `ws://localhost:8787`.
   */
  serverUrl: 'wss://clash.devmay.de',
  /** Wire format of the online protocol; `json` is the debugging mode (D6). */
  wireFormat: 'msgpack' as WireFormat,
  /** Platform storage of the online resume token / client id. */
  tokenStorage,
};
