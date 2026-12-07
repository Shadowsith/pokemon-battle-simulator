import { MinigameDifficulty, STEP_HZ, msToSteps } from '../minigame-types';
import { NpcAction, NpcBrain } from '../npc-brain';
import { SNORE, SNORE_NPC } from './snore-config';
import { SnoreView } from './snore-game';

/**
 * Hypnose-Pendel NPC: awake it predicts the next centre crossing of the
 * pendulum from the view (the crossings are fixed: periodMs/4 + k*periodMs/2)
 * and taps there with a timing error rolled from its difficulty — a big error
 * lands outside the window and sleeps itself. Asleep it mashes at a personal
 * rate to wake up. Uses only what the view shows.
 */
export class SnoreNpc extends NpcBrain<SnoreView> {
  private tapAt = -1;
  private plannedCrossing = -1;
  private nextWakeTap = 0;

  constructor(slot: number, difficulty: MinigameDifficulty, seed: string) {
    super(slot, difficulty, seed);
    // React to "Los!" after a human-like delay.
    this.nextWakeTap = Math.round(this.rng.range(0.15, 0.4) * STEP_HZ);
  }

  think(view: SnoreView, step: number): NpcAction[] {
    if (view.finished) return [];
    const p = SNORE_NPC[this.difficulty];
    const me = view.seats.find((s) => s.slot === this.slot);
    const tap: NpcAction[] = [
      { button: SNORE.button, kind: 'down' },
      { button: SNORE.button, kind: 'up' },
    ];

    if (me?.asleep) {
      if (step < this.nextWakeTap) return [];
      const rate = this.rng.range(p.wakeRate[0], p.wakeRate[1]);
      const gap = (STEP_HZ / rate) * this.rng.range(1 - p.jitter, 1 + p.jitter);
      this.nextWakeTap = step + Math.max(3, Math.round(gap));
      return tap;
    }

    // Awake: plan one tap for the next centre crossing of the pendulum.
    const elapsedMs = view.durationMs - view.timeLeftMs;
    const half = view.pendulum.periodMs / 2;
    const k = Math.max(0, Math.ceil((elapsedMs - view.pendulum.periodMs / 4) / half - 1e-9));
    const crossMs = view.pendulum.periodMs / 4 + k * half;
    if (crossMs > elapsedMs && this.plannedCrossing !== k) {
      this.plannedCrossing = k;
      this.tapAt = this.rng.chance(p.miss) ? -1 : msToSteps(crossMs + this.rng.range(p.reactMs[0], p.reactMs[1]));
    }
    if (this.tapAt >= 0 && step >= this.tapAt) {
      this.tapAt = -1;
      return tap;
    }
    return [];
  }
}
