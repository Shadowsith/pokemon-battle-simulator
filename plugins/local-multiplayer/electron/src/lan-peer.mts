import type { Socket } from 'node:net';

/** What the LAN sockets report back to the plugin. */
export interface LanEvents {
  /** A raw chunk of the peer's TCP stream; JS reassembles the frames. */
  onData(peer: string, chunk: Buffer): void;
  onPeer(peer: string, connected: boolean): void;
}

/**
 * One TCP connection. Every received chunk is forwarded as is; frames are
 * built and split in the renderer (framing.ts), so this class only moves
 * bytes. Node keeps writes in order on its own.
 */
export class LanPeer {
  private closed = false;

  constructor(
    readonly id: string,
    private readonly socket: Socket,
    private readonly events: LanEvents,
    private readonly onClosed: () => void = () => {},
  ) {
    socket.setNoDelay(true);
    socket.setKeepAlive(true);
    socket.on('data', (chunk: Buffer) => {
      if (!this.closed) events.onData(id, chunk);
    });
    socket.on('error', () => this.close()); // 'close' follows; reported once below
    socket.on('close', () => this.close());
  }

  send(data: Buffer): void {
    if (!this.closed) this.socket.write(data);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.socket.destroy();
    this.onClosed();
    this.events.onPeer(this.id, false);
  }
}
