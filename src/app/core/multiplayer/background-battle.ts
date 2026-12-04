import { Side } from '../battle/battle-format';
import { BattleEngine } from '../battle/engine/battle-engine';
import { BroadcastPresenter } from '../battle/engine/broadcast-presenter';
import { BattleState } from '../battle/engine/battle-state';
import { viewOf } from '../battle/engine/battle-view';
import { SideController } from '../battle/engine/controller';
import { WireAnswer, WireRequest } from '../battle/engine/events';
import { RemoteController } from '../battle/engine/remote-controller';
import { toBattlePokemon } from '../models/battle-pokemon';
import { MOVE_LIBRARY, Move } from '../models/move.model';
import { DamageCalcService } from '../services/damage-calc.service';
import { StatChangeService } from '../services/stat-change.service';
import { StatusService } from '../services/status.service';
import { HostBattle } from './host-battle';

export interface BackgroundBattleDeps {
  calc: DamageCalcService;
  status: StatusService;
  statChange: StatChangeService;
}

/** @pkmn/sim move ids resolved against MOVE_LIBRARY; unknown ids are dropped. */
function movesOf(ids: string[]): Move[] {
  const moves = ids
    .map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id))
    .filter((m): m is Move => !!m);
  if (!moves.length) {
    const tackle = MOVE_LIBRARY.find((m) => m.showdownId === 'tackle');
    if (tackle) moves.push(tackle);
  }
  return moves;
}

/**
 * A tournament PvP match between two guests, run headless on the host
 * (docs/tournament-concept.md, part C4): a {@link BattleEngine} with a
 * {@link BroadcastPresenter} (no screen) and a {@link RemoteController} per
 * side. Events and requests travel through the match's {@link HostBattle}, so
 * both guests play over the existing guest path; the guest on the `player`
 * side sees the battle unmirrored, the one on the `opponent` side mirrored.
 * Plain class; the root SessionService owns it while the battle runs.
 */
export class BackgroundBattle {
  // Assigned in the constructor before the async end closure first awaits;
  // the `!` only tells TS the closure runs after that assignment.
  private readonly state!: BattleState;
  private readonly engine!: BattleEngine;
  private readonly presenter!: BroadcastPresenter;
  private readonly remotes: Record<Side, RemoteController>;
  /** Resolves with the winner's seat once the engine decided. */
  readonly ended: Promise<number>;

  constructor(
    readonly battle: HostBattle,
    /** The seat on the engine's player side / opponent side (match slots a/b). */
    readonly playerSeat: number,
    readonly opponentSeat: number,
    deps: BackgroundBattleDeps,
    /** Send the battle's events to its guests. */
    emit: (fromSeq: number, events: Parameters<HostBattle['emitEvents']>[1]) => void,
    /** Ask one seat's device to decide something. */
    sendRequest: (seat: number, request: WireRequest) => void,
    /** Called once with the winner's seat. */
    onEnd: (winnerSeat: number) => void,
  ) {
    const config = battle.config;
    this.state = new BattleState(deps.calc);
    this.state.reseed(config.seed);
    this.state.format.set(config.format);
    this.state.ppSides = { player: true, opponent: true };
    const party = (seat: number) => config.teams[seat] ?? [];
    const mons = (seat: number) => party(seat).map((m) => toBattlePokemon(m, (d) => this.state.hp(d)));
    const sets = (seat: number) => party(seat).map((m) => movesOf(m.moves));
    this.state.playerTeam.set(mons(playerSeat));
    this.state.playerMovesets.set(sets(playerSeat));
    this.state.opponentTeam.set(mons(opponentSeat));
    this.state.opponentMovesets.set(sets(opponentSeat));
    this.state.activePlayer.set(this.state.initialActive(this.state.playerTeam().length));
    this.state.activeOpponent.set(this.state.initialActive(this.state.opponentTeam().length));
    const nameOf = (seat: number) => config.seats.find((s) => s.seat === seat)?.name ?? '';
    this.state.npcNameOverride.set(nameOf(opponentSeat));
    this.state.npcAvatarId.set(config.seats.find((s) => s.seat === opponentSeat)?.avatarId ?? '');

    this.presenter = new BroadcastPresenter(this.state, (e) => emit(e.seq, [e]));
    battle.snapshotProvider = () => viewOf(this.state);
    const turnMs = (config.turnSeconds ?? 0) * 1000;
    const mk = (side: Side, seat: number): RemoteController =>
      new RemoteController(
        side,
        (r) => sendRequest(seat, r),
        () => this.presenter.settledSeq(),
        () => this.forfeitSide(side),
        turnMs,
      );
    this.remotes = { player: mk('player', playerSeat), opponent: mk('opponent', opponentSeat) };
    const controllers: Record<Side, SideController> = { player: this.remotes.player, opponent: this.remotes.opponent };
    this.engine = new BattleEngine(this.state, this.presenter, controllers, deps.calc, deps.status, deps.statChange);
    this.ended = (async () => {
      this.state.phase.set('fight'); // the battle page does this before run(); there is no page here
      await this.engine.run();
      this.presenter.flush();
      return this.state.outcome() === 'win' ? playerSeat : opponentSeat;
    })();
    void this.ended.then((winner) => onEnd(winner));
  }

  private sideOf(seat: number): Side {
    return seat === this.playerSeat ? 'player' : 'opponent';
  }

  private forfeitSide(side: Side): void {
    if (this.state.phase() !== 'fight') return;
    this.engine.forfeit(side);
    this.presenter.flush();
    // Settle both open questions: the engine checks the phase right after and stops.
    this.remotes.player.abandon();
    this.remotes.opponent.abandon();
  }

  /** A guest's answer to one of this battle's requests. */
  answer(seat: number, requestId: string, answer: WireAnswer): void {
    this.remotes[this.sideOf(seat)].receive(requestId, answer);
  }

  /** The seat's device reattached: ask the open question again. */
  resendPending(seat: number): void {
    this.remotes[this.sideOf(seat)].resendPending();
  }

  /** The seat is gone for good: it forfeits, the other seat wins. */
  forfeitSeat(seat: number): void {
    this.forfeitSide(this.sideOf(seat));
  }

  dispose(): void {
    this.remotes.player.abandon();
    this.remotes.opponent.abandon();
  }
}
