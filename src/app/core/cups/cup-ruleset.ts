import type { SpeciesInfo, TeamPokemon } from '../models/team.model';
import {
  CHALLENGE_RUN_RULES,
  CLASSIC_RUN_RULES,
  type RunRecoveryRules,
} from '../models/run-recovery-rules.model';
import type { NpcTeamOptions } from '../services/npc-team.service';
import type { CupCommonSettings, CupConfig } from './cup-config';
import type { CupOptionDef } from './cup-options';
import type { CupStageInfo } from './cup-plan';
import { legendaryCapIssues, legendarySlotsFree } from './rules/legendary-cap';
import { speciesClauseIssues } from './rules/species-clause';

/** Static dex data a ruleset checks against (preloaded, so checks stay synchronous). */
export interface CupDex {
  species(num: number): SpeciesInfo | undefined;
  /** Moves the species learns by level-up or on evolution (Natural Cup). */
  naturalMoves(speciesId: string): ReadonlySet<string>;
}

/**
 * Why a Pokémon or a team may not enter. `key` is an i18n key; the page fills
 * in `{{name}}` (from `speciesNum`) and `{{move}}` (from `moveId`) in the
 * viewer's language.
 */
export interface CupIssue {
  key: string;
  speciesNum?: number;
  moveId?: string;
}

/** Where a ruleset's card goes in the cup list. */
export type CupGroup = 'main' | 'region';

/**
 * A pluggable cup ruleset (docs/cups-concept.md, 2.1): who may enter, how the
 * NPC teams are rolled, and its own settings. Rulesets only describe
 * restrictions; the roll itself stays in `NpcTeamService`.
 *
 * Subclasses override `speciesIssues` / `moveIssues` for per-Pokémon rules and
 * set `maxLegendaries` / `speciesClause` for team-wide ones.
 */
export abstract class CupRuleset {
  /** Stable id, stored in saved runs. Never renamed. */
  abstract readonly id: string;
  /** Card heading in the cup list. */
  abstract readonly group: CupGroup;
  /** Bumped when stored data of this ruleset changes meaning; older runs are dropped. */
  readonly version: number = 1;
  /** Ruleset-specific settings (rendered generically by the config page). */
  readonly options: readonly CupOptionDef[] = [];
  /** Common settings this ruleset pins (hidden on the config page). */
  readonly fixed: Partial<CupCommonSettings> = {};
  /** Between fights: 'hp' = HP restored, PP / status carried (like Arenaleiter); 'full' = full heal. */
  readonly carry: 'hp' | 'full' = 'hp';
  /**
   * Phase B (B4): what the run's shop sells besides the challenge preset's
   * stock (null = the whole catalogue), e.g. no Top-Genesung in the Junior Cup.
   */
  readonly shopStock: string[] | null = null;
  /**
   * Phase B (B4): between-fight rules of this cup. Rulesets with full heal
   * play classic; the rest play the challenge preset (carried HP / status /
   * PP, items and shop on) with this ruleset's shop stock.
   */
  get recovery(): RunRecoveryRules {
    if (this.carry === 'full') return CLASSIC_RUN_RULES;
    return { ...CHALLENGE_RUN_RULES, shopStock: this.shopStock };
  }
  /** At most this many legendaries per team (player and NPCs); null = no cap. */
  readonly maxLegendaries: number | null = null;
  /** The same species may not appear twice in a team. */
  readonly speciesClause: boolean = false;

  /** i18n keys of the card. */
  get nameKey(): string {
    return `cups.rulesets.${this.id}.name`;
  }

  get descriptionKey(): string {
    return `cups.rulesets.${this.id}.description`;
  }

  /** Why this Pokémon may not take part in this cup (empty = allowed). */
  monIssues(mon: TeamPokemon, dex: CupDex): CupIssue[] {
    const species = dex.species(mon.speciesNum);
    if (!species) return [{ key: 'cups.issue.unknown', speciesNum: mon.speciesNum }];
    return [...this.speciesIssues(species, dex), ...this.moveIssues(mon, species, dex)];
  }

  /** Everything wrong with a selection: per-Pokémon issues plus the team-wide rules. */
  teamIssues(team: readonly TeamPokemon[], dex: CupDex): CupIssue[] {
    const issues = team.flatMap((m) => this.monIssues(m, dex));
    if (this.maxLegendaries !== null)
      issues.push(...legendaryCapIssues(team, dex, this.maxLegendaries));
    if (this.speciesClause) issues.push(...speciesClauseIssues(team));
    return issues;
  }

  /** Whether some `size` Pokémon of the team form a valid selection. */
  hasValidSelection(team: readonly TeamPokemon[], size: number, dex: CupDex): boolean {
    const eligible = team.filter((m) => !this.monIssues(m, dex).length);
    const distinct = this.speciesClause ? uniqueBySpecies(eligible) : eligible;
    const legendary = distinct.filter((m) => dex.species(m.speciesNum)?.legendary);
    const usable =
      distinct.length -
      legendary.length +
      legendarySlotsFree(legendary.length, this.maxLegendaries);
    return usable >= size;
  }

  /**
   * How the player's own team is rolled when the cup hands out random teams
   * (Random Cup); null (default) = the player enters with the active team.
   */
  entrySpec(): NpcTeamOptions | null {
    return null;
  }

  /** Whether the player's team is rolled instead of picked from the active team. */
  get rollsEntry(): boolean {
    return this.entrySpec() !== null;
  }

  /**
   * How the player's entry is rolled while a random team (Zufallsteam) is
   * active: the cup's own entry roll if it has one, else a regular stage's
   * NPC roll. Every NPC spec stays within the player's rules (e.g. a Region
   * Cup's regional finals are in the region; the legendary cap is shared).
   */
  randomEntrySpec(cfg: CupConfig): NpcTeamOptions {
    return (
      this.entrySpec() ?? this.opponentSpec({ index: 0, count: cfg.stageCount, champion: false }, cfg)
    );
  }

  /** The NPC roll for one stage. Team size comes from the config. */
  abstract opponentSpec(stage: CupStageInfo, cfg: CupConfig): NpcTeamOptions;

  /**
   * The NPC rolls of a whole run, one per stage (a champion's repeated rolls
   * share its stage's spec). Override to coordinate stages, e.g. a different
   * type per opponent (Mono Cup); the default asks `opponentSpec` per stage.
   */
  opponentSpecs(plan: readonly CupStageInfo[], cfg: CupConfig): NpcTeamOptions[] {
    return plan.map((stage) => this.opponentSpec(stage, cfg));
  }

  /** Per-species rule (e.g. evolution stage, region). */
  protected speciesIssues(_species: SpeciesInfo, _dex: CupDex): CupIssue[] {
    return [];
  }

  /** Per-move rule (e.g. Natural Cup). */
  protected moveIssues(_mon: TeamPokemon, _species: SpeciesInfo, _dex: CupDex): CupIssue[] {
    return [];
  }
}

function uniqueBySpecies(team: readonly TeamPokemon[]): TeamPokemon[] {
  const seen = new Set<number>();
  return team.filter((m) => !seen.has(m.speciesNum) && seen.add(m.speciesNum));
}
