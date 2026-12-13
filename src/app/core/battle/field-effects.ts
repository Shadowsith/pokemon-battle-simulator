import { MOVE_DEX } from './move-dex';
import type { Move } from '../models/move.model';
import type { BattlePokemon } from '../models/pokemon.model';
import { isGrounded } from './side-conditions';

/**
 * Field-wide effects (Gen 8 rules): the three terrains, Trick Room and
 * Tailwind. Pure functions - no Angular, no DOM - mirroring side-conditions.ts
 * and weather.ts: the battle state keeps the signals, the engine applies the
 * changes and writes the log lines.
 *
 * Every value follows @pkmn/sim Gen 8 (the reference): the terrain damage
 * boost is the sim's `chainModify([5325, 4096])`, the halvings its
 * `chainModify(0.5)` (exact multiples of 1/4096, so the damage calc's 4096
 * chain stays exact), and Trick Room inverts the ordering speed with the sim's
 * own `10000 - speed`.
 */

/** The modelled terrains (the plan's scope: Electric, Grassy, Misty). */
export type TerrainKind = 'electricterrain' | 'grassyterrain' | 'mistyterrain';

/** How many turns a terrain lasts, counting the turn it was set (Gen 8: 5). */
export const TERRAIN_TURNS = 5;
/** How many turns Trick Room lasts, counting the turn it was set (Gen 8: 5). */
export const TRICK_ROOM_TURNS = 5;
/** How many turns Tailwind lasts, counting the turn it was used (Gen 8: 4). */
export const TAILWIND_TURNS = 4;

/**
 * The terrain's damage boost for a grounded attacker's own-type move:
 * @pkmn/sim's Electric / Grassy Terrain `chainModify([5325, 4096])` - the
 * same fraction as the gems, not the rounded 1.3.
 */
export const TERRAIN_BOOST = 5325 / 4096;
/** A terrain's damage halving (@pkmn/sim's `chainModify(0.5)`). */
export const TERRAIN_WEAKEN = 0.5;
/** Tailwind doubles the Speed of the whole side that used it. */
export const TAILWIND_SPEED = 2;
/**
 * Trick Room inverts the ordering speed exactly like @pkmn/sim's
 * `getActionSpeed`: `10000 - speed`. Speed ties stay ties (both values
 * invert), and priorities stay untouched - only the Speed comparison
 * within a bracket flips.
 */
export const TRICK_ROOM_INVERSE = 10000;

const TERRAIN_MOVES: Record<string, TerrainKind> = {
  electricterrain: 'electricterrain',
  grassyterrain: 'grassyterrain',
  mistyterrain: 'mistyterrain',
};

/** The terrain `move` sets, or null. */
export function moveSetsTerrain(move: Pick<Move, 'showdownId'>): TerrainKind | null {
  return TERRAIN_MOVES[move.showdownId] ?? null;
}

/** True when `move` is Tailwind. */
export function isTailwindMove(move: Pick<Move, 'showdownId'>): boolean {
  return move.showdownId === 'tailwind';
}

/** True when `move` is Trick Room. */
export function isTrickRoomMove(move: Pick<Move, 'showdownId'>): boolean {
  return move.showdownId === 'trickroom';
}

/** Moves Grassy Terrain halves against a grounded defender (@pkmn/sim's list). */
const GRASSY_WEAKENED = new Set(['earthquake', 'bulldoze', 'magnitude']);

/**
 * The terrain's base-power multiplier for one hit (@pkmn/sim's `onBasePower`,
 * priority 6):
 *  - Electric Terrain: a **grounded, not semi-invulnerable attacker's**
 *    Electric moves ×5325/4096;
 *  - Grassy Terrain: a grounded attacker's Grass moves ×5325/4096 (the sim's
 *    boost checks the attacker's groundedness only), and Earthquake /
 *    Bulldoze / Magnitude **against a grounded, not semi-invulnerable
 *    defender** ×0.5;
 *  - Misty Terrain: Dragon moves against a grounded, not semi-invulnerable
 *    defender ×0.5.
 * The attacker's own groundedness is what counts for the boosts, the
 * defender's for the halvings - Air Balloon and Flying types sit out, and so
 * does a Pokémon mid Fly / Dig / Bounce / … (`semiInvuln`, tracked by the
 * engine as its charge state). The flags are passed in plain: this module
 * stays pure and never touches engine state.
 */
