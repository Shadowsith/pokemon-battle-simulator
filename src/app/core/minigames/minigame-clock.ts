import { STEP_MS } from './minigame-types';

/**
 * Turns real elapsed time (from requestAnimationFrame in the page, or a fake
 * time in tests) into a whole number of fixed simulation steps. Keeps the
 * remainder between calls; a long stall (tab in the background) is capped so
 * the game does not fast-forward through seconds at once.
 */
export class FixedStepClock {
  private carry = 0;

  constructor(
    private readonly stepMs = STEP_MS,
    private readonly maxStepsPerAdvance = 15,
  ) {}

  /** Adds `elapsedMs` and returns how many steps are due now. */
  advance(elapsedMs: number): number {
    if (!(elapsedMs > 0)) return 0;
    this.carry += elapsedMs;
    let steps = Math.floor(this.carry / this.stepMs);
    this.carry -= steps * this.stepMs;
    if (steps > this.maxStepsPerAdvance) {
      steps = this.maxStepsPerAdvance;
      this.carry = 0;
    }
    return steps;
  }

  reset(): void {
    this.carry = 0;
  }
}
