import type { Move } from '../models/move.model';

/**
 * Volatile battle effects (Gen 8 rules, `docs/battle-logic-check.md` §4
 * "Taunt vs setup", "Sucker Punch mind games", "Leech Seed + Protect stall",
 * "Perish Song trapping"): Taunt, Sucker Punch's use condition, Leech Seed,
 * Perish Song and the trapping of Mean Look / Block. Pure rules - no Angular,
 * no DOM; the engine keeps the per-slot state and applies the changes.
 *
 * Every value follows @pkmn/sim Gen 8 (probed live, see
 * .omc/plans/briefs/REPORT-W3-B.md): Taunt's volatile lasts 3 turns (4 when
 * the target had already acted this turn and has been on the field since an
 * earlier turn), counts down at residual order 15; Leech Seed drains 1/8 of
 * the seeded Pokémon's max HP at residual order 8; Perish Song's counter
 * starts at 3, counts down at residual order 24 and faints the Pokémon at 0;
 * Ghost types are immune to trapping (Gen 6+), Grass types to Leech Seed.
 */

/** Turns a Taunt lasts (Gen 8), counting the turn it lands. */
export const TAUNT_TURNS = 3;

/** The Perish Song counter a freshly sung Pokémon starts with. */
export const PERISH_TURNS = 3;

/** Mean Look / Block: the target cannot switch out while its trapper stands. */
export const TRAP_MOVES = new Set(['meanlook', 'block']);

/** Whether `move` traps its target (Mean Look, Block). */
export function isTrapMove(move: Pick<Move, 'showdownId'>): boolean {
  return TRAP_MOVES.has(move.showdownId);
}

/**
 * The turns a Taunt just landed lasts: 3 - plus one when the target had
 * already acted this turn and has been on the field since an earlier turn
 * (@pkmn/sim's `onStart` bumps the duration when `target.activeTurns` is set
 * and the target has no queued move left).
 */
export function tauntTurns(targetAlreadyActed: boolean, targetOnFieldSinceEarlierTurn: boolean): number {
  return TAUNT_TURNS + (targetAlreadyActed && targetOnFieldSinceEarlierTurn ? 1 : 0);
}

/** Whether a Taunt blocks `move`: every status move (Gen 8, like the sim's `onBeforeMove`). */
export function tauntBlocksMove(isStatusMove: boolean): boolean {
  return isStatusMove;
}

/** Whether Leech Seed can land on a Pokémon of these types: Grass is immune. */
export function leechSeedImmune(types: string[]): boolean {
  return types.map((t) => t.toLowerCase()).includes('grass');
}

/** What Leech Seed drains from a Pokémon with `maxHp` HP at the end of a turn: 1/8, at least 1. */
export function leechSeedDamage(maxHp: number): number {
  return Math.max(1, Math.floor(maxHp / 8));
}

/** Whether a trap (Mean Look, Block) can hold a Pokémon of these types: Ghost is immune (Gen 6+). */
export function trapImmune(types: string[]): boolean {
  return types.map((t) => t.toLowerCase()).includes('ghost');
}

/**
 * The Perish Song count a Pokémon shows at the end of a turn: the counter
 * itself while it is above 0, then the final 0 that comes with the faint
 * (@pkmn/sim logs `perish3` at the end of the first turn and `perish0` when
 * the Pokémon goes down).
 */
export function perishCountOf(counter: number): number {
  return Math.max(0, counter);
}
