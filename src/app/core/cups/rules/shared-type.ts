import type { TeamPokemon } from '../../models/team.model';
import type { CupDex, CupIssue } from '../cup-ruleset';

/** A Pokémon's types from the dex (falls back to the team slot's own list). */
function typesOf(mon: TeamPokemon, dex: CupDex): readonly string[] {
  return dex.species(mon.speciesNum)?.types ?? mon.types;
}

/** The types every member of the team has (primary or secondary). */
export function sharedTypes(team: readonly TeamPokemon[], dex: CupDex): string[] {
  if (!team.length) return [];
  const [first, ...rest] = team.map((m) => typesOf(m, dex));
  return first.filter((t) => rest.every((types) => types.includes(t)));
}

/** "All Pokémon share at least one type" (Mono Cup): one team-wide issue when they don't. */
export function sharedTypeIssues(team: readonly TeamPokemon[], dex: CupDex): CupIssue[] {
  return team.length > 1 && !sharedTypes(team, dex).length
    ? [{ key: 'cups.issue.noSharedType' }]
    : [];
}

/** The most Pokémon of the team that have one type in common. */
export function largestSharedTypeGroup(team: readonly TeamPokemon[], dex: CupDex): number {
  const counts = new Map<string, number>();
  for (const m of team) for (const t of typesOf(m, dex)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return Math.max(0, ...counts.values());
}
