import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { LanEvents } from './lan-peer.mjs';
import { lanAddresses } from './web-addresses.mjs';
import { StaticFiles } from './static-files.mjs';

/**
 * The web server for browser guests (docs/local-webserver-concept.md, 4.2):
 * one port with the web build over HTTP and the play connection over a
 * WebSocket at `/ws?k=<token>`. WebSocket guests surface through the same
 * `LanEvents` stream as TCP guests, with the peer ids `w1`, `w2`, … — the
 * plugin and everything above it cannot tell them apart. Bytes stay opaque:
 * a WS binary frame is one `data` chunk (base64), a send is one binary frame.
 */

const WS_PATH = '/ws';
/** Tournament size: no more browser guests than the mode can seat. */
const MAX_WS_PEERS = 16;
/** Next-free-port tries, when the preferred one is taken. */
const PORT_TRIES = 50;

export interface WebHostOptions {
  /** Preferred port (the fixed 8642); the next free one is used when taken. */
  preferredPort: number;
  /** Directory of the web build (the app's own bundle). */
  webRoot: string;
  /** Access token; the `/ws` upgrade refuses anything else. */
  token: string;
  events: LanEvents;
}

export class WebHost {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  private readonly peers = new Map<string, WebSocket>();
  private nextId = 0;
  private session: Record<string, string> | null = null;
  private readonly files: StaticFiles;
  private closed = false;

  private constructor(
    private readonly server: Server,
    readonly port: number,
    private readonly token: string,
    private readonly events: LanEvents,
    webRoot: string,
  ) {
    this.files = new StaticFiles(webRoot);
    server.on('request', (req, res) => void this.onRequest(req, res));
    server.on('upgrade', (req, socket, head) => this.onUpgrade(req, socket as Duplex, head));
    server.on('error', (e) => console.warn('[LocalMultiplayer] web', e));
  }

  /** Listen on the preferred port, else the next free one; resolves once listening. */
  static open(opts: WebHostOptions): Promise<WebHost> {
    return new Promise((resolve, reject) => {
      let port = opts.preferredPort;
      let tries = PORT_TRIES;
      const tryListen = (): void => {
        const server = createServer();
        server.once('error', (e: NodeJS.ErrnoException) => {
          server.removeAllListeners();
          if (e.code === 'EADDRINUSE' && port !== 0 && --tries > 0) {
            port += 1;
            tryListen();
          } else {
            reject(new Error(e.message));
          }
        });
        server.once('listening', () => {
          server.removeAllListeners('error');
          server.on('error', (e) => console.warn('[LocalMultiplayer] web', e));
          const bound = (server.address() as { port: number }).port;
          resolve(new WebHost(server, bound, opts.token, opts.events, opts.webRoot));
        });
        server.listen(port, '0.0.0.0');
      };
      tryListen();
    });
  }

  /** The session `/api/session` reports to browsers; null = none open (204). */
  setSession(txt: Record<string, string> | null): void {
    this.session = txt;
  }

  /** Send framed bytes to one WS peer, or to every WS peer with "all". */
  send(peer: string, data: Buffer): void {
    if (peer === 'all') {
      for (const socket of this.peers.values()) {
        if (socket.readyState === WebSocket.OPEN) socket.send(data);
      }
      return;
    }
    const socket = this.peers.get(peer);
    if (socket?.readyState === WebSocket.OPEN) socket.send(data);
  }

  /** Close every WS guest (they surface as `peer … lost`) and the HTTP port. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const [id, socket] of [...this.peers]) {
      this.peers.delete(id);
      socket.close(1001, 'Server beendet');
    }
    this.wss.close();
    this.server.close();
    this.server.closeAllConnections();
  }

  private async onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (this.closed) return;
    let pathname = '/';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    if (pathname === '/api/session') {
      res.writeHead(this.session ? 200 : 204, { 'Cache-Control': 'no-store' });
      res.end(this.session ? JSON.stringify(this.session) : undefined);
      return;
    }
    await this.files.serve(req, res, pathname);
  }

  private onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== WS_PATH || url.searchParams.get('k') !== this.token || !this.originAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    if (this.closed || this.peers.size >= MAX_WS_PEERS) {
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      const id = `w${++this.nextId}`;
      this.peers.set(id, ws);
      this.events.onPeer(id, true);
      ws.on('message', (data: Buffer, isBinary: boolean) => {
        // One binary frame = one framed message; text frames carry no protocol.
        if (!isBinary || this.closed) return;
        this.events.onData(id, data);
      });
      ws.on('error', () => ws.terminate());
      ws.on('close', () => {
        if (this.peers.delete(id)) this.events.onPeer(id, false);
      });
    });
  }

  /**
   * Only pages served by this server may open the socket (concept, 7): the
   * Origin must be one of this machine's addresses on our port. Browsers
   * always send the header; plain clients (tests, tools) may omit it.
   */
  private originAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      const o = new URL(origin);
      if (Number(o.port) !== this.port) return false;
      if (o.hostname === 'localhost' || o.hostname === '127.0.0.1') return true;
      return lanAddresses().some((a) => a.ip === o.hostname);
    } catch {
      return false;
    }
  }
}
