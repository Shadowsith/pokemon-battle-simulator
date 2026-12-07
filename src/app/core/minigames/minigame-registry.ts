import { CUT } from './cut/cut-config';
import { CutGame } from './cut/cut-game';
import { CutNpc } from './cut/cut-npc';
import { DYNAMO } from './dynamo/dynamo-config';
import { DynamoGame } from './dynamo/dynamo-game';
import { DynamoNpc } from './dynamo/dynamo-npc';
import { GRAB } from './grab/grab-config';
import { GrabGame } from './grab/grab-game';
import { GrabNpc } from './grab/grab-npc';
import { HARDEN } from './harden/harden-config';
import { HardenGame } from './harden/harden-game';
import { HardenNpc } from './harden/harden-npc';
import { SNORE } from './snore/snore-config';
import { SnoreGame } from './snore/snore-game';
import { SnoreNpc } from './snore/snore-npc';
import { STAMPEDE } from './stampede/stampede-config';
import { StampedeGame } from './stampede/stampede-game';
import { StampedeNpc } from './stampede/stampede-npc';
import { MinigameGame, MinigameStateBase } from './minigame-game';
import { MinigameRng } from './minigame-rng';
import {
  MinigameDifficulty,
  MinigameSeat,
  MinigameSetup,
  MinigameStartConfig,
  MinigameViewBase,
  SEAT_COUNT,
} from './minigame-types';
import { NpcBrain } from './npc-brain';
import { REPEAT } from './repeat/repeat-config';
import { RepeatGame } from './repeat/repeat-game';
import { RepeatNpc } from './repeat/repeat-npc';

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
  /**
   * All playable button ids. Games with more than one button (e.g. a direction
   * pad) set this; the play page then renders one button per entry instead of
   * the single big button.
   */
  readonly buttons?: readonly string[];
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
  {
    id: 'snore',
    i18nKey: 'minigames.snore',
    durationMs: SNORE.durationMs,
    speciesPool: SNORE.speciesPool,
    button: SNORE.button,
    buttonMode: 'tap',
    create: (setup) => new SnoreGame(setup),
    createNpc: (slot, difficulty, seed) => new SnoreNpc(slot, difficulty, seed),
  },
  {
    id: 'cut',
    i18nKey: 'minigames.cut',
    durationMs: CUT.durationMs,
    speciesPool: CUT.speciesPool,
    button: CUT.button,
    buttonMode: 'tap',
    create: (setup) => new CutGame(setup),
    createNpc: (slot, difficulty, seed) => new CutNpc(slot, difficulty, seed),
  },
  {
    id: 'repeat',
    i18nKey: 'minigames.repeat',
    durationMs: REPEAT.durationMs,
    speciesPool: REPEAT.speciesPool,
    button: REPEAT.button,
    buttons: REPEAT.buttons,
    buttonMode: 'tap',
    create: (setup) => new RepeatGame(setup),
    createNpc: (slot, difficulty, seed) => new RepeatNpc(slot, difficulty, seed),
  },
  {
    id: 'grab',
    i18nKey: 'minigames.grab',
    durationMs: GRAB.durationMs,
    speciesPool: GRAB.speciesPool,
    button: GRAB.button,
    buttonMode: 'tap',
    create: (setup) => new GrabGame(setup),
    createNpc: (slot, difficulty, seed) => new GrabNpc(slot, difficulty, seed),
  },
  {
    id: 'stampede',
    i18nKey: 'minigames.stampede',
    durationMs: STAMPEDE.durationMs,
    speciesPool: STAMPEDE.speciesPool,
    button: STAMPEDE.button,
    buttonMode: 'tap',
    create: (setup) => new StampedeGame(setup),
    createNpc: (slot, difficulty, seed) => new StampedeNpc(slot, difficulty, seed),
  },
];

export function minigameById(id: string | null | undefined): MinigameDef | undefined {
  return MINIGAMES.find((g) => g.id === id);
}

/**
 * The seats of a multiplayer round (docs/minigames-concept.md, section 7):
 * every seat of the host's `mgStart` config joins as-is — local, remote or
 * NPC lanes are all the same to the rules.
 */
export function multiplayerSetup(start: MinigameStartConfig): MinigameSetup {
  return { seed: start.seed, seats: start.seats.map((s) => ({ slot: s.slot, species: s.species, kind: s.kind })) };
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
