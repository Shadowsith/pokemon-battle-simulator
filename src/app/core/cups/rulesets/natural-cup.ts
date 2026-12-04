import type { SpeciesInfo, TeamPokemon } from '../../models/team.model';
import type { NpcTeamOptions } from '../../services/npc-team.service';
import { CupDex, CupIssue, CupRuleset } from '../cup-ruleset';

/**
 * "Natural Cup": every Pokémon is allowed, but only with moves it (or a
 * pre-evolution) learns by level-up or on evolution - no TM/HM, tutor, egg or
 * event moves (docs/cups-concept.md, 2.8). With that smaller pool the NPC
 * moveset bar is lowered to 2 attacks with >= 60 BP, which keeps 379 of 384
 * final stages rollable.
 */
export class NaturalCup extends CupRuleset {
  readonly id = 'natural';
  readonly group = 'main' as const;

  override opponentSpec(): NpcTeamOptions {
    return { fullyEvolvedOnly: true, learnset: 'natural', minDamaging: 2, minDamagingBp: 60 };
  }

  protected override moveIssues(mon: TeamPokemon, species: SpeciesInfo, dex: CupDex): CupIssue[] {
    const natural = dex.naturalMoves(species.id);
    return mon.moves
      .filter((id) => !natural.has(id))
      .map((moveId) => ({ key: 'cups.issue.notNatural', speciesNum: mon.speciesNum, moveId }));
  }
}
