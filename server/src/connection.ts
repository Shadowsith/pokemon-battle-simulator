/**
 * One accepted client connection (docs/multiplayer-server-concept.md, gateway
 * section): wraps the `ws` socket, encodes outgoing messages with the
 * configured wire format (binary frames for MessagePack, text frames for
 * JSON) and carries the identity from the accepted `hello`.
 */

import { encode, type WireFormat } from '../../src/app/core/multiplayer/codec';
import { ServerLogger } from './logger';
import type { Connection as ConnectionContract, PlayerProfile, ServerMessage } from './contracts';

/** Socket surface a {@link Connection} needs (`ws.WebSocket` satisfies it). */
export interface ConnectionSocket {
  send(data: string | Uint8Array, options?: { binary?: boolean }): void;
  close(code: number, reason: string): void;
  /** ws's bufferedAmount; sockets without it simply skip the backpressure check. */
  readonly bufferedAmount?: number;
}

/** Close code for a non-reading client (policy violation). */
export const CLOSE_BACKPRESSURE = 1008;

/** ws allows close reasons up to 123 UTF-8 bytes; stay clearly below that. */
const MAX_CLOSE_REASON_CHARS = 100;

const textDecoder = new TextDecoder();

export class Connection implements ConnectionContract {
  private currentClientId: string | undefined;
  private currentProfile: PlayerProfile = { name: '', avatarId: '', guest: true };
  private readonly log = ServerLogger.for('Connection');

  constructor(
    private readonly socket: ConnectionSocket,
    readonly id: string,
    readonly ip: string,
    private readonly wireFormat: WireFormat,
    private readonly maxBufferedBytes = 1024 * 1024,
  ) {}

  /**
   * Outbound backpressure: a client that never reads must not grow the socket
   * buffer without bound (REVIEW-OS-W2-security M4). Over the cap the
   * connection is closed and the send is dropped.
   */
  private overBuffered(): boolean {
    const buffered = this.socket.bufferedAmount;
    if (buffered === undefined || buffered <= this.maxBufferedBytes) return false;
    this.log.warn('send', 'outbound buffer over the cap; closing', {
      id: this.id,
      bufferedAmount: buffered,
      cap: this.maxBufferedBytes,
    });
    this.close(CLOSE_BACKPRESSURE, 'backpressure');
    return true;
  }

  get clientId(): string | undefined {
    return this.currentClientId;
  }

  get profile(): PlayerProfile {
    return this.currentProfile;
  }

  /** Applies the identity of an accepted `hello` (exactly once per connection). */
  completeHello(clientId: string | undefined, profile: PlayerProfile): void {
    this.currentClientId = clientId;
    this.currentProfile = profile;
  }

  /** Applies an accepted `setProfile`; `guest` and `ai` stay as the hello set them. */
  updateProfile(name: string, avatarId: string): void {
    this.currentProfile = { ...this.currentProfile, name, avatarId };
  }

  /** Encodes with the configured wire format; failures are logged, never thrown. */
  send(msg: ServerMessage): void {
    if (this.overBuffered()) return;
    try {
      const bytes = encode(msg, this.wireFormat);
      if (this.wireFormat === 'msgpack') this.socket.send(bytes, { binary: true });
      else this.socket.send(textDecoder.decode(bytes));
    } catch (err) {
      this.log.error('send', 'failed to encode message', { err, id: this.id, t: msg['t'] });
    }
  }

  /** Starts a clean close with the given code; the reason is truncated safely. */
  close(code: number, reason: string): void {
    this.socket.close(code, reason.slice(0, MAX_CLOSE_REASON_CHARS));
  }
}
