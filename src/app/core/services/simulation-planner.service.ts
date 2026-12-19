import { Injectable, inject } from '@angular/core';
import type { BattleFormat } from '../battle/battle-format';
import { TournamentBracket } from '../battle/tournament-bracket';
import { teamStrength } from '../battle/team-strength';
import { BAG_ITEMS, type BagPocket } from '../models/bag-item.model';
import { rulesToNpcOptions, type CustomBattleConfig } from '../models/custom-battle.model';
import { ELITE_FOUR_REGIONS } from '../models/elite-four.model';
import { GYM_REGIONS } from '../models/gym-leader.model';
import { MASTERS_EIGHT_REGION } from '../models/masters-eight/masters-eight.model';
import { CLASSIC_RUN_RULES, STANDARD_START_BAG, type RunRecoveryRules } from '../models/run-recovery-rules.model';
import { applyRunOptions } from '../models/run-options.model';
import type { TeamPokemon } from '../models/team.model';
import type { RunMember, RunMon, RunRegion } from '../models/trainer-run.model';
import { stageLabel } from '../cups/cup-plan';
import { rulesetById } from '../cups/cup-registry';
import type { CupDex, CupIssue, CupRuleset } from '../cups/cup-ruleset';
import type { SimSummary } from '../simulator/simulation-file';
import { clampRandomTeams, tournamentRounds, type SimulationSetup } from '../simulator/simulation-setup';
import {
  SIM_MAX_VARIANTS,
  SIM_TURN_LIMIT,
  type SimOpponent,
  type SimPlan,
  type SimRules,
  type SimVariant,
} from '../simulator/simulation.model';
import { CupRollerService } from './cup-roller.service';
import { CustomBattleService } from './custom-battle.service';
import { DamageCalcService } from './damage-calc.service';
import { EliteFourRunService } from './elite-four-run.service';
import { GameNameService } from './game-name.service';
import { GymRunService } from './gym-run.service';
import { LanguageService } from './language.service';
import { MastersEightRunService } from './masters-eight-run.service';
import { NpcPokemon, NpcTeamService } from './npc-team.service';
import { TeamService } from './team.service';
import type { TrainerRunService } from './trainer-run.service';

/** Why a setup can't be simulated: an i18n key (+ params) or an already worded cup issue. */
export type SimProblem = { key: string; params?: Record<string, string | number> } | { issue: CupIssue };

/** A plan ready for the worker plus the words that describe it in the report. */
export interface PreparedSimulation {
  plan: SimPlan;
  summary: SimSummary;
}

/** The opponents couldn't be rolled under the chosen rules. */
export class SimPlanError extends Error {}

const NO_ITEMS: SimRules = { recovery: CLASSIC_RUN_RULES, playerBag: null, maxItemUses: 0 };

/**
 * Turns the simulator page's setup into a {@link SimPlan} (docs/simulator-concept.md):
 * resolves teams and trainer rosters, rolls random opponents (Custom Battle
 * random mode, cups, tournaments) on the main thread with the regular NPC
 * roll, and checks that the player's team may enter. The plan is plain data,
 * so the worker needs no Angular services.
 */
