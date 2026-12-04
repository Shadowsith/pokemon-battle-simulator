import type { NpcTeamOptions } from '../../services/npc-team.service';
import { CupRuleset } from '../cup-ruleset';

/**
 * "Experts Cup": every Pokémon is allowed, at most one legendary per team;
 * NPCs roll final evolutions only (docs/cups-concept.md, 2.7).
 */
export class ExpertsCup extends CupRuleset {
  readonly id = 'experts';
  readonly group = 'main' as const;
  override readonly maxLegendaries = 1;

  override opponentSpec(): NpcTeamOptions {
    return { fullyEvolvedOnly: true, maxLegendaries: 1 };
  }
}
