import { LobbySpectator } from './protocol';
import { PeerId } from './transport';

/**
 * The host's spectator roster (plan spectator-mode, step 1): spectators are
 * peers without a seat. Plain class, no transport dependency — the
 * {@link HostSession} wires it to the hello branch and the battle routing.
 */

/** At most this many spectators may watch one session. */
export const MAX_SPECTATORS = 8;

/** One spectator the host knows: its transport peer, name and avatar. */
export interface SpectatorState {
  peer: PeerId;
  name: string;
  avatarId: string;
  /** The device's id from its hello, so a reconnect replaces the stale entry. */
  clientId?: string;
}

/** What the hello of a joining spectator carries (name, avatar, device id). */
export type SpectatorHello = Pick<SpectatorState, 'name' | 'avatarId'> & Partial<Pick<SpectatorState, 'clientId'>>;

export class SpectatorRoster {
  private readonly entries = new Map<PeerId, SpectatorState>();

  /** The spectators watched right now, keyed by peer. */
  peers(): PeerId[] {
    return [...this.entries.keys()];
  }

  get count(): number {
    return this.entries.size;
  }

  has(peer: PeerId): boolean {
    return this.entries.has(peer);
  }

  /** The spectator behind `peer`, if any. */
  byPeer(peer: PeerId): SpectatorState | undefined {
    return this.entries.get(peer);
  }

  /**
   * Take `peer` on as a spectator. False when all {@link MAX_SPECTATORS}
   * places are taken. A device reconnecting with its `clientId` replaces its
   * own stale entry (there is no seat to hold for a spectator).
   */
  add(peer: PeerId, hello: SpectatorHello): boolean {
    const stale = hello.clientId ? this.byClientId(hello.clientId) : undefined;
    if (stale) this.entries.delete(stale.peer);
    if (this.entries.size >= MAX_SPECTATORS) return false;
    this.entries.delete(peer); // a second hello of the same peer starts over
    this.entries.set(peer, { peer, name: hello.name, avatarId: hello.avatarId, clientId: hello.clientId });
    return true;
  }

  /**
   * A spectator reconnected on a new connection with the same `clientId`:
   * move its entry to the new peer. Null when no such spectator is known.
   */
  reattach(clientId: string, peer: PeerId): SpectatorState | null {
    const existing = this.byClientId(clientId);
    if (!existing) return null;
    this.entries.delete(existing.peer);
    existing.peer = peer;
    this.entries.set(peer, existing);
    return existing;
  }

  /** Forget `peer` (it left or its connection dropped); true when it was a spectator. */
  remove(peer: PeerId): boolean {
    return this.entries.delete(peer);
  }

  /** The lobby list of this roster (a dropped spectator is gone right away). */
  list(): LobbySpectator[] {
    return [...this.entries.values()].map((s) => ({ name: s.name, avatarId: s.avatarId, connected: true }));
  }

  private byClientId(clientId: string): SpectatorState | undefined {
    return [...this.entries.values()].find((s) => s.clientId === clientId);
  }
}
