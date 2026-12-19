import { Dex } from '@pkmn/sim';
import type { Move } from '../../models/move.model';
import type { AbilityId } from '../../models/ability.model';
import type { BattlePokemon } from '../../models/pokemon.model';
import { hasVariablePower } from '../variable-power';
import { MOVE_DEX } from '../move-dex';

/**
 * Shared ground of the ability rules (Gen 8, @pkmn/sim as the reference):
 * the holder's ability, the move facts the rules read, and Mold Breaker's
 * "breakable" test. Pure and Angular-free, like item-effects.ts.
 */

/** Gen 8 ability data (flags such as `breakable`, `notrace`). */
const ABILITY_DEX = Dex.forGen(8);

/** The Pokémon's active ability id, or null. */
export function abilityOf(mon: Pick<BattlePokemon, 'ability'> | null | undefined): AbilityId | null {
  return mon?.ability ?? null;
}

/** Mold Breaker, Teravolt and Turboblaze: the holder's moves ignore the target's breakable ability. */
export const MOLD_BREAKERS = new Set<AbilityId>(['moldbreaker', 'teravolt', 'turboblaze']);

/** Whether `id` is an ability Mold Breaker & co. ignore (Levitate, Sturdy, Wonder Guard …). */
export function isBreakable(id: AbilityId | null | undefined): boolean {
  return !!id && !!ABILITY_DEX.abilities.get(id).flags?.['breakable'];
}

/** Whether `id` carries the given @pkmn/sim ability flag (`notrace`, `failroleplay`, `cantsuppress` …). */
export function abilityFlag(id: AbilityId | null | undefined, flag: string): boolean {
  return !!id && !!(ABILITY_DEX.abilities.get(id).flags as Record<string, unknown> | undefined)?.[flag];
}

/**
 * The target as a move from `attacker` sees it: with Mold Breaker & co. a
 * breakable ability is gone (the copy has none), otherwise the target itself.
 */
export function abilityTargetView(attacker: BattlePokemon | null, target: BattlePokemon): BattlePokemon {
  if (!attacker || attacker === target || !MOLD_BREAKERS.has(abilityOf(attacker) ?? '')) return target;
  return isBreakable(target.ability) ? { ...target, ability: undefined } : target;
}

/** The move facts the ability rules read, from the Gen 8 move dex. */
export function moveData(move: Move) {
  const md = MOVE_DEX.moves.get(move.showdownId);
  const secondaries = md?.secondaries ?? (md?.secondary ? [md.secondary] : []);
  return {
    id: move.showdownId,
    type: md?.type ?? move.type,
    category: (md?.category ?? 'Status') as 'Physical' | 'Special' | 'Status',
    basePower: md?.basePower ?? 0,
    damaging: !!md?.exists && md.category !== 'Status' && (md.basePower > 0 || hasVariablePower(move.showdownId)),
    contact: !!md?.flags?.['contact'],
    flags: (md?.flags ?? {}) as Record<string, unknown>,
    /** The move has secondary effects (Sheer Force's boost and drop). */
    hasSecondaries: secondaries.length > 0,
    recoil: !!md?.recoil || !!md?.hasCrashDamage,
    ohko: !!md?.ohko,
    priority: md?.priority ?? 0,
  };
}
