import { BattleViewer, HostBattle } from './host-battle';
import { ClientMessage, Message, PROTOCOL_VERSION } from './protocol';
import { SpectatorRoster } from './spectator-roster';
import { MultiplayerMode } from '../battle/engine/events';
import { startConfigForSeat, viewerSideOf } from '../battle/engine/reveal-filter';
import { PeerId } from './transport';

/** The session pieces the spectator link needs (wired up by the {@link HostSession}). */
export interface SpectatorHostDeps {
  sessionId(): string;
  mode(): MultiplayerMode;
  isStarted(): boolean;
  battle(id: string): HostBattle | undefined;
  seatOfPeer(peer: PeerId): number | null;
  send(peer: PeerId, msg: Message): void;
  notePong(peer: PeerId): void;
  markConnected(peer: PeerId): void;
  broadcastLobby(): void;
}

/**
 * The host's spectator handling, split out of session.ts: the roster of
 * watching peers plus the spectator hello / mid-battle join. Plain class — the
 * {@link HostSession} owns one and delegates to it.
 */
export class SpectatorHostLink {
  /** The spectators watching this session (peers without a seat). */
  readonly roster = new SpectatorRoster();

  constructor(private readonly deps: SpectatorHostDeps) {}

  /**
   * A spectator's hello: the roster takes it (cap {@link MAX_SPECTATORS}) or
   * the join is rejected. Tournaments and minigames cannot be watched; a
   * started battle can — the spectator gets the running battle's start and a
   * snapshot (step 2 and 4 of the spectator plan).
   */
  onHello(msg: Extract<ClientMessage, { t: 'hello' }>, from: PeerId): void {
    const reject = (reason: string) => this.deps.send(from, { v: PROTOCOL_VERSION, t: 'reject', reason });
    if (this.deps.mode() === 'tournament' || this.deps.mode() === 'minigame') {
      reject('Zuschauen ist in diesem Modus nicht möglich.');
      return;
    }
    const reattached = msg.clientId ? this.roster.reattach(msg.clientId, from) : null;
    if (reattached) {
      reattached.name = msg.name;
      reattached.avatarId = msg.avatarId;
    } else if (!this.roster.add(from, msg)) {
      reject('Keine Zuschauerplätze mehr frei.');
      return;
    }
    this.deps.notePong(from);
    this.deps.send(from, { v: PROTOCOL_VERSION, t: 'welcome', sessionId: this.deps.sessionId(), seat: -1, spectator: true });
    this.deps.markConnected(from);
    this.deps.broadcastLobby();
    this.joinRunningBattle(from);
  }

  /**
   * A spectator that joined while the 'main' battle runs gets its start
   * message (so its battle page can open) and the snapshot at the current
   * seq; the events after it arrive live.
   */
  joinRunningBattle(peer: PeerId): void {
    const battle = this.deps.battle('main');
    if (!this.deps.isStarted() || !battle) return;
    // The start is filtered for side 'spectator' (revealed information only, both sides).
    this.deps.send(peer, { v: PROTOCOL_VERSION, t: 'start', battle: 'main', config: startConfigForSeat(battle.config, null) });
    battle.watch(viewerOfSeat(peer, battle, this.deps.seatOfPeer(peer)));
  }
}

/** The viewer a peer is in one battle: its peer id and the side its seat plays (`spectator` for none). */
export function viewerOfSeat(peer: PeerId, battle: HostBattle, seat: number | null): BattleViewer {
  return { peer, side: viewerSideOf(battle.config.seats, seat) };
}

/**
 * Every viewer of one battle: the connected seats' devices plus — for the
 * 'main' battle only — the spectators, with side `spectator` so every event
 * and snapshot they get is filtered to revealed information of both sides
 * (reveal-filter.ts). Tournament battles are seat-only.
 */
export function battleViewers(
  battle: HostBattle,
  seats: ReadonlyMap<number, { peer: PeerId | null }>,
  spectatorPeers: readonly PeerId[]
): BattleViewer[] {
  const viewers: BattleViewer[] = [];
  for (const seat of battle.seats) {
    const peer = seats.get(seat)?.peer;
    if (peer) viewers.push({ peer, side: viewerSideOf(battle.config.seats, seat) });
  }
  if (battle.id === 'main') {
    for (const peer of spectatorPeers) viewers.push({ peer, side: 'spectator' });
  }
  return viewers;
}
