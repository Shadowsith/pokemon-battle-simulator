import { PluginListenerHandle } from '@capacitor/core';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { BattleFormat } from '../battle/battle-format';
import { MultiplayerMode } from '../battle/engine/events';
import { encodeFrame, FrameJoiner } from './framing';
import {
  LanDiscoveryStateEvent,
  LanService,
  LocalMultiplayer,
  LocalMultiplayerPlugin,
  WebServerAddress,
  WebServerInfo,
  WebServerStateEvent
} from './local-multiplayer.plugin';
import { MultiplayerTransport, PeerEvent, PeerId, PeerMessage, SessionInfo } from './transport';

/**
 * LAN transport over the native `LocalMultiplayer` plugin (same Wi-Fi or a
 * phone hotspot; docs/multiplayer-concept.md, section D). The host publishes
 * its `SessionInfo` as DNS-SD TXT records; each message goes over TCP as a
 * frame (4-byte length + payload, framing.ts), reassembled per peer here.
 */

const MODES: readonly MultiplayerMode[] = ['pvp-1v1', 'pvp-2v2', 'coop', 'coop-run', 'tournament', 'minigame'];
const FORMATS: readonly BattleFormat[] = ['singles', 'doubles'];
/** A DNS-SD TXT entry holds at most 255 bytes; names are cut well below. */
const MAX_NAME_CHARS = 60;
/** The fixed web server port (concept 4.5); the plugin falls back to the next free one. */
export const WEB_SERVER_PORT = 8642;

/** `SessionInfo` as TXT records (string values only). */
export function sessionToTxt(info: SessionInfo): Record<string, string> {
  return {
    id: info.sessionId,
    name: info.hostName.slice(0, MAX_NAME_CHARS),
    mode: info.mode,
    fmt: info.format,
    seats: String(info.maxSeats),
    at: String(info.advertisedAt),
    ...(info.spectatable !== undefined ? { sp: info.spectatable ? '1' : '0' } : {}),
    ...(info.spectators !== undefined ? { sc: String(info.spectators) } : {}),
    ...(info.game ? { game: info.game } : {})
  };
}

