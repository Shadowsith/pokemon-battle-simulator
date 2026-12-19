import { BattleEvent, BattleView, ViewPatch } from '../battle/engine/events';

/**
 * The replay playback's seek structure (concept `docs/replay-concept.md`,
 * section 5.3): all patches of a recording are folded once, and a keyframe
 * (the full `BattleView` at that point) is kept at the first event of every
 * round. A jump to a round resets an `EventPlayer` to that keyframe and
 * continues playing from there; jumping backwards works the same way.
 *
 * Keyframes are computed, never stored in the file. Angular-free, like the
 * rest of `core/replay`.
 */

/** One seek point: the state before the first event of `turn`'s round. */
export interface ReplayKeyframe {
  /** The round the keyframe starts (1-based; 0 = the very beginning). */
  readonly turn: number;
  /** The seq already played at the keyframe (0 = nothing). */
  readonly seq: number;
  /** The event index the round's first event sits at. */
  readonly index: number;
  /** The full view at the keyframe: every patch before it, folded. */
  readonly view: BattleView;
}

export class ReplayIndex {
  private constructor(readonly keyframes: readonly ReplayKeyframe[]) {}

  /** The highest round the events carried (0 when none did). */
  get rounds(): number {
    return this.keyframes[this.keyframes.length - 1]?.turn ?? 0;
  }

  /**
   * The keyframe a jump to `turn` starts from: the newest one that is not
   * past it (a jump to 0 starts over, one past the last round clamps to it).
   */
  keyframeForTurn(turn: number): ReplayKeyframe | null {
    let best: ReplayKeyframe | null = null;
    for (const keyframe of this.keyframes) {
      if (keyframe.turn > turn) break;
      best = keyframe;
    }
    return best;
  }

  /** Folds every patch and keeps a keyframe at the start of each round. */
  static build(events: BattleEvent[]): ReplayIndex {
    const keyframes: ReplayKeyframe[] = [];
    // The very beginning: nothing has played, the first event's patch is the
    // full view anyway, so the state before it is simply the page's own.
    keyframes.push({ turn: 0, seq: 0, index: 0, view: {} as BattleView });
    const view: Record<string, unknown> = {};
    let turn = 0;
    events.forEach((event, index) => {
      const next = event.patch?.turn ?? event.swap?.turn;
      if (typeof next === 'number' && next !== turn) {
        // The state before the round's first event: the fold so far. At the
        // very first event the beginning keyframe above already covers it.
        if (index > 0) {
          keyframes.push({ turn: next, seq: events[index - 1].seq, index, view: { ...view } });
        }
        turn = next;
      }
      if (event.patch) Object.assign(view, event.patch);
      if (event.swap) Object.assign(view, event.swap);
    });
    return new ReplayIndex(keyframes);
  }
}