@Injectable({ providedIn: 'root' })
export class SimulationPlannerService {
  private readonly teams = inject(TeamService);
  private readonly presets = inject(CustomBattleService);
  private readonly roller = inject(CupRollerService);
  private readonly npcTeam = inject(NpcTeamService);
  private readonly calc = inject(DamageCalcService);
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);
  private readonly gymSvc = inject(GymRunService);
  private readonly e4Svc = inject(EliteFourRunService);
  private readonly mastersSvc = inject(MastersEightRunService);

  /** The regions a trainer-run challenge offers (available ones only). */
  regions(kind: 'gyms' | 'elite-four' | 'masters'): RunRegion[] {
    const all = kind === 'gyms' ? GYM_REGIONS : kind === 'elite-four' ? ELITE_FOUR_REGIONS : [MASTERS_EIGHT_REGION];
    return all.filter((r) => r.available && r.members.length);
  }

  /** Cup rule data (species, natural learnsets) for the synchronous checks. */
  cupDex(): Promise<CupDex> {
    return this.roller.dex();
  }

  /**
   * Everything that stops the setup from being simulated (empty = it can
   * start). `dex` is needed for cups; without it a cup setup reports nothing
   * until the data has loaded.
   */
  problems(setup: SimulationSetup, dex: CupDex | null): SimProblem[] {
    const out: SimProblem[] = [];
    const player = this.teams.team(setup.playerTeamId);
    if (!player) return [{ key: 'simulator.problem.noPlayerTeam' }];
    const mons = player.pokemon;
    if (!mons.length || mons.some((m) => !m.moves.length)) out.push({ key: 'simulator.problem.playerMoves' });
    const format = this.formatOf(setup);
    if (format === 'doubles' && mons.length < 2) out.push({ key: 'simulator.problem.doublesNeedsTwo' });

    if (setup.source === 'team') {
      const opp = this.teams.team(setup.opponentTeamId);
      if (!opp) out.push({ key: 'simulator.problem.noOpponentTeam' });
      else if (!opp.pokemon.length || opp.pokemon.some((m) => !m.moves.length))
        out.push({ key: 'simulator.problem.opponentMoves' });
      else if (format === 'doubles' && opp.pokemon.length < 2) out.push({ key: 'simulator.problem.doublesNeedsTwo' });
    } else if (setup.source === 'preset') {
      const preset = this.presets.get(setup.presetId);
      if (!preset) out.push({ key: 'simulator.problem.noPreset' });
      else if (this.handBuiltProblem(preset.config)) out.push({ key: 'simulator.problem.opponentMoves' });
    } else if (setup.source === 'custom') {
      if (this.handBuiltProblem(setup.custom)) out.push({ key: 'simulator.problem.opponentMoves' });
    } else if (setup.challenge.kind === 'cup') {
      out.push(...this.cupProblems(setup, mons, dex));
    } else if (setup.challenge.kind !== 'tournament') {
      const kind = setup.challenge.kind;
      if (!this.regions(kind).some((r) => r.id === this.regionId(setup))) out.push({ key: 'simulator.problem.noRegion' });
    }
    return out;
  }

  private handBuiltProblem(cfg: CustomBattleConfig): boolean {
    return cfg.mode === 'team' && (!cfg.team.length || cfg.team.some((m) => !m.moves.length));
  }

  /** What the report calls opponents built in the editor: the party, or "random". */
  private customTitle(cfg: CustomBattleConfig): string {
    if (cfg.mode !== 'team' || !cfg.team.length) return this.lang.t('customBattle.randomMode');
    return cfg.team.map((m) => this.gn.species(m.speciesNum, m.name)).join(', ');
  }

  private cupProblems(setup: SimulationSetup, mons: TeamPokemon[], dex: CupDex | null): SimProblem[] {
    const cfg = setup.challenge.cup;
    const ruleset = cfg ? rulesetById(cfg.rulesetId) : undefined;
    if (!cfg || !ruleset) return [{ key: 'simulator.problem.noCup' }];
    if (!dex || ruleset.rollsEntry) return [];
    if (mons.length < cfg.teamSize) {
      return [{ key: 'simulator.problem.cupTooFew', params: { have: mons.length, need: cfg.teamSize } }];
    }
    if (cupEntry(ruleset, mons, cfg.teamSize, dex)) return [];
    const issues = mons.flatMap((m) => ruleset.monIssues(m, dex));
    const list = issues.length ? issues : ruleset.teamIssues(mons, dex);
    return list.length ? list.map((issue) => ({ issue })) : [{ key: 'simulator.problem.cupNoSelection' }];
  }

  /** The battle format the setup plays in. */
  formatOf(setup: SimulationSetup): BattleFormat {
    if (setup.source === 'preset') return this.presets.get(setup.presetId)?.config.format ?? 'singles';
    if (setup.source === 'custom') return setup.custom.format;
    if (setup.source === 'challenge' && setup.challenge.kind === 'cup') return setup.challenge.cup?.format ?? 'singles';
    return setup.format;
  }

  /** The region the setup plays (Masters 8 has a single one). */
  private regionId(setup: SimulationSetup): string {
    return setup.challenge.kind === 'masters' ? MASTERS_EIGHT_REGION.id : setup.challenge.regionId;
  }

  /**
   * Builds the plan. Random opponents are rolled up to
   * {@link SIM_MAX_VARIANTS} times (never more often than there are runs);
   * the runs cycle through those variants. Throws {@link SimPlanError} when a
   * roll can't fill a team.
   */
  async prepare(setup: SimulationSetup, seed: string): Promise<PreparedSimulation> {
    const player = this.teams.team(setup.playerTeamId);
    if (!player) throw new SimPlanError('no player team');
    const mons = player.pokemon.map(toRunMon);
    const variantsWanted = Math.min(setup.runs, SIM_MAX_VARIANTS);
    const format = this.formatOf(setup);
    let built: { variants: SimVariant[]; rules: SimRules; modeKey: string; title: string; stageLabels: string[] };

    if (setup.source === 'team') {
      const opp = this.teams.team(setup.opponentTeamId);
      if (!opp) throw new SimPlanError('no opponent team');
      built = {
        variants: [{ player: mons, fights: [{ name: opp.name, team: opp.pokemon.map(toRunMon) }] }],
        rules: NO_ITEMS,
        modeKey: 'simulator.mode.team',
        title: opp.name,
        stageLabels: [opp.name],
      };
    } else if (setup.source === 'preset') {
      const preset = this.presets.get(setup.presetId);
      if (!preset) throw new SimPlanError('no preset');
      built = { ...(await this.presetVariants(preset.config, mons, variantsWanted)), modeKey: 'simulator.mode.preset', title: preset.name, stageLabels: [preset.name] };
    } else if (setup.source === 'custom') {
      const title = this.customTitle(setup.custom);
      built = { ...(await this.presetVariants(setup.custom, mons, this.randomTeamCount(setup))), modeKey: 'simulator.mode.custom', title, stageLabels: [title] };
    } else {
      built = await this.challengeVariants(setup, mons, variantsWanted);
    }

    return {
      plan: { format, variants: built.variants, rules: built.rules, seed, turnLimit: SIM_TURN_LIMIT },
      summary: {
        modeKey: built.modeKey,
        title: built.title,
        playerTeamName: player.name,
        playerTeam: player.pokemon.map((m) => m.speciesNum),
        stageLabels: built.stageLabels,
        format,
        runs: setup.runs,
        variants: built.variants.length,
        seed,
      },
    };
  }

  /** Teams to roll for 'custom' opponents: 0 means one per run. */
  private randomTeamCount(setup: SimulationSetup): number {
    const n = clampRandomTeams(setup.randomTeams, setup.runs);
    return n === 0 ? setup.runs : n;
  }

  // --- Custom Battle presets ---------------------------------------------

  private async presetVariants(
    cfg: CustomBattleConfig,
    player: RunMon[],
    wanted: number,
  ): Promise<{ variants: SimVariant[]; rules: SimRules }> {
    const items = cfg.items;
    const rules: SimRules = {
      recovery: CLASSIC_RUN_RULES,
      playerBag: items.player.enabled ? { ...items.player.bag } : null,
      maxItemUses: items.maxUsesPerBattle,
    };
    const opponentBag = (): Record<string, number> | undefined => {
      const opp = items.opponent;
      if (opp.mode === 'custom') return { ...opp.bag };
      if (opp.mode === 'random' && opp.count > 0) return randomBag(opp.count, opp.pockets);
      return undefined;
    };
    const fixedBag = items.opponent.mode !== 'random';
    if (cfg.mode === 'team') {
      const team = cfg.team.map(toRunMon);
      const count = fixedBag ? 1 : wanted;
      return {
        variants: Array.from({ length: count }, () => ({ player, fights: [withBag({ name: '', team }, opponentBag())] })),
        rules,
      };
    }
    const variants: SimVariant[] = [];
    for (let i = 0; i < wanted; i++) {
      const team = await this.roll(cfg.opponentCount, { ...rulesToNpcOptions(cfg), randomNatures: cfg.randomNatures });
      variants.push({ player, fights: [withBag({ name: '', team }, opponentBag())] });
    }
    return { variants, rules };
  }

  // --- challenges -------------------------------------------------------

  private async challengeVariants(
    setup: SimulationSetup,
    player: RunMon[],
    wanted: number,
  ): Promise<{ variants: SimVariant[]; rules: SimRules; modeKey: string; title: string; stageLabels: string[] }> {
    const ch = setup.challenge;
    if (ch.kind === 'cup') return this.cupVariants(setup, wanted);
    if (ch.kind === 'tournament') return this.tournamentVariants(setup, player, wanted);

    const svc: TrainerRunService = ch.kind === 'gyms' ? this.gymSvc : ch.kind === 'elite-four' ? this.e4Svc : this.mastersSvc;
    const region = this.regions(ch.kind).find((r) => r.id === this.regionId(setup));
    if (!region) throw new SimPlanError('no region');
    const recovery = svc.recoveryRules(ch.options);
    const toFight = (m: RunMember): SimOpponent =>
      withBag({ name: m.name, team: m.team }, ch.options.npcItems && m.bag ? { ...m.bag } : undefined);
    const fights = region.members.map(toFight);
    // Top-Vier champion: one variant per candidate (Kalos: Kalem / Serena and their starters).
    const champions = ch.kind === 'elite-four' && ch.champion ? (region.champions ?? []) : [];
    const variants: SimVariant[] = champions.length
      ? champions.map((c) => ({ player, fights: [...fights, toFight(c)] }))
      : [{ player, fights }];
    const championNames = [...new Set(champions.map((c) => c.name))];
    return {
      variants,
      rules: { recovery, playerBag: runPlayerBag(recovery), maxItemUses: 0 },
      modeKey: `simulator.mode.${ch.kind}`,
      title: region.label,
      stageLabels: [...region.members.map((m) => m.name), ...(championNames.length ? [championNames.join(' / ')] : [])],
    };
  }

  private async cupVariants(
    setup: SimulationSetup,
    wanted: number,
  ): Promise<{ variants: SimVariant[]; rules: SimRules; modeKey: string; title: string; stageLabels: string[] }> {
    const cfg = setup.challenge.cup;
    const ruleset = cfg ? rulesetById(cfg.rulesetId) : undefined;
    if (!cfg || !ruleset) throw new SimPlanError('no cup');
    const dex = await this.roller.dex();
    const own = this.teams.team(setup.playerTeamId)?.pokemon ?? [];
    const entry = ruleset.rollsEntry ? null : cupEntry(ruleset, own, cfg.teamSize, dex);
    if (!ruleset.rollsEntry && !entry) throw new SimPlanError('team not allowed');
    const variants: SimVariant[] = [];
    let labels: string[] = [];
    try {
      for (let i = 0; i < wanted; i++) {
        const [stages, rolledEntry] = await Promise.all([
          this.roller.roll(cfg),
          entry ? Promise.resolve(entry) : this.roller.rollRandomEntry(cfg),
        ]);
        const bagsOn = setup.challenge.options.npcItems;
        variants.push({
          player: rolledEntry.map(toRunMon),
          fights: stages.map((st) => withBag({ name: st.name, team: st.team }, bagsOn && st.bag ? { ...st.bag } : undefined)),
        });
        if (!labels.length) labels = stages.map((st) => {
          const l = stageLabel({ index: stages.indexOf(st), count: stages.length, champion: st.champion });
          return this.lang.t(l.key, l.params);
        });
      }
    } catch {
      throw new SimPlanError('cup roll failed');
    }
    const recovery = applyRunOptions(ruleset.recovery, setup.challenge.options);
    return {
      variants,
      rules: { recovery, playerBag: runPlayerBag(recovery), maxItemUses: 0 },
      modeKey: 'simulator.mode.cup',
      title: this.lang.t(ruleset.nameKey),
      stageLabels: labels,
    };
  }

  /**
   * A knockout tournament: the player's path through the bracket. NPC-vs-NPC
   * matches are decided instantly by team strength (like the tournament
   * mode), so each round's opponent is the NPC who won the other half of the
   * player's sub-bracket. Full heal every round.
   */
  private async tournamentVariants(
    setup: SimulationSetup,
    player: RunMon[],
    wanted: number,
  ): Promise<{ variants: SimVariant[]; rules: SimRules; modeKey: string; title: string; stageLabels: string[] }> {
    const size = setup.challenge.tournamentSize;
    const rounds = tournamentRounds(size);
    const teamSize = Math.max(setup.format === 'doubles' ? 2 : 1, Math.min(6, player.length));
    const variants: SimVariant[] = [];
    for (let v = 0; v < wanted; v++) {
      const npcs: { id: string; team: RunMon[] }[] = [];
      for (let i = 0; i < size - 1; i++) npcs.push({ id: `npc${i}`, team: await this.roll(teamSize, {}) });
      variants.push({ player, fights: tournamentPath(npcs, (t) => this.strength(t)) });
    }
    return {
      variants,
      rules: NO_ITEMS,
      modeKey: 'simulator.mode.tournament',
      title: this.lang.t('simulator.tournamentTitle', { n: size }),
      stageLabels: Array.from({ length: rounds }, (_, r) => this.lang.t(tournamentRoundKey(rounds - r), { n: r + 1 })),
    };
  }

  // --- helpers ------------------------------------------------------------

  /** One rolled NPC team; throws when the pool runs dry. */
  private async roll(size: number, opts: Parameters<NpcTeamService['generate']>[1]): Promise<RunMon[]> {
    const rolled = await this.npcTeam.generate(size, opts);
    if (!rolled.length) throw new SimPlanError('roll failed');
    return rolled.map((p) => npcToRunMon(p, this.gn));
  }

  private strength(team: readonly RunMon[]): number {
    return teamStrength(team, (num) => this.calc.statLine(num));
  }
}

