import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { MultiplayerTransport, PeerEvent, PeerId, PeerMessage, SessionInfo } from './transport';

/**
 * Dev transport over `BroadcastChannel` so two browser tabs on `ng serve`
 * can play LAN-style without the native plugin (docs/multiplayer-concept.md,
 * section D). Discovery goes over one well-known channel, session traffic
 * over a per-session channel. Hidden in production web builds — the real LAN
 * back end is the Capacitor plugin.
 */

const DISCOVER_CHANNEL = 'pbsim-mp';
const ADVERTISE_TTL_MS = 4000;

type Envelope =
  | { type: 'advertise'; info: SessionInfo }
  | { type: 'join'; peerId: PeerId }
  | { type: 'peer-joined'; peerId: PeerId }
  | { type: 'msg'; from: PeerId; to: PeerId | 'all'; payload: Uint8Array }
  | { type: 'leave'; peerId: PeerId };

const HOST_PEER: PeerId = 'host';

export class BroadcastChannelTransport implements MultiplayerTransport {
  readonly kind = 'lan' as const;

  private readonly discoverChannel: BroadcastChannel;
  private sessionChannel: BroadcastChannel | null = null;
  private readonly messages$ = new Subject<PeerMessage>();
  private readonly peerEvents$ = new Subject<PeerEvent>();
  private readonly discovered$ = new BehaviorSubject<SessionInfo[]>([]);
  private advertised: SessionInfo | null = null;
  private advertiseTimer: ReturnType<typeof setInterval> | null = null;
  private myPeerId: PeerId | null = null;
  private sessionId: string | null = null;
  private readonly known = new Map<string, { info: SessionInfo; lastSeen: number }>();
  private pruneTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  constructor() {
    this.discoverChannel = new BroadcastChannel(DISCOVER_CHANNEL);
    this.discoverChannel.onmessage = (ev) => this.onDiscoverMessage(ev.data as Envelope);
  }

  advertise(session: SessionInfo): Promise<void> {
    this.advertised = session;
    // The host also opens the session channel so clients can join it.
    const channel = new BroadcastChannel(`pbsim-mp-session-${session.sessionId}`);
    this.sessionChannel = channel;
    channel.onmessage = (ev) => this.onSessionMessage(ev.data as Envelope);
    this.postDiscover({ type: 'advertise', info: session });
    this.advertiseTimer = setInterval(() => this.postDiscover({ type: 'advertise', info: session }), 1000);
    return Promise.resolve();
  }

  discover(): Observable<SessionInfo[]> {
    this.startPruning();
    return this.discovered$; // BehaviorSubject: late subscribers get the current list
  }

  connect(sessionId: string): Promise<PeerId> {
    this.sessionId = sessionId;
    this.myPeerId = `tab-${Math.random().toString(36).slice(2, 10)}`;
    const channel = new BroadcastChannel(`pbsim-mp-session-${sessionId}`);
    this.sessionChannel = channel;
    channel.onmessage = (ev) => this.onSessionMessage(ev.data as Envelope);
    return new Promise<PeerId>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Session nicht gefunden (kein Host aktiv).')), 5000);
      const orig = channel.onmessage!;
      channel.onmessage = (ev) => {
        const env = ev.data as Envelope;
        if (env.type === 'peer-joined' && env.peerId === this.myPeerId) {
          clearTimeout(timer);
          channel.onmessage = orig;
          this.peerEvents$.next({ peer: HOST_PEER, state: 'connected' });
          // The client addresses the host as 'host' (its link id), like the loopback id.
          resolve(HOST_PEER);
        }
        orig.call(channel, ev);
      };
      channel.postMessage({ type: 'join', peerId: this.myPeerId });
    });
  }

  send(peer: PeerId | 'all', msg: Uint8Array): void {
    if (!this.sessionChannel || this.closed) return;
    const from = this.advertised ? HOST_PEER : this.myPeerId!;
    this.sessionChannel.postMessage({ type: 'msg', from, to: peer === 'all' ? 'all' : peer, payload: msg });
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
    if (this.advertiseTimer) clearInterval(this.advertiseTimer);
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    if (this.sessionChannel && this.myPeerId) {
      this.sessionChannel.postMessage({ type: 'leave', peerId: this.advertised ? HOST_PEER : this.myPeerId });
    }
    this.sessionChannel?.close();
    this.discoverChannel.close();
    this.messages$.complete();
    this.peerEvents$.complete();
    this.discovered$.complete();
  }

  // --- discovery channel -----------------------------------------------------

  private postDiscover(env: Envelope): void {
    if (!this.closed) this.discoverChannel.postMessage(env);
  }

  private onDiscoverMessage(env: Envelope): void {
    if (env.type === 'advertise' && !this.advertised) {
      this.known.set(env.info.sessionId, { info: env.info, lastSeen: Date.now() });
      this.emitDiscovered();
    }
  }

  private startPruning(): void {
    if (this.pruneTimer) return;
    this.pruneTimer = setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [id, entry] of this.known) {
        if (now - entry.lastSeen > ADVERTISE_TTL_MS) {
          this.known.delete(id);
          changed = true;
        }
      }
      if (changed) this.emitDiscovered();
    }, 1000);
  }

  private emitDiscovered(): void {
    this.discovered$.next([...this.known.values()].map((e) => e.info));
  }

  // --- session channel ---------------------------------------------------------

  private onSessionMessage(env: Envelope): void {
    if (!this.sessionChannel || this.closed) return;
    switch (env.type) {
      case 'join':
        if (this.advertised) {
          this.peerEvents$.next({ peer: env.peerId, state: 'connected' });
          this.sessionChannel.postMessage({ type: 'peer-joined', peerId: env.peerId });
        }
        break;
      case 'peer-joined':
        // handled by the connect() promise wrapper
        break;
      case 'msg': {
        const from = env.from;
        const mine = this.advertised ? HOST_PEER : this.myPeerId;
        if ((env.to === 'all' || env.to === mine) && from !== mine) {
          this.messages$.next({ peer: from, msg: env.payload });
        }
        break;
      }
      case 'leave':
        this.peerEvents$.next({ peer: env.peerId, state: 'lost' });
        break;
    }
  }
}
