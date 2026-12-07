import { MinigameDifficulty, msToSteps } from '../minigame-types';
import { NpcAction, NpcBrain } from '../npc-brain';
import { CUT, CUT_NPC } from './cut-config';
import { CutView } from './cut-game';

/**
 * Kerbenschnitt NPC: when a log appears in its lane it decides once whether
 * it taps (by difficulty it sometimes misses the log) and plans the tap at the
 * mark crossing plus a timing error rolled from its difficulty — a big error
 * lands outside the good window and scores nothing. Uses only what the view
 * shows: the log, its time to the mark and its look.
 */
export class CutNpc extends NpcBrain<CutView> {
  private readonly plans = new Map<number, number | null>();

  constructor(slot: number, difficulty: MinigameDifficulty, seed: string) {
    super(slot, difficulty, seed);
  }

  think(view: CutView, step: number): NpcAction[] {
    if (view.finished) return [];
    const p = CUT_NPC[this.difficulty];
    for (const log of view.logs) {
      if (log.lane !== this.slot || this.plans.has(log.id)) continue;
      const target = step + msToSteps(log.timeToMarkMs);
      const err = this.rng.range(p.errMs[0], p.errMs[1]);
      this.plans.set(log.id, this.rng.chance(p.miss) ? null : Math.max(step + 1, target + msToSteps(err)));
    }
    for (const [id, tapAt] of this.plans) {
      if (tapAt !== null && step >= tapAt) {
        this.plans.delete(id);
        return [
          { button: CUT.button, kind: 'down' },
          { button: CUT.button, kind: 'up' },
        ];
      }
      if (tapAt === null || step > tapAt + 60) this.plans.delete(id);
    }
    return [];
  }
}
