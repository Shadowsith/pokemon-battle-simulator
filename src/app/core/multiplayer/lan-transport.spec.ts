import { PluginListenerHandle } from '@capacitor/core';
import { firstValueFrom, filter } from 'rxjs';
import { TeamPokemon } from '../models/team.model';
import { fromBase64, LanTransport, sessionFromTxt, sessionToTxt, toBase64 } from './lan-transport';
import { LocalMultiplayerPlugin } from './local-multiplayer.plugin';
import { HostSession } from './session';
import { ClientSession } from './client-session';
import { SessionInfo } from './transport';

/**
 * An in-memory stand-in for the native plugin: DNS-SD becomes a shared
 * service list, TCP a byte pipe that delivers every write in 3-byte chunks,
 * so frames always arrive split across `data` events.
 */
class FakeLan {
  readonly hosts = new Map<string, FakePlugin>();
  readonly all: FakePlugin[] = [];
}

class FakePlugin {
  private readonly listeners = new Map<string, ((ev: never) => void)[]>();
  private readonly links = new Map<string, { other: FakePlugin; idThere: string }>();
  private service: { serviceName: string; txt: Record<string, string> } | null = null;
  private discovering = false;
  private nextPeer = 0;
  readonly address: string;
  /** Every connect call, as the transport passed it. */
  readonly connects: { host: string; port: number }[] = [];

  /** `ios`: found hosts carry a Bonjour token (`bonjour:<name>`, port 0) instead of an address. */
  constructor(
    private readonly net: FakeLan,
    private readonly style: 'address' | 'ios' = 'address'
  ) {
    net.all.push(this);
    this.address = `10.0.0.${net.all.length}`;
  }

  addListener(event: string, fn: (ev: never) => void): Promise<PluginListenerHandle> {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
    return Promise.resolve({ remove: async () => {
        this.listeners.set(event, (this.listeners.get(event) ?? []).filter((f) => f !== fn));
      }
    });
  }

  emit(event: string, ev: unknown): void {
    for (const fn of this.listeners.get(event) ?? []) fn(ev as never);
  }

  async advertise(opts: { serviceName: string; txt: Record<string, string> }): Promise<{ port: number }> {
    this.service = opts;
    this.net.hosts.set(this.address, this);
    for (const p of this.net.all) if (p.discovering) p.emit('serviceFound', this.serviceEvent(p.style));
    return { port: 4000 };
  }

  async startDiscovery(): Promise<void> {
    this.discovering = true;
    for (const h of this.net.hosts.values()) this.emit('serviceFound', h.serviceEvent(this.style));
  }

  async stopDiscovery(): Promise<void> {
    this.discovering = false;
  }

  async connect(opts: { host: string; port: number }): Promise<{ peer: string }> {
    this.connects.push(opts);
    const host = opts.host.startsWith('bonjour:')
      ? [...this.net.hosts.values()].find((h) => `bonjour:${h.service?.serviceName}` === opts.host)
      : this.net.hosts.get(opts.host);
    if (!host) throw new Error('Verbindung zum Host fehlgeschlagen');
    const idThere = `c${++host.nextPeer}`;
    this.links.set('host', { other: host, idThere });
    host.links.set(idThere, { other: this, idThere: 'host' });
    host.emit('peer', { peer: idThere, state: 'connected' });
    this.emit('peer', { peer: 'host', state: 'connected' });
    return { peer: 'host' };
  }

  async send(opts: { peer: string; data: string }): Promise<void> {
    const targets = opts.peer === 'all' ? [...this.links.values()] : [this.links.get(opts.peer)].filter((l) => !!l);
    const bytes = fromBase64(opts.data);
    for (const { other, idThere } of targets) {
      for (let i = 0; i < bytes.length; i += 3) {
        const chunk = toBase64(bytes.subarray(i, i + 3));
        queueMicrotask(() => other.emit('data', { peer: idThere, data: chunk }));
      }
    }
  }

