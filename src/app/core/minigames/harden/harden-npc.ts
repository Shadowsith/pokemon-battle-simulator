import { MinigameDifficulty, msToSteps } from '../minigame-types';
import { NpcAction, NpcBrain } from '../npc-brain';
import { HARDEN, HARDEN_NPC } from './harden-config';
import { HardenView } from './harden-game';

/** What the NPC decided for one rock it saw. */
interface RockPlan {
  /** Step to press (null = it ignores this rock: missed or saw through the decoy). */
  press: number | null;
  /** Step to let go. */
  release: number;
}

/**
 * Steinschlag NPC: when a shadow appears in its lane it decides once whether
 * it reacts (by difficulty it sometimes misses a rock, or falls for a decoy),
 * then braces some time before impact and lets go shortly after. Uses only
 * what the view shows: the shadow, its time to impact and its look.
 */
export class HardenNpc extends NpcBrain<HardenView> {
  private readonly plans = new Map<number, RockPlan>();
  private holding = false;

  constructor(slot: number, difficulty: MinigameDifficulty, seed: string) {
    super(slot, difficulty, seed);
  }

  think(view: HardenView, step: number): NpcAction[] {
    if (view.finished) return [];
    const p = HARDEN_NPC[this.difficulty];
    for (const rock of view.rocks) {
      if (rock.lane !== this.slot || this.plans.has(rock.id)) continue;
      const impact = step + msToSteps(rock.impactInMs);
      const ignores = rock.decoy ? !this.rng.chance(p.fooled) : this.rng.chance(p.miss);
      const lead = msToSteps(this.rng.range(p.leadMs[0], p.leadMs[1]));
      const press = ignores ? null : Math.max(step + 1, impact - lead);
      const release = impact + msToSteps(this.rng.range(p.holdAfterMs[0], p.holdAfterMs[1]));
      this.plans.set(rock.id, { press, release });
    }

    const wantHold = [...this.plans.values()].some((pl) => pl.press !== null && step >= pl.press && step < pl.release);
    for (const [id, pl] of this.plans) if (step >= pl.release + 60) this.plans.delete(id);

    const me = view.seats.find((s) => s.slot === this.slot);
    const canHold = !!me && !me.exhausted && !me.stunned;
    if (wantHold && canHold && !(this.holding && me && !me.hard)) {
      if (this.holding) return [];
      this.holding = true;
      return [{ button: HARDEN.button, kind: 'down' }];
    }
    if (this.holding && (!wantHold || (me && !me.hard))) {
      this.holding = false;
      return [{ button: HARDEN.button, kind: 'up' }];
    }
    return [];
  }
}
