import { Observable } from 'rxjs';
import { BattleFormat } from '../battle/battle-format';
import { MultiplayerMode } from '../battle/engine/events';

/**
 * One transport interface, several back ends (docs/multiplayer-concept.md,
 * section D). LAN (same Wi-Fi / phone hotspot) is the cross-platform path and
 * the only one in scope for now; the Bluetooth back ends (Google Nearby,
 * MultipeerConnectivity) plug in later behind the same interface.
 *
 * Transports move raw bytes (`Uint8Array`); the protocol codec in
 * protocol.ts turns them into messages. The LAN back end frames each message
 * as a 4-byte big-endian length plus payload (see framing.ts).
 */

/** Opaque handle for one connected peer, unique within a session. */
export type PeerId = string;

/** Where a transport connects: the local network, or the dedicated online server (plan D2). */
export type TransportKind = 'lan' | 'online';

/**
 * Online play needs a configured server endpoint. An empty `serverUrl` disables
 * the online feature instead of dialing a localhost (REVIEW-OS-A-code #3 /
 * REVIEW-OS-A-security #7): shipped builds default to `wss://clash.devmay.de`
 * (src/environments/environment.prod.ts), and a deployment that has no server
 * clears it.
 */
export function onlineServerConfigured(serverUrl: string): boolean {
  return serverUrl.trim().length > 0;
}

/** What a host broadcasts so clients can find the session (DNS-SD on LAN). */
export interface SessionInfo {
  sessionId: string;
  transport: TransportKind;
  hostName: string;
  mode: MultiplayerMode;
  format: BattleFormat;
  maxSeats: number;
  advertisedAt: number;
  /**
   * Spectators may join (PvP 1 vs 1, coop, coop run). Older payloads do not
   * carry it: consumers fall back to false.
   */
  spectatable?: boolean;
  /** Spectators currently watching. Older payloads do not carry it: fall back to 0. */
  spectators?: number;
  /** Minigame mode: the game id the host chose. */
  game?: string;
}

export interface PeerMessage {
  peer: PeerId;
  msg: Uint8Array;
}

export interface PeerEvent {
  peer: PeerId;
  state: 'connected' | 'lost';
}

export interface MultiplayerTransport {
  readonly kind: TransportKind;
  /** Host: publish the session so clients can discover it. */
  advertise(session: SessionInfo): Promise<void>;
  /** Client: the currently discoverable sessions (emits again on change). */
  discover(): Observable<SessionInfo[]>;
  /** Client: join a discovered session; resolves with this peer's id. */
  connect(sessionId: string): Promise<PeerId>;
  /** Send one framed message to a peer, or to all peers ('all', host only). */
  send(peer: PeerId | 'all', msg: Uint8Array): void;
  messages(): Observable<PeerMessage>;
  peerEvents(): Observable<PeerEvent>;
  close(): Promise<void>;
}
