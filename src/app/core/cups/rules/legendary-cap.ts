import type { TeamPokemon } from '../../models/team.model';
import type { CupDex, CupIssue } from '../cup-ruleset';

/**
 * "At most N legendary Pokémon per team" (Experts Cup, Region Cups). Reports
 * every legendary of the team once the cap is exceeded, so the player sees
 * which ones to swap.
 */
export function legendaryCapIssues(
  team: readonly TeamPokemon[],
  dex: CupDex,
  max: number
): CupIssue[] {
  const legendary = team.filter((m) => dex.species(m.speciesNum)?.legendary);
  if (legendary.length <= max) return [];
  return legendary.map((m) => ({ key: 'cups.issue.tooManyLegendaries', speciesNum: m.speciesNum }));
}

/** How many of `count` legendaries a selection can use under the cap (null = no cap). */
export function legendarySlotsFree(count: number, max: number | null): number {
  return max === null ? count : Math.min(count, max);
}
