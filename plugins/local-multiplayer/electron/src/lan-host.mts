import { createServer, type AddressInfo, type Server } from 'node:net';
import { LanEvents, LanPeer } from './lan-peer.mjs';

/** The host's TCP server: accepts guests and gives each one a peer id ("c1", "c2", …). */
export class LanHost {
  private readonly peers = new Map<string, LanPeer>();
  private nextId = 0;

  private constructor(
    private readonly server: Server,
    private readonly events: LanEvents,
  ) {
    server.on('connection', (socket) => {
      const id = `c${++this.nextId}`;
      const peer = new LanPeer(id, socket, events, () => this.peers.delete(id));
      this.peers.set(id, peer);
      events.onPeer(id, true);
    });
  }

  /** Listen on any free port on all interfaces; DNS-SD tells the guests which. */
  static open(events: LanEvents): Promise<LanHost> {
    return new Promise((resolve, reject) => {
      const server = createServer();
      server.once('error', reject);
      server.listen(0, () => {
        server.off('error', reject);
        server.on('error', (e) => console.warn('[LocalMultiplayer] server', e));
        resolve(new LanHost(server, events));
      });
    });
  }

  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  /** Send to one peer, or to every peer with "all". */
  send(peer: string, data: Buffer): void {
    if (peer === 'all') for (const p of this.peers.values()) p.send(data);
    else this.peers.get(peer)?.send(data);
  }

  close(): void {
    this.server.close();
    for (const p of [...this.peers.values()]) p.close();
    this.peers.clear();
  }
}
