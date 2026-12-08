import type { ElectronPluginContext } from '@capawesome/capacitor-electron/plugin';
import Bonjour from 'bonjour-service';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { connect, isIPv4 } from 'node:net';
import { LanHost } from './lan-host.mjs';
import { LanEvents, LanPeer } from './lan-peer.mjs';
import { lanAddresses } from './web-addresses.mjs';
import { WebHost } from './web-host.mjs';
import { persistentWebToken } from './web-token.mjs';

/**
 * Electron back end of the `LocalMultiplayer` plugin, the same API as the
 * Android one (android/…/multiplayer/LocalMultiplayerPlugin.java and
 * src/app/core/multiplayer/local-multiplayer.plugin.ts): DNS-SD
 * `_pbsim._tcp` for discovery, a TCP server on the host, one TCP connection
 * per guest. Runs in the main process. Bytes cross the bridge as base64;
 * framing and the protocol live in the renderer (lan-transport.ts), so
 * Electron and Android talk to each other unchanged.
 * Events: `data`, `peer`, `serviceFound`, `serviceLost`, `webServerState`.
 */

const SERVICE_TYPE = { type: 'pbsim', protocol: 'tcp' } as const;
const HOST_PEER = 'host';
const CONNECT_TIMEOUT_MS = 5000;
/** The fixed web server port (concept 4.5); the next free one is a fallback. */
const WEB_SERVER_PORT = 8642;

const requireModule = createRequire(import.meta.url);

/** The web root the app's own window loads from (concept 4.3): the active dev bundle, else the packaged `app/` directory. */
function defaultWebRoot(): string | null {
  // In an Electron main process; in plain Node (tests) this yields the binary
  // path or throws, and the caller reports the missing web root.
  try {
    const electron = requireModule('electron') as { app?: { getAppPath?: () => string } };
    const appPath = typeof electron?.app?.getAppPath === 'function' ? electron.app.getAppPath() : null;
    return appPath ? join(appPath, 'app') : null;
  } catch {
    return null;
  }
}

/** The app's user data directory (the persistent web token lives there); null outside Electron. */
function userDataDir(): string | null {
  try {
    const electron = requireModule('electron') as { app?: { getPath?: (name: string) => string } };
    return typeof electron?.app?.getPath === 'function' ? electron.app.getPath('userData') : null;
  } catch {
    return null;
  }
}

class LocalMultiplayerImpl implements LanEvents {
  private bonjour: Bonjour | null = null;
  private host: LanHost | null = null;
  private advertised: Bonjour.Service | null = null;
  private browser: Bonjour.Browser | null = null;
  private client: LanPeer | null = null;
  private web: WebHost | null = null;
  private webToken = '';
  /** The session `/api/session` reports (kept for a server opened later). */
  private webSessionTxt: Record<string, string> | null = null;

  constructor(private readonly context: ElectronPluginContext) {}

  async advertise(opts: { serviceName?: string; txt?: Record<string, string> }): Promise<{ port: number }> {
    if (!opts.serviceName) throw new Error('serviceName fehlt');
    await this.stopHosting();
    let server: LanHost;
    try {
      server = await LanHost.open(this);
    } catch (e) {
      throw new Error(`Server konnte nicht gestartet werden: ${(e as Error).message}`);
    }
    this.host = server;
    this.advertised = this.mdns().publish({
      ...SERVICE_TYPE,
      name: opts.serviceName,
      port: server.port,
      txt: opts.txt ?? {},
    });
    this.advertised.on('error', (e: unknown) => console.warn('[LocalMultiplayer] publish', e));
    return { port: server.port };
  }

  async startDiscovery(): Promise<void> {
    if (this.browser) return;
    const browser = this.mdns().find(SERVICE_TYPE);
    browser.on('up', (service) => this.context.notifyListeners('serviceFound', toJs(service)));
    browser.on('txt-update', (service) => this.context.notifyListeners('serviceFound', toJs(service)));
    browser.on('down', (service) => this.context.notifyListeners('serviceLost', { serviceName: service.name }));
    this.browser = browser;
  }

  async stopDiscovery(): Promise<void> {
    this.browser?.stop();
    this.browser = null;
  }

  async connect(opts: { host?: string; port?: number }): Promise<{ peer: string }> {
    const { host, port } = opts;
    if (!host || !Number.isInteger(port)) throw new Error('host / port fehlen');
    const socket = await new Promise<import('node:net').Socket>((resolve, reject) => {
      const s = connect({ host, port: port!, timeout: CONNECT_TIMEOUT_MS });
      const fail = (reason: string) => {
        s.destroy();
        reject(new Error(`Verbindung zum Host fehlgeschlagen: ${reason}`));
      };
      s.once('connect', () => {
        s.removeAllListeners('error');
        s.removeAllListeners('timeout');
        s.setTimeout(0);
        resolve(s);
      });
      s.once('timeout', () => fail('Zeitüberschreitung'));
      s.once('error', (e) => fail(e.message));
    });
    this.client?.close();
    const peer = new LanPeer(HOST_PEER, socket, this);
    this.client = peer;
    // Reported before resolving, as on Android: the transport relies on it.
    this.onPeer(HOST_PEER, true);
    return { peer: HOST_PEER };
  }

