import { MinigameGame, MinigameStateBase } from '../minigame-game';
import {
  MinigameEvent,
  MinigameInput,
  MinigameSetup,
  MinigameViewBase,
  STEP_MS,
  msToSteps,
} from '../minigame-types';
import { SNORE } from './snore-config';

export interface SnoreSeatState {
  asleep: boolean;
  /** Fallback wake-up step (the mashing usually wakes earlier). */
  sleepUntil: number;
  /** Mashes still needed to wake up. */
  wakeTapsLeft: number;
  /** Step of the last counted tap. */
  lastTap: number;
  snores: number;
  selfSleeps: number;
}

export interface SnoreState extends MinigameStateBase {
  seats: SnoreSeatState[];
  /** Events produced by inputs, delivered with the next step (JSON-safe). */
  pending: MinigameEvent[];
}

export interface SnorePendulumView {
  /** Current angle in degrees; 0 is the centre, +/- maxAngleDeg the edges. */
  angleDeg: number;
  maxAngleDeg: number;
  /** Tap window around the centre. */
  windowDeg: number;
  periodMs: number;
}

export interface SnoreSeatView {
  slot: number;
  species: number;
  asleep: boolean;
  wakeTapsLeft: number;
  wakeTapsTotal: number;
  score: number;
}

export interface SnoreView extends MinigameViewBase {
  pendulum: SnorePendulumView;
  seats: SnoreSeatView[];
}

/**
 * "Hypnose-Pendel": one pendulum swings over the four lanes. Tapping inside
 * the centre window emits a snore that puts every other awake Pokémon to
 * sleep (+1); tapping outside the window puts the tapper itself to sleep.
 * A sleeping Pokémon must mash the button (or wait out the sleep) to wake up
 * and can neither snore nor be slept again. Most snores wins.
 */
export class SnoreGame extends MinigameGame<SnoreState, SnoreView> {
  private readonly minTapSteps = Math.max(1, Math.ceil(SNORE.minTapIntervalMs / STEP_MS));

  constructor(setup: MinigameSetup, durationMs: number = SNORE.durationMs) {
    super(setup, durationMs);
  }

  /** Pendulum angle in degrees at a step; 0 = centre, starts at +maxAngleDeg. */
  pendulumAngleDeg(atStep: number = this.state.step): number {
    const t = atStep * STEP_MS;
    return SNORE.maxAngleDeg * Math.cos((2 * Math.PI * t) / SNORE.periodMs);
  }

  /** True when a tap at this step lands inside the centre window. */
  inCentreWindow(atStep: number = this.state.step): boolean {
    return Math.abs(this.pendulumAngleDeg(atStep)) <= SNORE.windowDeg;
  }

  protected initialState(): SnoreState {
    return {
      step: 0,
      scores: [0, 0, 0, 0],
      seats: [0, 1, 2, 3].map(() => ({
        asleep: false,
        sleepUntil: 0,
        wakeTapsLeft: 0,
        lastTap: -1000,
        snores: 0,
        selfSleeps: 0,
      })),
      pending: [],
    };
  }

  protected applyInput(input: MinigameInput): void {
    if (input.button !== SNORE.button || input.kind !== 'down') return;
    const now = this.state.step;
    const seat = this.state.seats[input.slot];
    if (now - seat.lastTap < this.minTapSteps) return;
    seat.lastTap = now;

    if (seat.asleep) {
      // Mashing to wake up; a wake is a normal event of the next step.
      seat.wakeTapsLeft--;
      if (seat.wakeTapsLeft <= 0) {
        seat.asleep = false;
        seat.sleepUntil = 0;
        this.state.pending.push({ kind: 'wake', slot: input.slot });
      }
      return;
    }

    if (this.inCentreWindow(now)) {
      this.addScore(input.slot, SNORE.scoreSnore);
      seat.snores++;
      this.state.pending.push({ kind: 'snore', slot: input.slot, value: SNORE.scoreSnore });
      for (const other of this.seats) {
        if (other.slot === input.slot) continue;
        const s = this.state.seats[other.slot];
        if (s.asleep) continue;
        s.asleep = true;
        s.sleepUntil = now + msToSteps(SNORE.sleepMaxMs);
        s.wakeTapsLeft = SNORE.wakeTaps;
        this.state.pending.push({ kind: 'sleep', slot: other.slot });
      }
    } else {
      seat.asleep = true;
      seat.sleepUntil = now + msToSteps(SNORE.sleepMaxMs);
      seat.wakeTapsLeft = SNORE.wakeTaps;
      seat.selfSleeps++;
      this.state.pending.push({ kind: 'selfSleep', slot: input.slot });
    }
  }

  protected tick(events: MinigameEvent[]): void {
    events.push(...this.state.pending);
    this.state.pending = [];
    const now = this.state.step;
    for (const { slot } of this.seats) {
      const seat = this.state.seats[slot];
      if (seat.asleep && now >= seat.sleepUntil) {
        seat.asleep = false;
        seat.wakeTapsLeft = 0;
        events.push({ kind: 'wake', slot });
      }
    }
  }

  protected makeView(base: MinigameViewBase): SnoreView {
    return {
      ...base,
      pendulum: {
        angleDeg: this.pendulumAngleDeg(),
        maxAngleDeg: SNORE.maxAngleDeg,
        windowDeg: SNORE.windowDeg,
        periodMs: SNORE.periodMs,
      },
      seats: this.seats.map(({ slot, species }) => {
        const s = this.state.seats[slot];
        return {
          slot,
          species,
          asleep: s.asleep,
          wakeTapsLeft: s.wakeTapsLeft,
          wakeTapsTotal: SNORE.wakeTaps,
          score: this.state.scores[slot],
        };
      }),
    };
  }

  /** Snore / self-sleep counters of a seat (tests, stats). */
  stats(slot: number): { snores: number; selfSleeps: number } {
    const s = this.state.seats[slot];
    return { snores: s.snores, selfSleeps: s.selfSleeps };
  }
}
