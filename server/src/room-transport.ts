/**
 * `RoomTransport` (plan online-server.md, D5): the server-side
 * `MultiplayerTransport` of one room. `HostSession` runs unchanged on top:
 *
 * - `advertise` = register the room (the `RoomManager` already did, by code);
 * - `send(peer)` = that seat's `Connection` (a decoded message object, with
 *   the seat's `resumeToken` attached to `welcome`);
 * - `messages()` / `peerEvents()` = the room's validated inbound messages,
 *   re-encoded with the protocol's `encodeMessage` (JSON bytes), so
 *   `HostSession` decodes them with its own `decodeMessage` guard as if they
 *   came off a LAN wire. The bytes never leave the process.
 *
 * Peer ids start with `w`, like the browser guests of the LAN web-server mode:
 * `HostSession.graceFor` gives them the longer reconnect grace.
 */

import { Subject, EMPTY, Observable } from 'rxjs';
import {
  MultiplayerTransport,
  PeerEvent,
  PeerId,
  PeerMessage,
  SessionInfo,
} from '../../src/app/core/multiplayer/transport';
import {
  encodeMessage,
  PROTOCOL_VERSION,
} from '../../src/app/core/multiplayer/protocol';
import type { InboundMessage, ServerMessage } from './contracts';
import type { Connection } from './contracts';

/** What one room feeds into and reads out of its transport. */
export interface RoomTransportOptions {
  /** The seat's reattach token, created on first `welcome` and kept afterwards. */
  resolveResumeToken(seat: number): string;
}

export class RoomTransport implements MultiplayerTransport {
  readonly kind = 'lan' as const;

  /** The session `advertise` reported (the room code). */
  private info: SessionInfo | null = null;
  private readonly peers = new Map<PeerId, Connection>();
  private readonly peerByConn = new Map<string, PeerId>();
  private readonly messages$ = new Subject<PeerMessage>();
  private readonly peerEvents$ = new Subject<PeerEvent>();
  private closed = false;

  constructor(private readonly opts: RoomTransportOptions) {}

  /** The peer id of a connection, or undefined while it is not seated. */
  peerOf(conn: Connection): PeerId | undefined {
    return this.peerByConn.get(conn.id);
  }

  /** Seat a connection: it gets a fresh peer id (a join, not a reattach). */
  attach(conn: Connection): PeerId {
    let peer = this.peerByConn.get(conn.id);
    if (peer) return peer;
    peer = `w-${conn.id}`;
    this.peers.set(peer, conn);
    this.peerByConn.set(conn.id, peer);
    return peer;
  }

  /** The connection left (the gateway closed it): the seat waits out its grace. */
  detach(conn: Connection): void {
    const peer = this.peerByConn.get(conn.id);
    if (!peer) return;
    this.peers.delete(peer);
    this.peerByConn.delete(conn.id);
    if (!this.closed) this.peerEvents$.next({ peer, state: 'lost' });
  }

  /** One validated inbound message, re-encoded as the bytes a host expects. */
  pushInbound(peer: PeerId, msg: InboundMessage): void {
    if (this.closed) return;
    this.messages$.next({ peer, msg: encodeMessage(msg) });
  }

  /** The session `advertise` reported (the room code), for diagnostics. */
  get sessionInfo(): SessionInfo | null {
    return this.info;
  }

  advertise(session: SessionInfo): Promise<void> {
    this.info = session;
    return Promise.resolve();
  }

  discover(): Observable<SessionInfo[]> {
    return EMPTY;
  }

  connect(): Promise<PeerId> {
    return Promise.reject(new Error('the room transport is host-only'));
  }

  send(peer: PeerId | 'all', msg: Uint8Array): void {
    if (this.closed) return;
    const targets =
      peer === 'all'
        ? [...this.peers.values()]
        : [this.peers.get(peer)].filter((conn): conn is Connection => !!conn);
    for (const conn of targets) {
      const decoded = this.decode(msg);
      if (!decoded) continue;
      conn.send(this.withResumeToken(decoded));
    }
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
    this.peers.clear();
    this.peerByConn.clear();
    this.messages$.complete();
    this.peerEvents$.complete();
  }

  /** Bytes the session encoded (`encodeMessage`) back into a message object. */
  private decode(msg: Uint8Array): ServerMessage | null {
    try {
      const raw = JSON.parse(new TextDecoder().decode(msg)) as Record<string, unknown>;
      if (raw['v'] !== PROTOCOL_VERSION || typeof raw['t'] !== 'string') return null;
      return raw as unknown as ServerMessage;
    } catch {
      return null; // a message this transport itself produced; cannot happen
    }
  }

  /** `welcome` carries the seat's resume token; everything else passes through. */
  private withResumeToken(msg: ServerMessage): ServerMessage {
    if (msg.t !== 'welcome') return msg;
    return { ...msg, resumeToken: this.opts.resolveResumeToken(msg.seat) };
  }
}
