import { Injectable, inject } from '@angular/core';
import { teamStrength } from '../battle/team-strength';
import type { CupConfig } from '../cups/cup-config';
import { CHAMPION_ROLLS, CupStageInfo, planStages, stageLabel } from '../cups/cup-plan';
import { rulesetById } from '../cups/cup-registry';
import type { CupDex } from '../cups/cup-ruleset';
import type { CupStage } from '../cups/cup-run';
import type { TeamPokemon } from '../models/team.model';
import type { RunMon } from '../models/trainer-run.model';
import { trainerLabel } from '../models/trainer.model';
import { DamageCalcService } from './damage-calc.service';
import { DexDataService } from './dex-data.service';
import { NpcTeamOptions, NpcTeamService } from './npc-team.service';
import { RandomTeamService } from './random-team.service';
import { SettingsService } from './settings.service';
import { TrainerRosterService } from './trainer-roster.service';

/** How often a rolled entry is re-rolled before the cup gives up. */
const ENTRY_ATTEMPTS = 5;

/** The ruleset leaves too few Pokémon to build full NPC teams. */
export class CupRollError extends Error {
  constructor() {
    super('cup roll yielded too few Pokémon');
  }
}

/**
 * Rolls the NPC trainers of a cup (docs/cups-concept.md, 3 and 4): one team
 * per stage from the ruleset's opponent spec, distinct trainer sprites, and a
 * "best of N" team for the champion. Also provides the dex data rulesets
 * check the player's team against.
 */
@Injectable({ providedIn: 'root' })
export class CupRollerService {
  private readonly dexData = inject(DexDataService);
  private readonly npcTeam = inject(NpcTeamService);
  private readonly randomTeam = inject(RandomTeamService);
  private readonly roster = inject(TrainerRosterService);
  private readonly settings = inject(SettingsService);
  private readonly damageCalc = inject(DamageCalcService);
  private dexP?: Promise<CupDex>;

  /** Species + natural learnsets, loaded once. */
  dex(): Promise<CupDex> {
    return (this.dexP ??= this.loadDex());
  }

  /** Rolls every stage of a cup; throws CupRollError when a team can't be filled. */
  async roll(config: CupConfig): Promise<CupStage[]> {
    const ruleset = rulesetById(config.rulesetId);
    if (!ruleset) throw new CupRollError();
    const plan = planStages(config);
    const specs = ruleset.opponentSpecs(plan, config);
    const [sprites, teams] = await Promise.all([
      this.pickSprites(plan.length),
      Promise.all(plan.map((stage, i) => this.rollStageTeam(stage, specs[i], config.teamSize))),
    ]);

    const usedNames = new Map<string, number>();
    return plan.map((stage, i) => {
      const trainerId = sprites[i];
      const base = trainerLabel(trainerId);
      const seen = (usedNames.get(base) ?? 0) + 1;
      usedNames.set(base, seen);
      return {
        trainerId,
        name: seen > 1 ? `${base} ${seen}` : base,
        title: '',
        team: teams[i],
        label: stageLabel(stage),
        champion: stage.champion,
        strength: this.strength(teams[i]),
      };
    });
  }

  /**
   * The player's rolled team for cups that hand out random teams (Random
   * Cup); null when the player enters with the active team.
   */
  async rollEntry(config: CupConfig): Promise<TeamPokemon[] | null> {
    const spec = rulesetById(config.rulesetId)?.entrySpec();
    if (!spec) return null;
    return this.rollMons(config.teamSize, spec);
  }

  /**
   * A rolled player entry that is legal under the cup's rules (Random Cup, or
   * any cup while the Zufallsteam is active). Re-rolls a team the ruleset
   * rejects; throws CupRollError when none passes.
   */
  async rollRandomEntry(config: CupConfig): Promise<TeamPokemon[]> {
    const ruleset = rulesetById(config.rulesetId);
    if (!ruleset) throw new CupRollError();
    const dex = await this.dex();
    for (let attempt = 0; attempt < ENTRY_ATTEMPTS; attempt++) {
      const team = await this.randomTeam.roll(ruleset.randomEntrySpec(config), config.teamSize);
      if (team.length === config.teamSize && !ruleset.teamIssues(team, dex).length) return team;
    }
    throw new CupRollError();
  }

  /** One stage's team; the champion keeps the strongest of several rolls. */
  private async rollStageTeam(
    stage: CupStageInfo,
    spec: NpcTeamOptions,
    size: number
  ): Promise<RunMon[]> {
    const rolls = stage.champion ? CHAMPION_ROLLS : 1;
    const teams = await Promise.all(Array.from({ length: rolls }, () => this.rollMons(size, spec)));
    return teams.reduce((best, t) => (this.strength(t) > this.strength(best) ? t : best));
  }

  /** `size` rolled Pokémon; throws CupRollError when the pool runs dry. */
  private async rollMons(size: number, spec: NpcTeamOptions): Promise<RunMon[]> {
    const rolled = await this.npcTeam.generate(size, spec);
    if (rolled.length < size) throw new CupRollError();
    const species = await this.dexData.species();
    const idByNum = new Map(species.map((s) => [s.num, s.id] as const));
    return rolled.map((p) => ({
      speciesNum: p.dexId,
      speciesId: idByNum.get(p.dexId) ?? '',
      name: p.name,
      types: p.types,
      moves: p.moves.map((m) => m.showdownId),
      item: p.item,
      nature: p.nature,
      ...(p.ability ? { ability: p.ability } : {}),
    }));
  }

  private strength(team: readonly RunMon[]): number {
    return teamStrength(team, (num) => this.damageCalc.statLine(num));
  }

  /** `count` distinct trainer sprites other than the player's avatar. */
  private async pickSprites(count: number): Promise<string[]> {
    const own = this.settings.trainerAvatar();
    const pool = (await this.roster.all()).filter((id) => id !== own);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return Array.from({ length: count }, (_, i) => pool[i % Math.max(1, pool.length)] ?? own);
  }

  private async loadDex(): Promise<CupDex> {
    const [species, natural] = await Promise.all([
      this.dexData.species(),
      this.dexData.naturalLearnsets(),
    ]);
    const byNum = new Map(species.map((s) => [s.num, s] as const));
    const sets = new Map<string, ReadonlySet<string>>();
    return {
      species: (num) => byNum.get(num),
      naturalMoves: (id) => {
        let set = sets.get(id);
        if (!set) sets.set(id, (set = new Set(natural[id] ?? [])));
        return set;
      },
    };
  }
}