/** i18n key of a tournament round by how many rounds are left (1 = final). */
function tournamentRoundKey(left: number): string {
  return left === 1
    ? 'tournament.round.final'
    : left === 2
      ? 'tournament.round.semi'
      : left === 3
        ? 'tournament.round.quarter'
        : 'tournament.round.generic';
}

/**
 * The opponents the player meets in a bracket of the NPCs plus the player,
 * round by round: every match without the player is decided instantly by
 * team strength; the player's opponent in round r is the winner of the other
 * slot of the player's round-r match.
 */
export function tournamentPath(
  npcs: { id: string; team: RunMon[] }[],
  strengthOf: (team: RunMon[]) => number,
  rng: () => number = Math.random,
): SimOpponent[] {
  const PLAYER = 'player';
  const byId = new Map(npcs.map((n) => [n.id, n] as const));
  const bracket = TournamentBracket.create([PLAYER, ...npcs.map((n) => n.id)], rng);
  const strength = (id: string) => (id === PLAYER ? 0 : strengthOf(byId.get(id)?.team ?? []));
  bracket.resolveAll(strength, rng, new Set([PLAYER]));
  const rounds = bracket.toJSON();
  let index = rounds[0].findIndex((m) => m.a === PLAYER || m.b === PLAYER);
  let side: 'a' | 'b' = rounds[0][index].a === PLAYER ? 'a' : 'b';
  const out: SimOpponent[] = [];
  for (let r = 0; r < rounds.length; r++) {
    const match = rounds[r][index];
    const foeId = side === 'a' ? match.b : match.a;
    const foe = foeId ? byId.get(foeId) : undefined;
    if (foe) out.push({ name: '', team: foe.team });
    side = index % 2 === 0 ? 'a' : 'b';
    index = Math.floor(index / 2);
  }
  return out;
}

