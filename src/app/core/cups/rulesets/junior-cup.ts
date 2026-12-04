import type { SpeciesInfo } from '../../models/team.model';
import type { NpcTeamOptions } from '../../services/npc-team.service';
import { CupIssue, CupRuleset } from '../cup-ruleset';

/** First evolution stage: no pre-evolution and still able to evolve (Pichu, Raupy, Bisasam). */
export function isFirstStage(s: SpeciesInfo): boolean {
  return (s.evoStage ?? 1) === 1 && !s.fullyEvolved;
}

/**
 * "Junior Cup": only Pokémon in their first evolution stage that have at least
 * one further evolution (docs/cups-concept.md, 2.5). Evolith fits perfectly.
 */
export class JuniorCup extends CupRuleset {
  readonly id = 'junior';
  readonly group = 'main' as const;

  override opponentSpec(): NpcTeamOptions {
    return { fullyEvolvedOnly: false, speciesFilter: isFirstStage, preferEviolite: true };
  }

  protected override speciesIssues(s: SpeciesInfo): CupIssue[] {
    return isFirstStage(s) ? [] : [{ key: 'cups.issue.notFirstStage', speciesNum: s.num }];
  }
}
