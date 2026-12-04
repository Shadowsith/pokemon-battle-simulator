import { DYNAMO } from './dynamo/dynamo-config';
import { DynamoGame } from './dynamo/dynamo-game';
import { DynamoNpc } from './dynamo/dynamo-npc';
import { HARDEN } from './harden/harden-config';
import { HardenGame } from './harden/harden-game';
import { HardenNpc } from './harden/harden-npc';
import { MinigameGame, MinigameStateBase } from './minigame-game';
import { MinigameRng } from './minigame-rng';
import { MinigameDifficulty, MinigameSeat, MinigameSetup, MinigameViewBase, SEAT_COUNT } from './minigame-types';
import { NpcBrain } from './npc-brain';

/** How a game's button is used: tapped repeatedly or held down. */
export type MinigameButtonMode = 'tap' | 'hold';

/** One minigame as the menu and the play page see it. */
export interface MinigameDef {
  /** Stable id, stored in highscores and routes. Never renamed. */
  readonly id: string;
  /** i18n base key: `<key>.name`, `<key>.rules`, `<key>.button`, `<key>.score`. */
  readonly i18nKey: string;
  readonly durationMs: number;
  readonly speciesPool: readonly number[];
  readonly button: string;
  readonly buttonMode: MinigameButtonMode;
  create(setup: MinigameSetup): MinigameGame<MinigameStateBase, MinigameViewBase>;
  createNpc(slot: number, difficulty: MinigameDifficulty, seed: string): NpcBrain<MinigameViewBase>;
}

export const MINIGAMES: readonly MinigameDef[] = [
  {
    id: 'harden',
    i18nKey: 'minigames.harden',
    durationMs: HARDEN.durationMs,
    speciesPool: HARDEN.speciesPool,
    button: HARDEN.button,
    buttonMode: 'hold',
    create: (setup) => new HardenGame(setup),
    createNpc: (slot, difficulty, seed) => new HardenNpc(slot, difficulty, seed),
  },
  {
    id: 'dynamo',
    i18nKey: 'minigames.dynamo',
    durationMs: DYNAMO.durationMs,
    speciesPool: DYNAMO.speciesPool,
    button: DYNAMO.button,
    buttonMode: 'tap',
    create: (setup) => new DynamoGame(setup),
    createNpc: (slot, difficulty, seed) => new DynamoNpc(slot, difficulty, seed),
  },
];

export function minigameById(id: string | null | undefined): MinigameDef | undefined {
  return MINIGAMES.find((g) => g.id === id);
}

/**
 * The four seats of a single-player round: the player in slot 0 with the
 * picked species, three NPCs with other species from the pool (rolled from the seed).
 */
export function soloSetup(def: MinigameDef, playerSpecies: number, seed: string): MinigameSetup {
  const rng = new MinigameRng(`${seed}:lineup`);
  const others = rng.shuffle(def.speciesPool.filter((s) => s !== playerSpecies));
  const seats: MinigameSeat[] = [{ slot: 0, species: playerSpecies, kind: 'local' }];
  for (let slot = 1; slot < SEAT_COUNT; slot++) {
    seats.push({ slot, species: others[(slot - 1) % others.length], kind: 'npc' });
  }
  return { seed, seats };
}
