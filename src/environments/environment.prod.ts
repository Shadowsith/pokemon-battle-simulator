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
   * WebSocket endpoint of the dedicated online server: TLS on the public host,
   * so every client built from this file — the web bundle, the Electron app,
   * the Android and iOS apps (`ng build` defaults to the production
   * configuration) — talks to clash.devmay.de.
   *
   * The Dockerfile rewrites this line from its `SERVER_URL` build arg, so a
   * deployment on another host (or a plain `ws://` stack, see
   * deploy/docker-compose.yml) sets it there instead; an empty value disables
   * online play (SessionService.available() is false, the multiplayer page
   * hides its "Online" entry) rather than failing quietly in a client. Only
   * `--configuration development` uses `ws://localhost:8787`
   * (environment.development.ts).
   */
  serverUrl: 'wss://clash.devmay.de',
  /** Wire format of the online protocol; `json` is the debugging mode (D6). */
  wireFormat: 'msgpack' as WireFormat,
  /** Platform storage of the online resume token / client id. */
  tokenStorage,
};
