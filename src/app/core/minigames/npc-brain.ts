import { MinigameRng } from './minigame-rng';
import { MinigameDifficulty, MinigameViewBase } from './minigame-types';

/** A button action an NPC wants to make this step. */
export interface NpcAction {
  button: string;
  kind: 'down' | 'up';
}

/**
 * Base class of an NPC player. It sees exactly the view the human sees for
 * its own lane and decides on button presses; it never reads the game's
 * hidden state. Each brain has its own seeded RNG, so a round with the same
 * seed plays out the same way.
 */
export abstract class NpcBrain<V extends MinigameViewBase> {
  protected readonly rng: MinigameRng;

  constructor(
    readonly slot: number,
    readonly difficulty: MinigameDifficulty,
    seed: string,
  ) {
    this.rng = new MinigameRng(`${seed}:npc:${slot}`);
  }

  /** Decides this step's actions from the view. */
  abstract think(view: V, step: number): NpcAction[];
}