  async close(): Promise<void> {
    for (const { other, idThere } of this.links.values()) {
      other.links.delete(idThere);
      other.emit('peer', { peer: idThere, state: 'lost' });
    }
    this.links.clear();
    this.net.hosts.delete(this.address);
    for (const p of this.net.all) if (p.discovering && this.service) p.emit('serviceLost', { serviceName: this.service.serviceName });
  }

  async openSettings(): Promise<void> {}

  // --- web server (only the Electron plugin implements these so far) --------

  readonly webSessionCalls: (Record<string, string> | null)[] = [];

  async startWebServer(opts: { port?: number }): Promise<{ port: number; token: string; addresses: never[] }> {
    return { port: opts?.port ?? 8642, token: 'token-1234', addresses: [] };
  }

  async stopWebServer(): Promise<void> {}

  async webServerAddresses(): Promise<{ addresses: never[] }> {
    return { addresses: [] };
  }

  async setWebSession(opts: { txt: Record<string, string> | null }): Promise<void> {
    this.webSessionCalls.push(opts.txt);
  }

  /** The service as a browser of the given style reports it. */
  private serviceEvent(style: 'address' | 'ios') {
    const name = this.service!.serviceName;
    return style === 'ios'
      ? { serviceName: name, host: `bonjour:${name}`, port: 0, txt: this.service!.txt }
      : { serviceName: name, host: this.address, port: 4000, txt: this.service!.txt };
  }
}

