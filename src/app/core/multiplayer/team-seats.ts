import { Side, SlotPos, otherSide } from '../battle/battle-format';
import { BattleState } from '../battle/engine/battle-state';
import { SideController } from '../battle/engine/controller';
import { EngineConfig, SeatAssignment, WireAnswer, WireRequest } from '../battle/engine/events';
import { NpcController } from '../battle/engine/npc-controller';
import { RemoteController } from '../battle/engine/remote-controller';
import { SplitController } from '../battle/engine/split-controller';
import { BattlePokemon } from '../models/pokemon.model';
import { Move } from '../models/move.model';
import { DamageCalcService } from '../services/damage-calc.service';
import { seatsOnSide, teamName } from './start-config';

/**
 * Puts a 2 vs 2 battle's parties into `state` as seen from `viewSide`: that
 * side's two players at the bottom, the other team at the top, each party the
 * position-ordered concatenation of its players' teams with owners by
 * position. Every device builds the same party order, so the engine's party
 * indices mean the same everywhere (mirrored for the opponent side). Both
 * sides count PP (four humans).
 */
export function setTeamParties(
  state: BattleState,
  config: EngineConfig,
  viewSide: Side,
  mons: (seat: number) => BattlePokemon[],
  sets: (seat: number) => Move[][],
): void {
  const own = seatsOnSide(config, viewSide);
  const foes = seatsOnSide(config, otherSide(viewSide));
  const owners = (seats: SeatAssignment[]): SlotPos[] =>
    seats.flatMap((s) => mons(s.seat).map(() => (s.pos ?? 0) as SlotPos));
  state.playerTeam.set(own.flatMap((s) => mons(s.seat)));
  state.playerMovesets.set(own.flatMap((s) => sets(s.seat)));
  state.opponentTeam.set(foes.flatMap((s) => mons(s.seat)));
  state.opponentMovesets.set(foes.flatMap((s) => sets(s.seat)));
  state.owners = { player: owners(own), opponent: owners(foes) };
  state.activePlayer.set(state.initialActive(state.playerTeam().length, state.owners.player));
  state.activeOpponent.set(state.initialActive(state.opponentTeam().length, state.owners.opponent));
  state.ppSides = { player: true, opponent: true };
  if (foes[0]) state.npcAvatarId.set(foes[0].avatarId);
  state.npcNameOverride.set(teamName(config, otherSide(viewSide)));
}

/** What {@link TeamSeats} needs from the device (or server room) that runs the engine. */
export interface TeamSeatsOptions {
  config: EngineConfig;
  state: BattleState;
  calc: DamageCalcService;
  /** The seat played on this device through its menu (the LAN host); absent on the server. */
  local?: { seat: number; controller: SideController };
  /** Ask one seat's device to decide something. */
  sendRequest: (seat: number, request: WireRequest) => void;
  /** The last event sent so far (a guest answers once it has played that far). */
  settledSeq: () => number;
  /** A seat gave up through its answer: its whole team loses. */
  onForfeit: (seat: number) => void;
  /** Optional turn timer in ms (0 = off). */
  turnMs?: number;
  /** Pacing pause of the stand-in AI (the server passes none). */
  pause?: (ms: number) => Promise<void>;
}

/**
 * The controllers of a 2 vs 2 battle (pvp-2v2): both sides are split by
 * position ({@link SplitController}), and every position belongs to one
 * player — the host's own menu or a {@link RemoteController} per guest seat.
 * Used by the LAN host's battle page and by the online server's headless
 * room battle, so both route answers, reconnects and drop-outs the same way.
 * A player who is gone for good is replaced by the AI on their position;
 * once neither player of a side is left, that side is out.
 */
export class TeamSeats {
  /** The engine's side controllers. */
  readonly controllers: Record<Side, SideController>;
  private readonly remotes = new Map<number, RemoteController>();
  private readonly splits: Record<Side, SplitController>;
  private readonly lost = new Set<number>();

  constructor(private readonly opts: TeamSeatsOptions) {
    const split = (side: Side): SplitController => {
      const byPos: SideController[] = [];
      for (const seat of this.seatsOn(side)) byPos[seat.pos ?? 0] = this.controllerFor(seat);
      return new SplitController(byPos);
    };
    this.splits = { player: split('player'), opponent: split('opponent') };
    this.controllers = { player: this.splits.player, opponent: this.splits.opponent };
  }

  /** The seat's assignment, or undefined when it does not play this battle. */
  seat(seat: number): SeatAssignment | undefined {
    return this.opts.config.seats.find((s) => s.seat === seat);
  }

  /** A guest's answer to its open request. */
  answer(seat: number, requestId: string, answer: WireAnswer): void {
    this.remotes.get(seat)?.receive(requestId, answer);
  }

  /** The seat's device reattached: ask its open question again. */
  resendPending(seat: number): void {
    this.remotes.get(seat)?.resendPending();
  }

  /** True while the engine waits for at least one guest. */
  get waiting(): boolean {
    return [...this.remotes.values()].some((r) => r.waiting);
  }

  /**
   * The seat is gone for good: the AI takes over its position. Returns the
   * side that has no player left (it is out then), or null.
   */
  seatLost(seat: number): Side | null {
    const assignment = this.seat(seat);
    if (!assignment || this.lost.has(seat)) return null;
    this.lost.add(seat);
    this.remotes.get(seat)?.abandon();
    const { state, calc, pause } = this.opts;
    this.splits[assignment.side].replace(
      (assignment.pos ?? 0) as SlotPos,
      new NpcController(state, calc, assignment.side, pause ?? (() => Promise.resolve()), false),
    );
    const left = this.seatsOn(assignment.side).filter((s) => !this.lost.has(s.seat));
    return left.length ? null : assignment.side;
  }

  /** Settle every open question (the battle ended or is torn down). */
  abandonAll(): void {
    for (const remote of this.remotes.values()) remote.abandon();
  }

  private seatsOn(side: Side): SeatAssignment[] {
    return this.opts.config.seats.filter((s) => s.side === side && !s.npc);
  }

  private controllerFor(seat: SeatAssignment): SideController {
    const { local } = this.opts;
    if (local && local.seat === seat.seat) return local.controller;
    const remote = new RemoteController(
      seat.side,
      (r) => this.opts.sendRequest(seat.seat, r),
      () => this.opts.settledSeq(),
      () => this.opts.onForfeit(seat.seat),
      this.opts.turnMs ?? 0,
    );
    this.remotes.set(seat.seat, remote);
    return remote;
  }
}