export function terrainPowerMult(
  terrain: TerrainKind | null,
  move: Pick<Move, 'showdownId'>,
  attacker: Pick<BattlePokemon, 'types' | 'item' | 'ability'> | null,
  defender: Pick<BattlePokemon, 'types' | 'item' | 'ability'>,
  attackerSemiInvuln = false,
  defenderSemiInvuln = false,
): number {
  if (!terrain || !attacker) return 1;
  const md = MOVE_DEX.moves.get(move.showdownId);
  if (!md?.exists || md.category === 'Status') return 1;
  const attackerGrounded = isGrounded(attacker);
  let mult = 1;
  if (terrain === 'electricterrain' && md.type === 'Electric' && attackerGrounded && !attackerSemiInvuln && md.basePower) {
    mult *= TERRAIN_BOOST;
  }
  if (terrain === 'grassyterrain') {
    if (md.type === 'Grass' && attackerGrounded && md.basePower) mult *= TERRAIN_BOOST;
    // The sim halves by move id alone (Magnitude has no fixed base power).
    if (GRASSY_WEAKENED.has(md.id) && isGrounded(defender) && !defenderSemiInvuln) mult *= TERRAIN_WEAKEN;
  }
  if (terrain === 'mistyterrain' && md.type === 'Dragon' && md.basePower && isGrounded(defender) && !defenderSemiInvuln) {
    mult *= TERRAIN_WEAKEN;
  }
  return mult;
}

/**
 * Whether the terrain stops `status` from being inflicted on `mon`:
 * Electric Terrain keeps a grounded Pokémon from falling asleep (Rest
 * included); Misty Terrain blocks every major status and confusion for a
 * grounded Pokémon. Airborne Pokémon are never blocked, and neither is a
 * Pokémon that is semi-invulnerable right now (mid Fly / Dig / …): the sim's
 * `onSetStatus` / `onTryAddVolatile` handlers all return early for
 * `target.isSemiInvulnerable()`, so the terrain does not protect it.
 */
export function terrainBlocksStatus(
  terrain: TerrainKind | null,
  mon: Pick<BattlePokemon, 'types' | 'item' | 'ability'>,
  status: 'slp' | 'psn' | 'tox' | 'brn' | 'par' | 'frz' | 'confusion',
  semiInvuln = false,
): boolean {
  if (!terrain || semiInvuln || !isGrounded(mon)) return false;
  if (terrain === 'mistyterrain') return true;
  if (terrain === 'electricterrain') return status === 'slp';
  return false;
}

/**
 * The HP Grassy Terrain restores to a grounded Pokémon at the end of a turn
 * (1/16 max HP). A semi-invulnerable Pokémon (mid Dig / Fly / …) is skipped
 * entirely - the sim's `onResidual` guards with `!pokemon.isSemiInvulnerable()`
 * - so it returns 0 for one.
 */
export function grassyTerrainHeal(mon: Pick<BattlePokemon, 'maxHp'>, semiInvuln = false): number {
  if (semiInvuln) return 0;
  return Math.max(1, Math.floor(mon.maxHp / 16));
}

/**
 * The Speed value that decides turn order (@pkmn/sim's `getActionSpeed`):
 * the effective Speed, doubled under the own side's Tailwind, inverted under
 * Trick Room (`10000 - speed`) so slower Pokémon move first within their
 * priority bracket. The sim clamps the Speed stat to 10000 first
 * (`getStat`: `stat > 10000 → 10000`), so the inversion never goes negative.
 * Ties stay ties in both directions.
 */
export function orderSpeed(
  speed: number,
  tailwindUp: boolean,
  trickRoomUp: boolean,
): number {
  const effective = Math.min(speed * (tailwindUp ? TAILWIND_SPEED : 1), TRICK_ROOM_INVERSE);
  return trickRoomUp ? TRICK_ROOM_INVERSE - effective : effective;
}
