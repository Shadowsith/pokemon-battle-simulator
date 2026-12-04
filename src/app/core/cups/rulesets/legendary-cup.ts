import type { SpeciesInfo } from '../../models/team.model';
import type { NpcTeamOptions } from '../../services/npc-team.service';
import { CupIssue, CupRuleset } from '../cup-ruleset';

const isLegendary = (s: SpeciesInfo): boolean => !!s.legendary;

/**
 * "Legendary Cup": only legendary Pokémon, no species twice in a team
 * (docs/cups-concept.md, 2.10). Overrides the "Legendäre erlauben" setting
 * for the NPCs, whose pool would be empty otherwise.
 */
export class LegendaryCup extends CupRuleset {
  readonly id = 'legendary';
  readonly group = 'main' as const;
  override readonly speciesClause = true;

  override opponentSpec(): NpcTeamOptions {
    return { fullyEvolvedOnly: false, legendaries: true, speciesFilter: isLegendary };
  }

  protected override speciesIssues(s: SpeciesInfo): CupIssue[] {
    return isLegendary(s) ? [] : [{ key: 'cups.issue.notLegendary', speciesNum: s.num }];
  }
}
