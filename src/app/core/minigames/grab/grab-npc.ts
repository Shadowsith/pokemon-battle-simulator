import { MinigameDifficulty, msToSteps } from '../minigame-types';
import { NpcAction, NpcBrain } from '../npc-brain';
import { GRAB, GRAB_NPC } from './grab-config';
import { GrabView } from './grab-game';

/**
 * Zugriff NPC: when a cover lifts in its lane it decides once whether to tap
 * (berries: after a reaction delay, sometimes missed; decoys: only when fooled
 * by its difficulty). Uses only what the view shows: the open cover, its look
 * and its time until it closes.
 */
export class GrabNpc extends NpcBrain<GrabView> {
  private readonly plans = new Map<number, number | null>();

  constructor(slot: number, difficulty: MinigameDifficulty, seed: string) {
    super(slot, difficulty, seed);
  }

  think(view: GrabView, step: number): NpcAction[] {
    if (view.finished) return [];
    const me = view.seats.find((s) => s.slot === this.slot);
    if (me?.stunned) return [];
    const p = GRAB_NPC[this.difficulty];
    for (const r of view.reveals) {
      if (r.lane !== this.slot || this.plans.has(r.id)) continue;
      const close = step + msToSteps(r.msUntilClose);
      const ignores = r.decoy ? !this.rng.chance(p.fooled) : this.rng.chance(p.miss);
      const react = msToSteps(this.rng.range(p.reactMs[0], p.reactMs[1]));
      this.plans.set(r.id, ignores ? null : Math.max(step + 1, Math.min(step + react, close - 1)));
    }
    for (const [id, tapAt] of this.plans) {
      // -1 = already fired (kept while the reveal is open so it is not planned again)
      if (tapAt !== null && tapAt >= 0 && step >= tapAt) {
        this.plans.set(id, -1);
        return [
          { button: GRAB.button, kind: 'down' },
          { button: GRAB.button, kind: 'up' },
        ];
      }
    }
    // Forget decisions only once the reveal has closed.
    const openIds = new Set(view.reveals.filter((r) => r.lane === this.slot).map((r) => r.id));
    for (const id of [...this.plans.keys()]) if (!openIds.has(id)) this.plans.delete(id);
    return [];
  }
}
