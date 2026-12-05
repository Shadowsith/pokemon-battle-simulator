import { BattlePokemon, freshBoosts, freshStatus } from './pokemon.model';
import { germanSpeciesName } from './species-names.de';
import type { NatureId } from './nature.model';

/** The fields any team-source entry (TeamPokemon, EliteFourMon) shares. */
export interface SpeciesSlot {
  speciesNum: number;
  name: string;
  types: string[];
  item?: string | null;
  /** Nature id (nature.model.ts); missing = the neutral default. */
  nature?: NatureId;
}

/**
 * Turns a stored team slot into a fresh, full-HP {@link BattlePokemon}. Shared by
 * the battle screen for the player's built team and authored opponents (Top 4,
 * custom teams) so the conversion lives in one place.
 *
 * @param hpStat resolves a species' real level-100 max HP (DamageCalcService.hpStat)
 * @param nameFor localizes the display name (defaults to the canonical German name)
 */
export function toBattlePokemon(
  slot: SpeciesSlot,
  hpStat: (dexId: number) => number,
  nameFor: (num: number, fallback?: string) => string = germanSpeciesName
): BattlePokemon {
  const maxHp = hpStat(slot.speciesNum);
  return {
    dexId: slot.speciesNum,
    name: nameFor(slot.speciesNum, slot.name),
    maxHp,
    currentHp: maxHp,
    types: slot.types.map((t) => t.toLowerCase()),
    status: freshStatus(),
    item: slot.item ?? null,
    itemRevealed: false,
    ...(slot.nature ? { nature: slot.nature } : {}),
    boosts: freshBoosts()
  };
}
