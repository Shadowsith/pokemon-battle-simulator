import { PluginListenerHandle, registerPlugin } from '@capacitor/core';

/**
 * The native `LocalMultiplayer` plugin (Android: android/app/src/main/java/
 * com/pkm/battlesim/multiplayer/; iOS: ios/App/App/Multiplayer/; Electron:
 * plugins/local-multiplayer/). It only moves bytes: DNS-SD discovery,
 * a TCP server on the host and one TCP connection per guest. Bytes cross the
 * bridge as base64; framing and the protocol stay in JS (lan-transport.ts).
 */

/** A host found by DNS-SD. */
export interface LanService {
  serviceName: string;
  /**
   * An address (Android, Electron) or a platform endpoint token (iOS:
   * `bonjour:<serviceName>` with port 0, resolved when connecting). Pass it
   * back to `connect()` unchanged.
   */
  host: string | null;
  port: number;
  /** TXT records of the service. */
  txt: Record<string, string>;
}

export interface LanDataEvent {
  peer: string;
  /** A raw chunk of the peer's TCP stream, base64. */
  data: string;
}

export interface LanPeerEvent {
  peer: string;
  state: 'connected' | 'lost';
}

/**
 * Local network access (iOS only; other platforms never send it): `denied`
 * when the user turned it off, `failed` for other browse / listen errors.
 */
export interface LanDiscoveryStateEvent {
  state: 'ready' | 'denied' | 'failed';
  reason?: string;
}

export interface LocalMultiplayerPlugin {
  /** Host: open a TCP server on a free port and publish it as `_pbsim._tcp`. */
  advertise(opts: { serviceName: string; txt: Record<string, string> }): Promise<{ port: number }>;
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  /** Guest: connect to a resolved host; the host is always the peer "host". */
  connect(opts: { host: string; port: number }): Promise<{ peer: string }>;
  /** Write base64 bytes to a peer, or to every peer with "all". */
  send(opts: { peer: string; data: string }): Promise<void>;
  /** Stop hosting, discovery and all connections. */
  close(): Promise<void>;
  /** iOS only: open the app's page in Settings (to allow local network access). */
  openSettings(): Promise<void>;
  addListener(event: 'data', fn: (ev: LanDataEvent) => void): Promise<PluginListenerHandle>;
  addListener(event: 'peer', fn: (ev: LanPeerEvent) => void): Promise<PluginListenerHandle>;
  addListener(event: 'serviceFound', fn: (ev: LanService) => void): Promise<PluginListenerHandle>;
  addListener(event: 'serviceLost', fn: (ev: { serviceName: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'discoveryState', fn: (ev: LanDiscoveryStateEvent) => void): Promise<PluginListenerHandle>;
}

export const LocalMultiplayer = registerPlugin<LocalMultiplayerPlugin>('LocalMultiplayer');