  async send(opts: { peer?: string; data?: string }): Promise<void> {
    const { peer, data } = opts;
    if (!peer || data === undefined) throw new Error('peer / data fehlen');
    const bytes = Buffer.from(data, 'base64');
    if (peer === 'all') this.web?.send('all', bytes);
    if (this.client && (peer === HOST_PEER || peer === 'all')) this.client.send(bytes);
    else if (peer.startsWith('w')) this.web?.send(peer, bytes);
    else this.host?.send(peer, bytes);
  }

  async close(): Promise<void> {
    await this.stopDiscovery();
    await this.stopHosting();
    this.client?.close();
    this.client = null;
    this.stopWebServerQuietly();
    this.bonjour?.destroy();
    this.bonjour = null;
  }

  // --- web server for browser guests (concept 4.1) --------------------------

  async startWebServer(opts: { port?: number }): Promise<{ port: number; token: string; addresses: ReturnType<typeof lanAddresses> }> {
    if (this.web) return { port: this.web.port, token: this.webToken, addresses: lanAddresses() };
    const webRoot = this.context.services?.bundles?.getActiveBundlePath?.() ?? defaultWebRoot();
    if (!webRoot) throw new Error('Webserver konnte nicht gestartet werden: Web-Verzeichnis nicht gefunden.');
    // Same token on every start of this installation (created once, concept 7).
    const token = persistentWebToken(userDataDir());
    let web: WebHost;
    try {
      web = await WebHost.open({
        preferredPort: opts?.port ?? WEB_SERVER_PORT,
        webRoot,
        token,
        events: this,
      });
    } catch (e) {
      throw new Error(`Webserver konnte nicht gestartet werden: ${(e as Error).message}`);
    }
    this.web = web;
    this.webToken = token;
    web.setSession(this.webSessionTxt);
    this.context.notifyListeners('webServerState', { state: 'running' });
    return { port: web.port, token, addresses: lanAddresses() };
  }

  async stopWebServer(): Promise<void> {
    this.stopWebServerQuietly();
  }

  async webServerAddresses(): Promise<{ addresses: ReturnType<typeof lanAddresses> }> {
    return { addresses: lanAddresses() };
  }

  async setWebSession(opts: { txt?: Record<string, string> | null }): Promise<void> {
    this.webSessionTxt = opts?.txt ?? null;
    this.web?.setSession(this.webSessionTxt);
  }

  private stopWebServerQuietly(): void {
    const web = this.web;
    this.web = null;
    if (!web) return;
    web.close(); // every WS guest surfaces as `peer … lost`
    this.context.notifyListeners('webServerState', { state: 'stopped' });
  }

  onData(peer: string, chunk: Buffer): void {
    this.context.notifyListeners('data', { peer, data: chunk.toString('base64') });
  }

  onPeer(peer: string, connected: boolean): void {
    this.context.notifyListeners('peer', { peer, state: connected ? 'connected' : 'lost' });
  }

  /** One multicast DNS socket for publishing and browsing, opened on first use. */
  private mdns(): Bonjour {
    this.bonjour ??= new Bonjour({}, (e: unknown) => console.warn('[LocalMultiplayer] mdns', e));
    return this.bonjour;
  }

  private async stopHosting(): Promise<void> {
    // A DNS-SD goodbye, so guests drop the session from their list; awaited so
    // that close() doesn't destroy the socket before it is sent.
    const advertised = this.advertised;
    this.advertised = null;
    if (advertised) await new Promise<void>((resolve) => advertised.stop(() => resolve()));
    this.host?.close();
    this.host = null;
  }
}

/** A found service in the shape the renderer expects (`LanService`). */
function toJs(service: Bonjour.Service) {
  const txt: Record<string, string> = {};
  for (const [key, value] of Object.entries((service.txt ?? {}) as Record<string, unknown>)) {
    // bonjour-service decodes an empty value ("name=") as the key "name=" without a value.
    if (value == null) txt[key.replace(/=$/, '')] = '';
    else txt[key] = String(value);
  }
  return { serviceName: service.name, host: pickAddress(service), port: service.port, txt };
}

/**
 * The address the answer came from is the host's interface on our network,
 * which matters with several adapters (VPN, virtual switches). Otherwise the
 * first IPv4 address, then any.
 */
function pickAddress(service: Bonjour.Service): string | null {
  const referer = service.referer?.address;
  if (referer && isIPv4(referer)) return referer;
  const addresses = service.addresses ?? [];
  return addresses.find((a) => isIPv4(a)) ?? addresses[0] ?? null;
}

// Discovery contract of @capawesome/capacitor-electron: registration name and bridged methods.
(LocalMultiplayerImpl as unknown as Record<string, unknown>)['__capacitorElectronPlugin'] = {
  name: 'LocalMultiplayer',
  methods: [
    'advertise',
    'startDiscovery',
    'stopDiscovery',
    'connect',
    'send',
    'close',
    'startWebServer',
    'stopWebServer',
    'webServerAddresses',
    'setWebSession',
  ],
};

export { LocalMultiplayerImpl as LocalMultiplayer };
