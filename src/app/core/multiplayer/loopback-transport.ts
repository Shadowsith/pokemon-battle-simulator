import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { MultiplayerTransport, PeerEvent, PeerId, PeerMessage, SessionInfo } from './transport';

/**
 * In-memory transport for unit and integration tests: a {@link LoopbackNetwork}
 * is the shared "medium", any number of {@link LoopbackTransport}s plug into
 * it and exchange bytes exactly like the LAN back end would (minus the wire).
 */

let nextId = 1;

export class LoopbackNetwork {
  private readonly hosts = new Map<string, LoopbackTransport>();
  private readonly discovered$ = new BehaviorSubject<SessionInfo[]>([]);

  register(sessionId: string, host: LoopbackTransport): void {
    this.hosts.set(sessionId, host);
    this.emit();
  }

  unregister(sessionId: string): void {
    if (this.hosts.delete(sessionId)) this.emit();
  }

  hostOf(sessionId: string): LoopbackTransport | undefined {
    return this.hosts.get(sessionId);
  }

  discovered(): Observable<SessionInfo[]> {
    return this.discovered$.asObservable();
  }

  newPeerId(): PeerId {
    return `peer-${nextId++}`;
  }

  private emit(): void {
    this.discovered$.next([...this.hosts.values()].map((h) => h.advertised!));
  }
}

export class LoopbackTransport implements MultiplayerTransport {
  readonly kind = 'lan' as const;

  /** The session this transport advertises (host) — set by advertise(). */
  advertised: SessionInfo | null = null;

  private readonly network: LoopbackNetwork;
  private readonly links = new Map<PeerId, LoopbackTransport>();
  private readonly messages$ = new Subject<PeerMessage>();
  private readonly peerEvents$ = new Subject<PeerEvent>();
  private closed = false;

  constructor(network: LoopbackNetwork) {
    this.network = network;
  }

  advertise(session: SessionInfo): Promise<void> {
    this.advertised = session;
    this.network.register(session.sessionId, this);
    return Promise.resolve();
  }

  discover(): Observable<SessionInfo[]> {
    return this.network.discovered();
  }

  connect(sessionId: string): Promise<PeerId> {
    if (this.closed) return Promise.reject(new Error('transport closed'));
    const host = this.network.hostOf(sessionId);
    if (!host || host === this) return Promise.reject(new Error(`no such session: ${sessionId}`));
    const peerId = this.network.newPeerId();
    this.links.set(peerId, host);
    host.links.set(peerId, this);
    host.peerEvents$.next({ peer: peerId, state: 'connected' });
    this.peerEvents$.next({ peer: peerId, state: 'connected' });
    return Promise.resolve(peerId);
  }

  send(peer: PeerId | 'all', msg: Uint8Array): void {
    if (this.closed) return;
    const targets = peer === 'all' ? [...this.links.entries()] : [[peer, this.links.get(peer)]] as [PeerId, LoopbackTransport | undefined][];
    for (const [id, remote] of targets) {
      if (remote) remote.messages$.next({ peer: id, msg: msg.slice() });
    }
  }

  messages(): Observable<PeerMessage> {
    return this.messages$.asObservable();
  }

  peerEvents(): Observable<PeerEvent> {
    return this.peerEvents$.asObservable();
  }

  /** Tests: cut every connection without closing (a Wi-Fi hiccup); the transport can connect again. */
  drop(): void {
    this.cutLinks();
  }

  /** Detach first, then report: a listener may reconnect right away. */
  private cutLinks(): void {
    const links = [...this.links];
    this.links.clear();
    for (const [id, remote] of links) {
      remote.links.delete(id);
      remote.peerEvents$.next({ peer: id, state: 'lost' });
      this.peerEvents$.next({ peer: id, state: 'lost' });
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.advertised) this.network.unregister(this.advertised.sessionId);
    this.cutLinks();
    this.messages$.complete();
    this.peerEvents$.complete();
  }
}
