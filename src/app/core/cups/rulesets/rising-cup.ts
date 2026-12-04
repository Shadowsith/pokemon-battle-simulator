import type { SpeciesInfo } from '../../models/team.model';
import type { NpcTeamOptions } from '../../services/npc-team.service';
import { CupIssue, CupRuleset } from '../cup-ruleset';

/** Exactly one pre-evolution: middle stages (Bisaknosp) and final stages of two-stage lines (Arbok). */
export function isSecondStage(s: SpeciesInfo): boolean {
  return s.evoStage === 2;
}

/**
 * "Rising Cup": every Pokémon with exactly one pre-evolution
 * (docs/cups-concept.md, 2.6). Middle stages may hold Evolith.
 */
export class RisingCup extends CupRuleset {
  readonly id = 'rising';
  readonly group = 'main' as const;

  override opponentSpec(): NpcTeamOptions {
    return { fullyEvolvedOnly: false, speciesFilter: isSecondStage, preferEviolite: true };
  }

  protected override speciesIssues(s: SpeciesInfo): CupIssue[] {
    return isSecondStage(s) ? [] : [{ key: 'cups.issue.notSecondStage', speciesNum: s.num }];
  }
}
