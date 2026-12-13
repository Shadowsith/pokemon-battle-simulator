import { Subject } from 'rxjs';
import { MgButtonInput, MinigameDifficulty, MinigameResult, MinigameStartConfig } from '../minigames/minigame-types';
import { MgFrameMessage, MgStartMessage, Message, PROTOCOL_VERSION } from './protocol';
import { PeerId } from './transport';
import { buildMgStart } from './minigame-start';

/** The lobby-seat shape the minigame link reads and writes (a `SeatState` fits). */
export interface MinigameLobbySeat {
  seat: number;
  peer: PeerId | null;
  name: string;
  avatarId: string;
  /** Minigame mode: the species this seat picked in the lobby. */
  species?: number;
}

/** The session pieces the minigame link needs (wired up by the {@link HostSession}). */
export interface MinigameHostDeps {
  /** The lobby's minigame pick (game + NPC difficulty); undefined outside minigame mode. */
  readonly minigame: { game: string; difficulty: MinigameDifficulty } | undefined;
  isStarted(): boolean;
  markStarted(): void;
  seats(): MinigameLobbySeat[];
  seatOfPeer(peer: PeerId): number | null;
  send(peer: PeerId, msg: Message): void;
  broadcast(msg: Message): void;
  broadcastLobby(): void;
}

/**
 * The host's minigame-mode handling (docs/minigames-concept.md, section 7),
 * split out of session.ts: lobby species picks, round start (`mgStart`), the
 * frame / end broadcast and the guests' button inputs. Plain class — the
 * {@link HostSession} owns one and delegates to it.
 */
export class MinigameHostLink {
  constructor(
    private readonly deps: MinigameHostDeps,
    private readonly startSub: Subject<MinigameStartConfig>,
    private readonly inputsSub: Subject<{ seat: number; inputs: MgButtonInput[] }>
  ) {}

  /** The host's own seat picked its Pokémon in the lobby (cosmetic; the round keeps it). */
  setLocalPick(species: number): void {
    const host = this.deps.seats().find((s) => s.seat === 0);
    if (host) host.species = species;
    this.deps.broadcastLobby();
  }

  /** A guest picked its Pokémon in the lobby. */
  onPick(peer: PeerId, species: number): void {
    const seat = this.deps.seatOfPeer(peer);
    if (seat === null) return;
    const entry = this.deps.seats().find((s) => s.seat === seat);
    if (entry) entry.species = species;
    this.deps.broadcastLobby();
  }

  /** A guest's button presses for the running round, routed with the seat they came from. */
  onInput(peer: PeerId, inputs: MgButtonInput[]): void {
    const seat = this.deps.seatOfPeer(peer);
    if (seat === null) return;
    this.inputsSub.next({ seat, inputs });
  }

  /**
   * Start a minigame round: no teams are needed, every seat is ready (the host
   * pressed "Start"). Builds the lanes from the lobby picks, sends `mgStart`
   * and emits it to the host's own play page.
   */
  start(): MinigameStartConfig {
    const mg = this.deps.minigame;
    if (!mg) throw new Error('Kein Minispiel gewählt.');
    if (this.deps.isStarted()) throw new Error('Die Session hat bereits begonnen.');
    this.deps.markStarted();
    return this.emitStart();
  }

  /** Rematch / next round: a fresh seed and lineup, same game and lobby picks. */
  emitStart(): MinigameStartConfig {
    const mg = this.deps.minigame!;
    const config = buildMgStart(mg.game, mg.difficulty, this.deps.seats());
    const msg: MgStartMessage = { v: PROTOCOL_VERSION, t: 'mgStart', config };
    for (const seat of this.deps.seats()) {
      if (seat.peer) this.deps.send(seat.peer, msg);
    }
    this.startSub.next(config);
    return config;
  }

  /** One simulated step: events plus the guest's full view (a frame per step). */
  frame(frame: MgFrameMessage): void {
    this.deps.broadcast(frame);
  }

  /** The round is over: the host's final ranking. */
  end(results: MinigameResult[]): void {
    this.deps.broadcast({ v: PROTOCOL_VERSION, t: 'mgEnd', results });
  }
}
