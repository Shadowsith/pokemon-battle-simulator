import { FixedStepClock } from './minigame-clock';
import { MinigameGame, MinigameStateBase } from './minigame-game';
import { MinigameSink } from './minigame-sink';
import { MinigameEvent, MinigameViewBase } from './minigame-types';
import { SeatController } from './seat-controller';

/**
 * The one loop of a minigame round: owns the game, its seats and the fixed
 * step clock. Each step it polls every seat with that seat's view, feeds the
 * inputs to the game, simulates the step and hands the events to the sink.
 * Angular-free and DOM-free; the page only calls `advance()` from its
 * animation frame.
 */
export class MinigameSession<S extends MinigameStateBase, V extends MinigameViewBase> {
  private readonly clock = new FixedStepClock();
  private readonly seatList: SeatController<V>[];

  constructor(
    readonly game: MinigameGame<S, V>,
    seats: SeatController<V>[],
    private readonly sink?: MinigameSink,
  ) {
    this.seatList = [...seats];
  }

  get finished(): boolean {
    return this.game.finished;
  }

  /** Swaps one seat's controller mid-round (a lost remote player taken over by an NPC). */
  replaceSeat(slot: number, seat: SeatController<V>): void {
    const i = this.seatList.findIndex((s) => s.slot === slot);
    if (i >= 0) this.seatList[i] = seat;
  }

  /** Advances by real elapsed time; returns the events of all steps that ran. */
  advance(elapsedMs: number): MinigameEvent[] {
    const steps = this.clock.advance(elapsedMs);
    const all: MinigameEvent[] = [];
    for (let i = 0; i < steps && !this.finished; i++) all.push(...this.stepOnce());
    return all;
  }

  /** Runs exactly one step. */
  stepOnce(): MinigameEvent[] {
    if (this.finished) return [];
    const step = this.game.stepIndex;
    for (const seat of this.seatList) {
      for (const input of seat.poll(this.game.view(seat.slot), step)) this.game.input(input);
    }
    const events = this.game.step();
    this.sink?.handle(events, step);
    return events;
  }

  /** Runs the round to its end (tests, headless NPC-only rounds). */
  runToEnd(): MinigameEvent[] {
    const all: MinigameEvent[] = [];
    while (!this.finished) all.push(...this.stepOnce());
    return all;
  }
}