const APP = '1.0.0';
const team: TeamPokemon[] = [
  { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'], moves: ['tackle'], item: null }
];

describe('LanTransport', () => {
  it('round-trips SessionInfo through TXT records and ignores foreign services', () => {
    const info: SessionInfo = {
      sessionId: 'sess-1',
      transport: 'lan',
      hostName: 'Rot',
      mode: 'coop',
      format: 'doubles',
      maxSeats: 2,
      advertisedAt: 123
    };
    expect(sessionFromTxt(sessionToTxt(info))).toEqual(info);
    expect(
      sessionFromTxt(
        sessionToTxt({ ...info, spectatable: true, spectators: 3 })
      )
    ).toEqual({ ...info, spectatable: true, spectators: 3 });
    // An older host without the spectator fields: absent stays absent (consumers fall back to false / 0).
    expect(sessionFromTxt({ id: 'sess-1', name: 'Rot', mode: 'coop', fmt: 'doubles', seats: '2', at: '123' })?.spectatable).toBeUndefined();
    expect(sessionFromTxt({ id: 'sess-1', name: 'Rot', mode: 'coop', fmt: 'doubles', seats: '2', at: '123' })?.spectators).toBeUndefined();
    expect(sessionFromTxt({ id: 'x', mode: 'chess', fmt: 'singles', seats: '2' })).toBeNull();
  });

  it('base64 survives every byte value', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it('a guest discovers the host, joins and both see the lobby over split TCP chunks', async () => {
    const net = new FakeLan();
    const hostTransport = new LanTransport(new FakePlugin(net) as unknown as LocalMultiplayerPlugin);
    const guestTransport = new LanTransport(new FakePlugin(net) as unknown as LocalMultiplayerPlugin);
    const guestList = guestTransport.discover();

    const host = new HostSession({
      transport: hostTransport,
      role: 'host',
      name: 'Host',
      avatarId: 'red',
      appVersion: APP,
      legalMoves: async () => ['tackle'],
      format: 'singles',
      maxSeats: 2
    });
    const info = await host.open();
    // The host never lists its own session.
    expect(await firstValueFrom(hostTransport.discover())).toEqual([]);
    const found = await firstValueFrom(guestList.pipe(filter((l) => l.length > 0)));
    expect(found.map((s) => s.sessionId)).toEqual([info.sessionId]);

    const guest = new ClientSession({
      transport: guestTransport,
      role: 'client',
      name: 'Gast',
      avatarId: 'blue',
      appVersion: APP,
      target: found[0]
    });
    const welcome = await guest.join();
    expect(welcome.seat).toBe(1);

    guest.setTeam(team);
    const lobby = await firstValueFrom(guest.lobby$.pipe(filter((l) => !!l.seats[1]?.teamPreview)));
    expect(lobby.seats.map((s) => s.name)).toEqual(['Host', 'Gast']);

    // Closing the host tells the guest at once (leave message + lost socket) and drops the service.
    const lost = firstValueFrom(guest.peerEvents$.pipe(filter((e) => e.state === 'lost')));
    await host.close();
    expect((await lost).peer).toBe('host');
    expect(await firstValueFrom(guestList)).toEqual([]);
    await guest.close();
  });

  it('connect to an unknown session fails with the lobby error text', async () => {
    const transport = new LanTransport(new FakePlugin(new FakeLan()) as unknown as LocalMultiplayerPlugin);
    await expectAsync(transport.connect('nope')).toBeRejectedWithError(/Session nicht gefunden/);
    await transport.close();
  });

  it('an iOS guest connects with the Bonjour token it found, unchanged', async () => {
    const net = new FakeLan();
    const hostTransport = new LanTransport(new FakePlugin(net) as unknown as LocalMultiplayerPlugin);
    const guestPlugin = new FakePlugin(net, 'ios');
    const guestTransport = new LanTransport(guestPlugin as unknown as LocalMultiplayerPlugin);
    const guestList = guestTransport.discover();
    const info: SessionInfo = {
      sessionId: 'sess-ios',
      transport: 'lan',
      hostName: 'Rot',
      mode: 'pvp-1v1',
      format: 'singles',
      maxSeats: 2,
      advertisedAt: 1
    };
    await hostTransport.advertise(info);
    const found = await firstValueFrom(guestList.pipe(filter((l) => l.length > 0)));
    expect(found.map((s) => s.sessionId)).toEqual(['sess-ios']);

    expect(await guestTransport.connect('sess-ios')).toBe('host');
    expect(guestPlugin.connects).toEqual([{ host: 'bonjour:sess-ios', port: 0 }]);
    await guestTransport.close();
    await hostTransport.close();
  });

  it('reports local network access from discoveryState and ignores plain failures', async () => {
    const plugin = new FakePlugin(new FakeLan());
    const transport = new LanTransport(plugin as unknown as LocalMultiplayerPlugin);
    const seen: string[] = [];
    transport.permission().subscribe((p) => seen.push(p));
    plugin.emit('discoveryState', { state: 'denied', reason: 'Kein Zugriff auf das lokale Netzwerk' });
    plugin.emit('discoveryState', { state: 'failed', reason: 'x' });
    plugin.emit('discoveryState', { state: 'ready' });
    expect(seen).toEqual(['unknown', 'denied', 'granted']);
    await transport.close();
  });

  it('advertise and close tell the web server which session to report to browsers', async () => {
    const plugin = new FakePlugin(new FakeLan());
    const transport = new LanTransport(plugin as unknown as LocalMultiplayerPlugin);
    const info: SessionInfo = {
      sessionId: 'sess-web',
      transport: 'lan',
      hostName: 'Rot',
      mode: 'coop',
      format: 'doubles',
      maxSeats: 2,
      advertisedAt: 1
    };
    await transport.advertise(info);
    expect(plugin.webSessionCalls).toEqual([sessionToTxt(info)]);
    await transport.close();
    expect(plugin.webSessionCalls[1]).toBeNull();
  });

  it('passes the web server calls through to the plugin', async () => {
    const plugin = new FakePlugin(new FakeLan());
    const transport = new LanTransport(plugin as unknown as LocalMultiplayerPlugin);
    const info = await transport.startWebServer(1234);
    expect(info).toEqual({ port: 1234, token: 'token-1234', addresses: [] });
    await expectAsync(transport.stopWebServer()).toBeResolved();
    await expectAsync(transport.refreshWebServerAddresses()).toBeResolvedTo([]);
    await transport.close();
  });
});
