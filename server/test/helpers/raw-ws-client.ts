/**
 * A raw WebSocket client over a bare TCP socket (no `ws`), used where the
 * gateway spec needs a client that does NOT answer pings: `ws` replies to
 * ping frames automatically, but a dead socket that misses two heartbeat
 * pings must get terminated.
 */

import { connect as netConnect, type Socket } from 'node:net';
import { randomBytes } from 'node:crypto';

export class RawWsClient {
  private constructor(readonly socket: Socket) {}

  /** Performs the HTTP upgrade by hand and resolves once the server sent 101. */
  static connect(port: number, headers: Record<string, string> = {}): Promise<RawWsClient> {
    return new Promise((resolve, reject) => {
      const key = randomBytes(16).toString('base64');
      const socket = netConnect({ port, host: '127.0.0.1' });
      socket.once('error', reject);
      socket.once('connect', () => {
        const request =
          `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\n` +
          `Connection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n` +
          Object.entries(headers)
            .map(([name, value]) => `${name}: ${value}`)
            .join('\r\n') + '\r\n\r\n';
        const onData = (chunk: Buffer): void => {
          buffer = Buffer.concat([buffer, chunk]);
          const text = buffer.toString('utf8');
          if (!text.includes('\r\n\r\n')) return;
          socket.off('data', onData);
          socket.off('error', reject);
          if (!text.startsWith('HTTP/1.1 101')) {
            socket.destroy();
            reject(new Error(`upgrade failed: ${text.split('\r\n')[0]}`));
            return;
          }
          resolve(new RawWsClient(socket));
        };
        let buffer = Buffer.alloc(0);
        socket.on('data', onData);
        socket.write(request);
      });
    });
  }

  /** One masked client frame (clients must mask; RFC 6455 §5.1). */
  sendFrame(opcode: number, payload: Buffer): void {
    const mask = randomBytes(4);
    const head = Buffer.alloc(2);
    head[0] = 0x80 | opcode;
    let length: Buffer = Buffer.alloc(0);
    if (payload.length < 126) head[1] = 0x80 | payload.length;
    else {
      head[1] = 0x80 | 126;
      length = Buffer.alloc(2);
      length.writeUInt16BE(payload.length);
    }
    const masked = Buffer.allocUnsafe(payload.length);
    for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([head, length, mask, masked]));
  }

  sendBinary(bytes: Uint8Array): void {
    this.sendFrame(0x2, Buffer.from(bytes));
  }

  /** Resolves when the server closes / terminates the connection. */
  waitClosed(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('raw socket not closed within timeout')), timeoutMs);
      this.socket.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  destroy(): void {
    this.socket.destroy();
  }
}
