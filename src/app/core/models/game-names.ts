import { Language } from './language.model';
import { germanSpeciesName } from './species-names.de';
import { englishSpeciesName } from './species-names.en';
import { MOVE_LIBRARY } from './move.model';
import { MOVE_NAMES_EN } from './move-names.en';
import { heldItem } from './item.model';
import { ITEM_DESCS_EN, ITEM_NAMES_EN } from './item-names.en';
import { abilityInfo } from './ability.model';
import { germanAbilityDesc, germanAbilityName } from './ability-names.de';

/** German move names keyed by canonical showdown id (MOVE_LIBRARY carries them). */
const MOVE_NAMES_DE = new Map(MOVE_LIBRARY.map((m) => [m.showdownId, m.name] as const));

/**
 * Language-aware lookups for game-content names (Pokémon species, moves, held
 * items). German stays the canonical stored form; English is rendered from the
 * generated `*.en` maps when the UI language is English.
 */

export function speciesNameFor(num: number, lang: Language, fallback?: string): string {
  return lang === 'en' ? englishSpeciesName(num, fallback) : germanSpeciesName(num, fallback);
}

export function moveNameFor(showdownId: string, lang: Language, fallback?: string): string {
  if (lang === 'en') return MOVE_NAMES_EN[showdownId] ?? fallback ?? showdownId;
  return MOVE_NAMES_DE.get(showdownId) ?? fallback ?? showdownId;
}

export function itemNameFor(id: string, lang: Language): string {
  if (lang === 'en') return ITEM_NAMES_EN[id] ?? heldItem(id)?.name ?? id;
  return heldItem(id)?.name ?? ITEM_NAMES_EN[id] ?? id;
}

export function itemDescFor(id: string, lang: Language): string {
  if (lang === 'en') return ITEM_DESCS_EN[id] ?? heldItem(id)?.desc ?? '';
  return heldItem(id)?.desc ?? ITEM_DESCS_EN[id] ?? '';
}

/** Both language variants of a species name, for searching regardless of UI language. */
export function speciesNameVariants(num: number, fallback?: string): [string, string] {
  return [germanSpeciesName(num, fallback), englishSpeciesName(num, fallback)];
}

/** Both language variants of a move name, for searching regardless of UI language. */
export function moveNameVariants(showdownId: string, fallback?: string): [string, string] {
  return [
    MOVE_NAMES_DE.get(showdownId) ?? fallback ?? showdownId,
    MOVE_NAMES_EN[showdownId] ?? fallback ?? showdownId,
  ];
}

/** Display name of an ability by @pkmn/sim id (German table; English from @pkmn/sim). */
export function abilityNameFor(id: string, lang: Language, fallback?: string): string {
  if (lang === 'en') return abilityInfo(id)?.name ?? fallback ?? id;
  return germanAbilityName(id, fallback);
}

/** One-line display description of an ability by id. */
export function abilityDescFor(id: string, lang: Language, fallback?: string): string {
  if (lang === 'en') return abilityInfo(id)?.shortDesc ?? fallback ?? '';
  return germanAbilityDesc(id, fallback);
}

/** Both language variants of an ability name, for searching regardless of UI language. */
export function abilityNameVariants(id: string, fallback?: string): [string, string] {
  return [germanAbilityName(id, fallback), abilityInfo(id)?.name ?? fallback ?? id];
}
