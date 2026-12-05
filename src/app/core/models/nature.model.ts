import { Dex } from '@pkmn/sim';

/**
 * Natures (Wesen, Gen 3+): every Pokémon has one of 25 natures. 20 raise one
 * battle stat by 10 % and lower another by 10 %; five are neutral. HP is never
 * affected. The stat table itself comes from @pkmn/sim (`Dex.natures`, no
 * generation mod overrides it); only the one-line integer formula is applied
 * here, because the simulator's own battle engine does not run @pkmn/sim's
 * `Battle.statModify`.
 */

/** The five battle stats a nature can modify (never HP). */
export type BattleStatId = 'atk' | 'def' | 'spa' | 'spd' | 'spe';

/** The 25 nature ids (@pkmn/sim ids, also the i18n key suffix `natures.<id>`). */
export type NatureId =
  | 'hardy' | 'lonely' | 'brave' | 'adamant' | 'naughty'
  | 'bold' | 'docile' | 'relaxed' | 'impish' | 'lax'
  | 'timid' | 'hasty' | 'serious' | 'jolly' | 'naive'
  | 'modest' | 'mild' | 'quiet' | 'bashful' | 'rash'
  | 'calm' | 'gentle' | 'sassy' | 'careful' | 'quirky';

/** The neutral default, same as @pkmn/sim's team validator. */
export const DEFAULT_NATURE: NatureId = 'serious';

const NATURES = Dex.forGen(6).natures;

/** All 25 nature ids, from @pkmn/sim (no hand-written copy of the table). */
export const NATURE_IDS: readonly NatureId[] = NATURES.all().map((n) => n.id as NatureId);

const KNOWN = new Set<string>(NATURE_IDS);

/** The stat a nature raises / lowers; null for the five neutral natures. */
export function natureEffect(id: NatureId): { plus: BattleStatId | null; minus: BattleStatId | null } {
  const n = NATURES.get(id);
  return {
    plus: (n.plus as BattleStatId | undefined) ?? null,
    minus: (n.minus as BattleStatId | undefined) ?? null
  };
}

/**
 * Applies a nature to a finished level-100 stat, Gen 3+ integer formula:
 * `floor(floor(stat × 110) / 100)` for the raised stat, `× 90` for the lowered
 * one, unchanged otherwise. `undefined` id = the neutral default. HP never
 * passes through here.
 */
export function applyNature(stat: number, id: NatureId | undefined, statId: BattleStatId): number {
  if (!id) return stat;
  const { plus, minus } = natureEffect(id);
  if (plus === statId) return Math.floor(Math.floor(stat * 110) / 100);
  if (minus === statId) return Math.floor(Math.floor(stat * 90) / 100);
  return stat;
}

/** Keep only known nature ids (sanitizers use this); unknown → undefined = neutral. */
export function knownNatureId(x: unknown): NatureId | undefined {
  return typeof x === 'string' && KNOWN.has(x) ? (x as NatureId) : undefined;
}

/** A uniform random nature over all 25 (neutral ones included, as in the games). */
export function randomNature(rng: () => number = Math.random): NatureId {
  return NATURE_IDS[Math.floor(rng() * NATURE_IDS.length)];
}
