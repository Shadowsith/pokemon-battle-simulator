import { MOVES_PER_POKEMON, type TeamPokemon } from '../../models/team.model';
import type { NpcTeamOptions } from '../../services/npc-team.service';
import { CupRuleset } from '../cup-ruleset';

/**
 * "Random Cup": the player does not bring a team. Player and NPCs alike get a
 * rolled team of any Pokémon (every evolution stage) with completely random
 * moves: at most two status moves, and attacks below 50 power without an
 * extra effect are left out. Legendaries follow the global setting.
 */
export class RandomCup extends CupRuleset {
  readonly id = 'random';
  readonly group = 'main' as const;

  /** The roll both sides share. */
  private spec(): NpcTeamOptions {
    return { fullyEvolvedOnly: false, moveRoll: 'random', movesPerMon: MOVES_PER_POKEMON };
  }

  override opponentSpec(): NpcTeamOptions {
    return this.spec();
  }

  override entrySpec(): NpcTeamOptions {
    return this.spec();
  }

  /** The active team plays no part, so it never blocks the start. */
  override hasValidSelection(_team: readonly TeamPokemon[], _size: number): boolean {
    return true;
  }
}
