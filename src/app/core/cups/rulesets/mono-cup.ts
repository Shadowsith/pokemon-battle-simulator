import { POKEMON_TYPES } from '../../models/pokemon.model';
import type { TeamPokemon } from '../../models/team.model';
import type { NpcTeamOptions } from '../../services/npc-team.service';
import type { CupConfig } from '../cup-config';
import type { CupStageInfo } from '../cup-plan';
import { CupDex, CupIssue, CupRuleset } from '../cup-ruleset';
import { largestSharedTypeGroup, sharedTypeIssues } from '../rules/shared-type';

/**
 * "Mono Cup": every Pokémon of a team shares at least one type, as primary or
 * secondary type (e.g. all of them are Water). Which type is up to each side:
 * every NPC team is rolled around a type of its own, distinct across the run
 * while types last, independent of the player's.
 */
export class MonoCup extends CupRuleset {
  readonly id = 'mono';
  readonly group = 'main' as const;

  /** `random` returns [0, 1); injectable for tests. */
  constructor(private readonly random: () => number = Math.random) {
    super();
  }

  override teamIssues(team: readonly TeamPokemon[], dex: CupDex): CupIssue[] {
    return [...super.teamIssues(team, dex), ...sharedTypeIssues(team, dex)];
  }

  override hasValidSelection(team: readonly TeamPokemon[], size: number, dex: CupDex): boolean {
    return (
      super.hasValidSelection(team, size, dex) &&
      largestSharedTypeGroup(
        team.filter((m) => !this.monIssues(m, dex).length),
        dex
      ) >= size
    );
  }

  /** A single stage on its own: a random type. */
  override opponentSpec(): NpcTeamOptions {
    return this.specFor(this.shuffledTypes()[0]);
  }

  /** The whole run: a different type per stage until all 18 are used. */
  override opponentSpecs(plan: readonly CupStageInfo[], _cfg: CupConfig): NpcTeamOptions[] {
    let order: string[] = [];
    return plan.map(() => {
      if (!order.length) order = this.shuffledTypes();
      return this.specFor(order.shift()!);
    });
  }

  /** Every Pokémon of the team carries `type` (primary or secondary). */
  private specFor(type: string): NpcTeamOptions {
    return { speciesFilter: (s) => s.types.includes(type) };
  }

  private shuffledTypes(): string[] {
    const list = [...POKEMON_TYPES];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}
