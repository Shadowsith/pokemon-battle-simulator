import { Dex } from '@pkmn/sim';

/**
 * Abilities (Fähigkeiten, Gen 3+): every Pokémon has exactly one active
 * ability. Gen 8 slot logic: a species has ability slot 1 (`0`), optionally
 * slot 2 (`1`) and a hidden ability (`H`); the player picks one of them per
 * Pokémon (event-only `S` abilities are not selectable). A Pokémon without a
 * stored choice defaults to slot `0`, like wild Pokémon in the games.
 *
 * The table comes from @pkmn/sim (`Dex.forGen(6)`, same as natures): species
 * → ability slots, ability id → name / description. The custom battle engine
 * executes the effects (core/battle/ability-effects.ts); @pkmn/sim is data
 * only, as everywhere else.
 */

/** @pkmn/sim ability id ("blaze"); key into the generated name/desc tables. */
export type AbilityId = string;

const DEX = Dex.forGen(6);

/** Selectable ability slots in display order: slot 1, slot 2, hidden (Gen 8: no `S`). */
const SLOT_ORDER = ['0', '1', 'H'] as const;

/** The abilities `speciesId` can run, in slot order (slot 1 first); [] for unknown species. */
export function speciesAbilities(speciesId: string): AbilityId[] {
  const s = DEX.species.get(speciesId);
  if (!s.exists) return [];
  const out: AbilityId[] = [];
  for (const slot of SLOT_ORDER) {
    const name = s.abilities[slot];
    if (!name) continue;
    const a = DEX.abilities.get(name);
    if (a.exists && !out.includes(a.id)) out.push(a.id as AbilityId);
  }
  return out;
}

/** The default ability of a species: slot 1 (what wild Pokémon carry in the games). */
export function defaultAbility(speciesId: string): AbilityId | undefined {
  return speciesAbilities(speciesId)[0];
}

const speciesIdByDex = new Map<number, string>();

/** Base Gen 1-6 species id for a national dex number (dex ids are names, so map them once). */
function speciesIdForDex(dexId: number): string | undefined {
  if (!speciesIdByDex.size) {
    for (const s of DEX.species.all()) {
      if (s.num > 0 && s.gen <= 6 && !s.forme && !s.isNonstandard && !speciesIdByDex.has(s.num)) {
        speciesIdByDex.set(s.num, DEX.species.get(s.id).id);
      }
    }
  }
  return speciesIdByDex.get(dexId);
}

/** The default ability of a species by national dex number (slot 1). */
export function defaultAbilityByDex(dexId: number): AbilityId | undefined {
  const id = speciesIdForDex(dexId);
  return id ? defaultAbility(id) : undefined;
}

/** The abilities a species can run by national dex number, in slot order (slot 1 first); [] for unknown species. */
export function speciesAbilitiesByDex(dexId: number): AbilityId[] {
  const id = speciesIdForDex(dexId);
  return id ? speciesAbilities(id) : [];
}

/** English name + one-line description of an ability from @pkmn/sim (localized names live in ability-names.de.ts). */
export function abilityInfo(id: AbilityId): { name: string; shortDesc: string } | null {
  const a = DEX.abilities.get(id);
  return a.exists ? { name: a.name, shortDesc: a.shortDesc ?? '' } : null;
}

/** Keep only ids the species actually has (sanitizers use this); unknown → undefined = slot-1 default. */
export function knownAbilityId(id: unknown, speciesId: string): AbilityId | undefined {
  return typeof id === 'string' && speciesAbilities(speciesId).includes(id as AbilityId)
    ? (id as AbilityId)
    : undefined;
}
