import { MinigameDifficulty, STEP_MS } from '../minigame-types';
import { NpcAction, NpcBrain } from '../npc-brain';
import { REPEAT, REPEAT_NPC } from './repeat-config';
import { RepeatView } from './repeat-game';

/** One planned tap of an NPC during the input phase. */
interface PlannedTap {
  at: number;
  button: string;
}

/**
 * Nachmacher NPC: when the input phase starts it plans one tap per sequence
 * symbol (lead + gap rolled from its difficulty, per-symbol chance to tap a
 * wrong direction or to skip). The sequence itself is public in the view, so
 * the brain only needs timing and accuracy. While stunned it taps nothing.
 */
export class RepeatNpc extends NpcBrain<RepeatView> {
  private lastPhase: 'show' | 'input' | null = null;
  private plan: PlannedTap[] = [];

  constructor(slot: number, difficulty: MinigameDifficulty, seed: string) {
    super(slot, difficulty, seed);
  }

  think(view: RepeatView, step: number): NpcAction[] {
    if (view.finished) return [];
    if (view.phase !== this.lastPhase) {
      this.lastPhase = view.phase;
      this.plan = [];
      if (view.phase === 'input') {
        const p = REPEAT_NPC[this.difficulty];
        const lead = Math.round(this.rng.range(p.leadMs[0], p.leadMs[1]) / STEP_MS);
        let at = step + lead;
        for (const sym of view.seq) {
          if (!this.rng.chance(p.skipChance)) {
            const wrong = this.rng.chance(p.errChance);
            const s = wrong ? (sym + 1 + this.rng.int(REPEAT.buttons.length - 1)) % REPEAT.buttons.length : sym;
            this.plan.push({ at, button: REPEAT.buttons[s] });
          }
          at += Math.round(this.rng.range(p.gapMs[0], p.gapMs[1]) / STEP_MS);
        }
      }
    }

    const me = view.seats.find((s) => s.slot === this.slot);
    if (me?.stunned) return [];

    const due = this.plan.filter((t) => step >= t.at);
    this.plan = this.plan.filter((t) => step < t.at);
    return due.map((t) => [
      { button: t.button, kind: 'down' as const },
      { button: t.button, kind: 'up' as const },
    ]).flat();
  }
}
