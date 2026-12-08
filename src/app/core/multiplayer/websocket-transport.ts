import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { encodeFrame, FrameJoiner } from './framing';
import { sessionFromTxt } from './lan-transport';
import { MultiplayerTransport, PeerEvent, PeerId, PeerMessage, SessionInfo } from './transport';

/**
 * Guest transport of the web guest mode (docs/local-webserver-concept.md,
 * 5.1): the page was served by a multiplayer host over HTTP, and speaks the
 * same framed bytes (4-byte length + payload, framing.ts) over a WebSocket
 * at `/ws?k=<token>` on the page's own origin. Discovery is no DNS-SD: it
 * polls the host's `/api/session` for its open session.
 */

const HOST_PEER: PeerId = 'host';
const POLL_MS = 2000;
const CONNECT_TIMEOUT_MS = 5000;

export class WebSocketTransport implements MultiplayerTransport {
  readonly kind = 'lan' as const;

  private readonly messages$ = new Subject<PeerMessage>();
  private readonly peerEvents$ = new Subject<PeerEvent>();
  private readonly discovered$ = new BehaviorSubject<SessionInfo[]>([]);
  /** One socket per connect; a reconnect closes the old one first. */
  private socket: WebSocket | null = null;
  private readonly joiner = new FrameJoiner();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  /** The session currently reported by `/api/session`; `connect` accepts only it. */
  private current: SessionInfo | null = null;
  private polling = false;
  private closed = false;

  constructor(
    private readonly base: { token: string },
    /** Injectable for tests. */
    private readonly openSocket: (url: string) => WebSocket = (url) => new WebSocket(url),
    private readonly fetchFn: (input: string) => Promise<Response> = (input) => fetch(input),
  ) {}

  /** A browser cannot open servers; only hosts serve this app. */
  advertise(): Promise<void> {
    return Promise.reject(new Error('Hosten ist im Browser nicht möglich.'));
  }

  /** The host's open session, or none while `/api/session` answers 204. */
  discover(): Observable<SessionInfo[]> {
    if (!this.polling) {
      this.polling = true;
      void this.poll();
      this.pollTimer = setInterval(() => void this.poll(), POLL_MS);
    }
    return this.discovered$;
  }

  async connect(sessionId: string): Promise<PeerId> {
    if (this.closed) throw new Error('Transport geschlossen.');
    if (sessionId !== this.current?.sessionId) throw new Error('Session nicht gefunden (kein Host aktiv).');
    if (this.socket) {
      this.forget(this.socket);
      try {
        this.socket.close();
      } catch {
        // already gone
      }
      this.socket = null;
    }
    const url = `ws://${location.host}/ws?k=${encodeURIComponent(this.base.token)}`;
    const socket = this.openSocket(url);
    socket.binaryType = 'arraybuffer';
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Verbindung zum Host fehlgeschlagen: Zeitüberschreitung.')), CONNECT_TIMEOUT_MS);
      socket.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      socket.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Verbindung zum Host fehlgeschlagen.'));
      };
    });
    this.socket = socket;
    socket.onmessage = (ev) => {
      // Every WS message is one frame, but frames may still be split (concept 5.1).
      if (!(ev.data instanceof ArrayBuffer)) return;
      try {
        for (const msg of this.joiner.push(new Uint8Array(ev.data))) {
          this.messages$.next({ peer: HOST_PEER, msg });
        }
      } catch (e) {
        console.warn('[ws] dropped corrupt stream', e);
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.peerEvents$.next({ peer: HOST_PEER, state: 'lost' });
    };
    // Same order as the native plugin: the connected event arrives before the resolve.
    this.peerEvents$.next({ peer: HOST_PEER, state: 'connected' });
    return HOST_PEER;
  }

  send(_peer: PeerId | 'all', msg: Uint8Array): void {
    // The guest addresses only the host; the socket routes to it.
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(encodeFrame(msg));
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
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.polling = false;
    if (this.socket) {
      this.forget(this.socket);
      this.socket.close();
      this.socket = null;
    }
    this.messages$.complete();
    this.peerEvents$.complete();
    this.discovered$.complete();
  }

  /** Detach the handlers before closing, so `lost` is not reported for a deliberate close. */
  private forget(socket: WebSocket): void {
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
  }

  private async poll(): Promise<void> {
    if (this.closed) return;
    try {
      const res = await this.fetchFn('/api/session');
      if (res.status === 204) {
        this.current = null;
        this.emit([]);
        return;
      }
      if (!res.ok) return; // keep the last known state on transient errors
      const txt = (await res.json()) as Record<string, string>;
      const info = sessionFromTxt(txt);
      if (!info) return;
      this.current = info;
      this.emit([info]);
    } catch {
      // The host is unreachable (same network? permission?); the next poll tries again.
    }
  }

  private emit(list: SessionInfo[]): void {
    if (!this.closed) this.discovered$.next(list);
  }
}