/** Read a resolved service back into a `SessionInfo`; null if it is not one of ours. */
export function sessionFromTxt(txt: Record<string, string>): SessionInfo | null {
  const mode = MODES.find((m) => m === txt['mode']);
  const format = FORMATS.find((f) => f === txt['fmt']);
  const maxSeats = Number(txt['seats']);
  if (!txt['id'] || !mode || !format || !Number.isInteger(maxSeats)) return null;
  return {
    sessionId: txt['id'],
    transport: 'lan',
    hostName: txt['name'] ?? '',
    mode,
    format,
    maxSeats,
    advertisedAt: Number(txt['at']) || 0,
    // Older hosts do not advertise spectators: the fields stay absent (false / 0).
    ...(txt['sp'] !== undefined ? { spectatable: txt['sp'] === '1' } : {}),
    ...(txt['sc'] !== undefined ? { spectators: Number(txt['sc']) || 0 } : {}),
    ...(txt['game'] ? { game: txt['game'] } : {})
  };
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000; // keeps String.fromCharCode below the argument limit
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function fromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Local network access as far as the plugin knows: `unknown` until it reports
 * (iOS can't be asked up front; Android and Electron never report it).
 */
export type LanPermission = 'unknown' | 'granted' | 'denied';

interface Endpoint {
  info: SessionInfo;
  host: string;
  port: number;
}

export class LanTransport implements MultiplayerTransport {
  readonly kind = 'lan' as const;

  private readonly messages$ = new Subject<PeerMessage>();
  private readonly peerEvents$ = new Subject<PeerEvent>();
  private readonly webState$ = new Subject<WebServerStateEvent>();
  private readonly discovered$ = new BehaviorSubject<SessionInfo[]>([]);
  private readonly permission$ = new BehaviorSubject<LanPermission>('unknown');
  /** Resolved hosts by DNS-SD service name. */
  private readonly endpoints = new Map<string, Endpoint>();
  private readonly joiners = new Map<PeerId, FrameJoiner>();
  private readonly listeners: Promise<PluginListenerHandle[]>;
  /** The web server state listener; null on plugins without it (iOS). */
  private readonly webListener: Promise<PluginListenerHandle | null>;
  private ownSessionId: string | null = null;
  /** The host joined last: a reconnect falls back to it while DNS-SD has not found the host again. */
  private joined: Endpoint | null = null;
  private discovering = false;
  private closed = false;

  constructor(private readonly plugin: LocalMultiplayerPlugin = LocalMultiplayer) {
    this.listeners = Promise.all([
      plugin.addListener('data', (ev) => this.onData(ev.peer, ev.data)),
      plugin.addListener('peer', (ev) => this.onPeer(ev.peer, ev.state)),
      plugin.addListener('serviceFound', (ev) => this.onServiceFound(ev)),
      plugin.addListener('serviceLost', (ev) => this.onServiceLost(ev.serviceName)),
      plugin.addListener('discoveryState', (ev) => this.onDiscoveryState(ev)),
    ]);
    // Electron and Android send this; a rejected registration is fine, the
    // web server card is hidden there.
    this.webListener = plugin
      .addListener('webServerState', (ev) => {
        if (!this.closed) this.webState$.next(ev);
      })
      .catch(() => null);
  }

  async advertise(session: SessionInfo): Promise<void> {
    await this.listeners;
    this.ownSessionId = session.sessionId;
    this.emitDiscovered();
    await this.plugin.advertise({ serviceName: session.sessionId, txt: sessionToTxt(session) });
    // Browser guests read the session from the web server's /api/session.
    await this.plugin.setWebSession({ txt: sessionToTxt(session) }).catch(() => undefined);
  }

  discover(): Observable<SessionInfo[]> {
    if (!this.discovering) {
      this.discovering = true;
      void this.listeners.then(() => this.plugin.startDiscovery()).catch((e) => console.warn('[lan] discovery', e));
    }
    return this.discovered$;
  }

  async connect(sessionId: string): Promise<PeerId> {
    if (this.closed) throw new Error('Transport geschlossen.');
    const endpoint =
      [...this.endpoints.values()].find((e) => e.info.sessionId === sessionId) ??
      (this.joined?.info.sessionId === sessionId ? this.joined : undefined);
    if (!endpoint) throw new Error('Session nicht gefunden (kein Host aktiv).');
    await this.listeners;
    // The plugin reports the "connected" peer event itself, before it resolves.
    const { peer } = await this.plugin.connect({ host: endpoint.host, port: endpoint.port });
    this.joined = endpoint;
    return peer;
  }

  send(peer: PeerId | 'all', msg: Uint8Array): void {
    if (this.closed) return;
    this.plugin.send({ peer, data: toBase64(encodeFrame(msg)) }).catch((e) => console.warn('[lan] send', e));
  }

  /** Local network access (iOS reports it; elsewhere it stays `unknown`). */
  permission(): Observable<LanPermission> {
    return this.permission$.asObservable();
  }

  /** iOS: open the app's settings page so the user can allow local network access. */
  async openSettings(): Promise<void> {
    await this.plugin.openSettings();
  }

  messages(): Observable<PeerMessage> {
    return this.messages$.asObservable();
  }

  peerEvents(): Observable<PeerEvent> {
    return this.peerEvents$.asObservable();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.plugin.setWebSession({ txt: null }).catch(() => undefined);
    await this.plugin.close().catch((e) => console.warn('[lan] close', e));
    const webListener = await this.webListener;
    if (webListener) await webListener.remove();
    for (const handle of await this.listeners) await handle.remove();
    this.messages$.complete();
    this.peerEvents$.complete();
    this.webState$.complete();
    this.discovered$.complete();
    this.permission$.complete();
  }

  // --- web server for browser guests (concept 4.5) --------------------------

  /** Thin wrappers over the plugin; Electron and Android implement them. */

  startWebServer(port: number = WEB_SERVER_PORT): Promise<WebServerInfo> {
    return this.plugin.startWebServer({ port });
  }

  async stopWebServer(): Promise<void> {
    await this.plugin.stopWebServer();
  }

  async refreshWebServerAddresses(): Promise<WebServerAddress[]> {
    return (await this.plugin.webServerAddresses().catch(() => ({ addresses: [] }))).addresses;
  }

  webServerState(): Observable<WebServerStateEvent> {
    return this.webState$.asObservable();
  }

  private onData(peer: PeerId, data: string): void {
    if (this.closed) return;
    let joiner = this.joiners.get(peer);
    if (!joiner) {
      joiner = new FrameJoiner();
      this.joiners.set(peer, joiner);
    }
    try {
      for (const msg of joiner.push(fromBase64(data))) this.messages$.next({ peer, msg });
    } catch (e) {
      // A corrupt length: the stream can't be resynced, so start over with the next chunk.
      console.warn('[lan] dropped corrupt stream from', peer, e);
      this.joiners.delete(peer);
    }
  }

  private onPeer(peer: PeerId, state: PeerEvent['state']): void {
    if (this.closed) return;
    this.joiners.delete(peer); // a new or lost connection starts a fresh stream
    this.peerEvents$.next({ peer, state });
  }

  private onServiceFound(service: LanService): void {
    const info = sessionFromTxt(service.txt);
    if (!info || !service.host) return;
    this.endpoints.set(service.serviceName, { info, host: service.host, port: service.port });
    this.emitDiscovered();
  }

  private onServiceLost(serviceName: string): void {
    if (this.endpoints.delete(serviceName)) this.emitDiscovered();
  }

  private onDiscoveryState(ev: LanDiscoveryStateEvent): void {
    if (this.closed) return;
    // `failed` says nothing about the permission; keep the last known state.
    const next: LanPermission | null = ev.state === 'ready' ? 'granted' : ev.state === 'denied' ? 'denied' : null;
    if (next && next !== this.permission$.value) this.permission$.next(next);
  }

  private emitDiscovered(): void {
    if (this.closed) return;
    const list = [...this.endpoints.values()].map((e) => e.info).filter((i) => i.sessionId !== this.ownSessionId);
    this.discovered$.next(list);
  }
}
