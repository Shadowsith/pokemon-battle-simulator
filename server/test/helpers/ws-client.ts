/**
 * A `ws`-based test client for gateway specs: connects, records every frame
 * (decoded), sends MessagePack or JSON frames and waits for closes.
 */

import { WebSocket } from 'ws';
import { encode, decode, type WireFormat } from '../../../src/app/core/multiplayer/codec';
import { PROTOCOL_VERSION, type HelloMessage } from '../../../src/app/core/multiplayer/protocol';

/** A valid `hello` for the current protocol version. */
export function helloMessage(overrides: Partial<HelloMessage> = {}): HelloMessage {
  return {
    v: PROTOCOL_VERSION,
    t: 'hello',
    protocol: PROTOCOL_VERSION,
    appVersion: 'spec',
    name: 'Tester',
    avatarId: 'red',
    clientId: 'device-1',
    ...overrides,
  };
}

export interface ReceivedFrame {
  /** Decoded message value (msgpack binary or JSON text). */
  value: unknown;
  isBinary: boolean;
}

export interface TestClient {
  readonly ws: WebSocket;
  readonly received: ReceivedFrame[];
  /** Sends a message encoded for `format` (binary for msgpack, text for json). */
  send(msg: unknown, format?: WireFormat): void;
  /** Sends a raw text frame (an "old build" speaks JSON text). */
  sendText(text: string): void;
  /** Sends raw bytes as a binary frame (malformed payloads, flooding). */
  sendRaw(bytes: Uint8Array): void;
  nextMessage(timeoutMs?: number): Promise<ReceivedFrame>;
  waitClose(timeoutMs?: number): Promise<{ code: number; reason: string }>;
  close(): void;
}

export function connect(
  url: string,
  options: { headers?: Record<string, string> } = {},
): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: options.headers });
    const received: ReceivedFrame[] = [];
    const waiters: { resolve: (frame: ReceivedFrame) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }[] = [];
    ws.on('message', (data, isBinary) => {
      const payload = isBinary
        ? data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : (Array.isArray(data) ? Buffer.concat(data) : (data as Buffer))
        : data.toString('utf8');
      const decoded = decode(payload, isBinary ? 'msgpack' : 'json');
      const frame: ReceivedFrame = {
        value: decoded.ok ? decoded.value : undefined,
        isBinary,
      };
      received.push(frame);
      const waiter = waiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(frame);
      }
    });
    // Settle exactly once: an upgrade rejection (403/429/503) fires 'error'
    // after ws already left CONNECTING, so the readyState check would hang.
    let settled = false;
    const fail = (err: Error): void => {
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(err);
      }
      if (!settled) {
        settled = true;
        reject(err);
      }
    };
    ws.on('error', fail);
    ws.on('close', () => {
      if (!settled) fail(new Error('connection closed before open'));
    });
    ws.on('open', () => {
      if (settled) return;
      settled = true;
      const client: TestClient = {
        ws,
        received,
        send: (msg: unknown, format: WireFormat = 'msgpack'): void => {
          const bytes = encode(msg, format);
          if (format === 'msgpack') ws.send(bytes, { binary: true });
          else ws.send(new TextDecoder().decode(bytes));
        },
        sendText: (text: string): void => {
          ws.send(text);
        },
        sendRaw: (bytes: Uint8Array): void => {
          ws.send(bytes, { binary: true });
        },
        nextMessage: (timeoutMs = 3000): Promise<ReceivedFrame> => {
          const buffered = received.shift();
          if (buffered) return Promise.resolve(buffered);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error('no message within timeout')), timeoutMs);
            waiters.push({ resolve: res, reject: rej, timer });
          });
        },
        waitClose: (timeoutMs = 3000): Promise<{ code: number; reason: string }> => {
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error('no close within timeout')), timeoutMs);
            ws.once('close', (code, reason) => {
              clearTimeout(timer);
              res({ code, reason: reason.toString('utf8') });
            });
          });
        },
        close: (): void => {
          ws.close();
        },
      };
      resolve(client);
    });
  });
}
