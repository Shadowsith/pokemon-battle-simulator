import { Rng } from '../rng';

/**
 * An {@link Rng} whose values are scripted by the test, handed out in order.
 * Battle rules never call `Math.random`; they draw every decision (accuracy,
 * damage rolls, crits, speed ties, status chances …) from the state's rng, so
 * a scenario that scripts all of its rolls runs fully deterministically - and
 * a missing or extra draw, which would desync a multiplayer replay, fails the
 * test loudly instead of going unnoticed.
 */
export class ScriptedRng {
  private readonly queued: number[];
  private readonly drawn: number[] = [];

  constructor(values: readonly number[] = []) {
    for (const v of values) {
      if (v < 0 || v >= 1 || !Number.isFinite(v)) {
        throw new Error(`ScriptedRng: value ${v} is outside the rng contract [0, 1)`);
      }
    }
    this.queued = [...values];
  }

  /** How many scripted values the engine has drawn so far (call 1 = the first). */
  get calls(): number {
    return this.drawn.length;
  }

  /** How many scripted values are still queued. */
  get remaining(): number {
    return this.queued.length;
  }

  /** The last value handed out (for a failure message); null when none was. */
  get lastDrawn(): number | null {
    return this.drawn.length ? this.drawn[this.drawn.length - 1] : null;
  }

  /**
   * The rng function to install on the {@link BattleState} (`state.rng = rng.rng`).
   * Draws the next scripted value in order; throws as soon as the engine asks
   * for one more value than the test scripted.
   */
  readonly rng: Rng = () => {
    const next = this.queued.shift();
    if (next === undefined) {
      throw new Error(
        `ScriptedRng: unscripted rng call #${this.drawn.length + 1} (all ${this.drawn.length} scripted values were consumed)`,
      );
    }
    this.drawn.push(next);
    return next;
  };

  /**
   * Fails when scripted values were never drawn: the test scripted more rolls
   * than the battle consumed. Call it after the battle ran (or directly on a
   * unit under test) to pin the exact rng usage.
   */
  assertExhausted(): void {
    if (!this.queued.length) return;
    throw new Error(
      `ScriptedRng: ${this.queued.length} scripted value(s) were never drawn (first: ${this.queued[0]})`,
    );
  }
}