/**
 * The cup entry for `team`: the whole team when it fits the size, else the
 * first `size` members that are allowed together (in team order). Null when
 * no such selection exists.
 */
export function cupEntry(ruleset: CupRuleset, team: readonly TeamPokemon[], size: number, dex: CupDex): TeamPokemon[] | null {
  if (team.length < size) return null;
  const eligible = team.filter((m) => !ruleset.monIssues(m, dex).length);
  const pick: TeamPokemon[] = [];
  for (const mon of eligible) {
    if (pick.length >= size) break;
    if (!ruleset.teamIssues([...pick, mon], dex).length) pick.push(mon);
  }
  return pick.length === size && !ruleset.teamIssues(pick, dex).length ? pick : null;
}

/** The player's bag per fight in a run: the standard set when the rules refill it, else none (no shop in a simulation). */
function runPlayerBag(rules: RunRecoveryRules): Record<string, number> | null {
  return rules.itemsAllowed && rules.bag === 'refill' ? { ...STANDARD_START_BAG } : null;
}

function withBag(o: SimOpponent, bag: Record<string, number> | undefined): SimOpponent {
  return bag && Object.keys(bag).length ? { ...o, bag } : o;
}

/** `count` random bag items from the chosen pockets. */
function randomBag(count: number, pockets: BagPocket[]): Record<string, number> {
  const pool = BAG_ITEMS.filter((it) => pockets.includes(it.pocket));
  const bag: Record<string, number> = {};
  for (let i = 0; i < count && pool.length; i++) {
    const id = pool[Math.floor(Math.random() * pool.length)].id;
    bag[id] = (bag[id] ?? 0) + 1;
  }
  return bag;
}

/** A saved team slot as a plain run Pokémon (copies, so the plan never shares state with the team). */
export function toRunMon(p: TeamPokemon | RunMon): RunMon {
  return {
    speciesNum: p.speciesNum,
    speciesId: p.speciesId,
    name: p.name,
    types: [...p.types],
    moves: [...p.moves],
    item: p.item ?? null,
    ...(p.nature ? { nature: p.nature } : {}),
    ...(p.ability ? { ability: p.ability } : {}),
  };
}

function npcToRunMon(p: NpcPokemon, gn: GameNameService): RunMon {
  return {
    speciesNum: p.dexId,
    speciesId: '',
    name: gn.species(p.dexId, p.name),
    types: p.types,
    moves: p.moves.map((m) => m.showdownId),
    item: p.item,
    nature: p.nature,
    ...(p.ability ? { ability: p.ability } : {}),
  };
}

