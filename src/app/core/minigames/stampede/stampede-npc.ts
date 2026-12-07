import { MinigameDifficulty } from '../minigame-types';
import { NpcAction, NpcBrain } from '../npc-brain';
import { STAMPEDE, STAMPEDE_NPC } from './stampede-config';
import { StampedeView } from './stampede-game';

/**
 * Zählparade NPC: it watches the shared parade and counts every target
 * species that passes the middle of the band. By difficulty it sometimes
 * fails to tap for one (missing it = miscounting by one). Uses only what
 * the view shows: the members, their species and their position.
 */
export class StampedeNpc extends NpcBrain<StampedeView> {
  /** Parade members the brain has already decided on. */
  private readonly counted = new Set<number>();

  constructor(slot: number, difficulty: MinigameDifficulty, seed: string) {
    super(slot, difficulty, seed);
  }

  think(view: StampedeView, _step: number): NpcAction[] {
    if (view.finished) return [];
    const acc = STAMPEDE_NPC[this.difficulty].acc;
    for (const m of view.members) {
      if (m.species !== view.targetSpecies || m.progress < 0.5 || this.counted.has(m.id)) continue;
      this.counted.add(m.id);
      if (this.rng.chance(acc)) {
        return [
          { button: STAMPEDE.button, kind: 'down' },
          { button: STAMPEDE.button, kind: 'up' },
        ];
      }
    }
    return [];
  }
}
