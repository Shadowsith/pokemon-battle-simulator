import type { TeamPokemon } from '../../models/team.model';
import type { CupIssue } from '../cup-ruleset';

/** "The same Pokémon may not appear twice" (Legendary Cup): one issue per repeated species. */
export function speciesClauseIssues(team: readonly TeamPokemon[]): CupIssue[] {
  const counts = new Map<number, number>();
  for (const m of team) counts.set(m.speciesNum, (counts.get(m.speciesNum) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, n]) => n > 1)
    .map(([speciesNum]) => ({ key: 'cups.issue.duplicate', speciesNum }));
}
