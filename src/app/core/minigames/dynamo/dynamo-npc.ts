import { MinigameDifficulty, STEP_HZ } from '../minigame-types';
import { NpcAction, NpcBrain } from '../npc-brain';
import { DYNAMO, DYNAMO_NPC } from './dynamo-config';
import { DynamoView } from './dynamo-game';

/**
 * Dynamo NPC: taps at a personal rate rolled from its difficulty, with some
 * jitter between taps, a little fatigue towards the end of the round and an
 * occasional short pause.
 */
export class DynamoNpc extends NpcBrain<DynamoView> {
  private readonly baseRate: number;
  private nextTap = 0;
  private pendingUp = false;

  constructor(slot: number, difficulty: MinigameDifficulty, seed: string) {
    super(slot, difficulty, seed);
    const p = DYNAMO_NPC[difficulty];
    this.baseRate = this.rng.range(p.rate[0], p.rate[1]);
    // React to "Los!" after a human-like delay.
    this.nextTap = Math.round(this.rng.range(0.15, 0.4) * STEP_HZ);
  }

  think(view: DynamoView, step: number): NpcAction[] {
    if (view.finished) return [];
    const out: NpcAction[] = [];
    if (this.pendingUp) {
      out.push({ button: DYNAMO.button, kind: 'up' });
      this.pendingUp = false;
    }
    if (step < this.nextTap) return out;

    const p = DYNAMO_NPC[this.difficulty];
    out.push({ button: DYNAMO.button, kind: 'down' });
    this.pendingUp = true;

    const progress = 1 - view.timeLeftMs / view.durationMs;
    const rate = this.baseRate * (1 - p.fatigue * progress);
    const gap = (STEP_HZ / rate) * this.rng.range(1 - p.jitter, 1 + p.jitter);
    const pause = this.rng.chance(p.breakChance) ? this.rng.range(0.3, 0.8) * STEP_HZ : 0;
    this.nextTap = step + Math.max(2, Math.round(gap + pause));
    return out;
  }
}
