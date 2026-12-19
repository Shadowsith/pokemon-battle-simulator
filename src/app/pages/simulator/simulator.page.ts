import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import type { BattleFormat } from '../../core/battle/battle-format';
import { CUP_RULESETS, rulesetById } from '../../core/cups/cup-registry';
import { MAX_STAGES, MIN_STAGES, clampCupConfig, defaultCupConfig, type CupConfig } from '../../core/cups/cup-config';
import type { CupDex } from '../../core/cups/cup-ruleset';
import type { CupOptionValue } from '../../core/cups/cup-options';
import { MAX_TEAM_SIZE } from '../../core/models/team.model';
import { frontSpritePath } from '../../core/models/pokemon.model';
import {
  clampConfig,
  sanitizeConfig,
  type CustomBattleConfig,
} from '../../core/models/custom-battle.model';
import { TOURNAMENT_SIZES, type TournamentSize } from '../../core/models/tournament.model';
import type { RunOptions } from '../../core/models/run-options.model';
import {
  SIM_CHALLENGE_KINDS,
  clampRandomTeams,
  clampRuns,
  defaultSimulationSetup,
  type SimChallengeKind,
  type SimOpponentSource,
  type SimulationSetup,
} from '../../core/simulator/simulation-setup';
import { SIM_MAX_RUNS } from '../../core/simulator/simulation.model';
import type { SavedSimulation } from '../../core/simulator/simulation-file';
import { rate } from '../../core/simulator/simulation-stats';
import { CustomBattleService } from '../../core/services/custom-battle.service';
import { LanguageService } from '../../core/services/language.service';
import { SimPlanError, SimulationPlannerService, type SimProblem } from '../../core/services/simulation-planner.service';
import { SimulationService } from '../../core/services/simulation.service';
import { GameNameService } from '../../core/services/game-name.service';
import { SimulationStoreService } from '../../core/services/simulation-store.service';
import { TeamService } from '../../core/services/team.service';
import { CustomBattleEditorComponent } from '../../shared/custom-battle-editor/custom-battle-editor.component';
import { RunOptionsComponent } from '../../shared/run-options/run-options.component';
import { CupIssueTextService } from '../cups/cup-issue-text.service';
import { CupOptionFieldComponent } from '../cups/cup-option-field/cup-option-field.component';
import { SimulationReportComponent } from './simulation-report/simulation-report.component';

const SETUP_KEY = 'pbs.simulatorSetup';

/**
 * The simulator (docs/simulator-concept.md): the player's team against a
 * saved team, a Custom Battle configuration or a whole challenge, played
 * 1..10 000 times by the NPC AI in web workers; the result is a report with
 * charts that can be stored, exported and imported.
 */
@Component({
  selector: 'app-simulator',
  standalone: true,
  imports: [
    IonContent,
    IonButton,
    IonIcon,
    RouterLink,
    TranslatePipe,
    RunOptionsComponent,
    CustomBattleEditorComponent,
    CupOptionFieldComponent,
    SimulationReportComponent,
  ],
  templateUrl: './simulator.page.html',
  styleUrl: './simulator.page.scss',
})
export class SimulatorPage {
  readonly teamService = inject(TeamService);
  readonly presets = inject(CustomBattleService);
  readonly planner = inject(SimulationPlannerService);
  readonly sim = inject(SimulationService);
  readonly store = inject(SimulationStoreService);
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);
  private readonly issueText = inject(CupIssueTextService);

  readonly sources: SimOpponentSource[] = ['team', 'preset', 'custom', 'challenge'];
  readonly kinds = SIM_CHALLENGE_KINDS;
  readonly cupRulesets = CUP_RULESETS;
  readonly tournamentSizes = TOURNAMENT_SIZES;
  readonly runPresets = [100, 1000, SIM_MAX_RUNS];
  readonly maxRuns = SIM_MAX_RUNS;
  readonly minStages = MIN_STAGES;
  readonly maxStages = MAX_STAGES;

  readonly spritePath = frontSpritePath;

  readonly setup = signal<SimulationSetup>(this.initialSetup());
  readonly dex = signal<CupDex | null>(null);
  /** Rolling the opponents before the workers start. */
  readonly preparing = signal(false);
  readonly prepareFailed = signal(false);
  readonly saveName = signal('');
  readonly savedId = signal<string | null>(null);
  readonly importFailed = signal(false);

  readonly playerTeam = computed(() => this.teamService.team(this.setup().playerTeamId));
  /** Doubles needs at least two Pokémon in the player's team. */
  readonly canDouble = computed(() => (this.playerTeam()?.pokemon.length ?? 0) >= 2);
  readonly format = computed<BattleFormat>(() => this.planner.formatOf(this.setup()));
  readonly regions = computed(() => {
    const kind = this.setup().challenge.kind;
    return kind === 'gyms' || kind === 'elite-four' ? this.planner.regions(kind) : [];
  });
  readonly cupRuleset = computed(() => {
    const id = this.setup().challenge.cup?.rulesetId;
    return id ? rulesetById(id) : undefined;
  });
  /** The format segment is shown unless a preset or a ruleset pins it. */
  readonly formatEditable = computed(() => {
    const s = this.setup();
    // A preset and the editor bring their own format.
    if (s.source === 'preset' || s.source === 'custom') return false;
    return !(s.source === 'challenge' && s.challenge.kind === 'cup' && this.cupRuleset()?.fixed.format);
  });
  readonly usesRunOptions = computed(() => {
    const s = this.setup();
    return s.source === 'challenge' && s.challenge.kind !== 'tournament';
  });

  readonly problems = computed<SimProblem[]>(() => this.planner.problems(this.setup(), this.dex()));
  readonly problemLines = computed(() => {
    this.lang.current();
    return [
      ...new Set(
        this.problems().map((p) => ('issue' in p ? this.issueText.text(p.issue) : this.lang.t(p.key, p.params))),
      ),
    ];
  });
  readonly canStart = computed(() => !this.problems().length && !this.preparing() && !this.sim.running());

  /** The result on screen: the running / finished simulation of the service. */
  readonly result = this.sim.result;
  readonly liveWinRate = computed(() => {
    const s = this.sim.stats();
    return s ? rate(s.wins, s.runs) : 0;
  });
  /** Estimated seconds left while running. */
  readonly eta = computed(() => {
    const done = this.sim.done();
    const left = this.sim.total() - done;
    if (!done || left <= 0) return null;
    return Math.ceil(((this.sim.elapsedMs() / done) * left) / 1000);
  });

  constructor() {
    void this.planner.cupDex().then((d) => this.dex.set(d));
    const r = this.result();
    if (r) this.saveName.set(r.name);
  }

  // --- setup ---------------------------------------------------------------

  private initialSetup(): SimulationSetup {
    const teams = this.teamService.teams();
    const active = this.teamService.activeTeam()?.id ?? teams[0]?.id ?? '';
    const base = defaultSimulationSetup(active);
    base.opponentTeamId = teams.find((t) => t.id !== active)?.id ?? active;
    base.presetId = this.presets.saved()[0]?.id ?? '';
    try {
      const raw = localStorage.getItem(SETUP_KEY);
      if (!raw) return base;
      const stored = JSON.parse(raw) as Partial<SimulationSetup>;
      const merged: SimulationSetup = {
        ...base,
        ...stored,
        custom: sanitizeConfig(stored.custom),
        challenge: { ...base.challenge, ...(stored.challenge ?? {}) },
        runs: clampRuns(stored.runs ?? base.runs),
      };
      merged.randomTeams = clampRandomTeams(merged.randomTeams, merged.runs);
      if (!this.teamService.team(merged.playerTeamId)) merged.playerTeamId = base.playerTeamId;
      if (!this.teamService.team(merged.opponentTeamId)) merged.opponentTeamId = base.opponentTeamId;
      if (!this.presets.get(merged.presetId)) merged.presetId = base.presetId;
      const cup = merged.challenge.cup;
      const ruleset = cup ? rulesetById(cup.rulesetId) : undefined;
      merged.challenge.cup = cup && ruleset ? clampCupConfig(cup, ruleset) : null;
      return merged;
    } catch {
      return base;
    }
  }

  private patch(change: Partial<SimulationSetup>): void {
    this.setup.update((s) => ({ ...s, ...change }));
  }

  private patchChallenge(change: Partial<SimulationSetup['challenge']>): void {
    this.setup.update((s) => ({ ...s, challenge: { ...s.challenge, ...change } }));
  }

  setPlayerTeam(id: string): void {
    this.patch({ playerTeamId: id });
    this.resizeCup();
  }

  setSource(source: SimOpponentSource): void {
    this.patch({ source });
  }

  setFormat(format: BattleFormat): void {
    if (this.setup().source === 'challenge' && this.setup().challenge.kind === 'cup') {
      this.patchCup({ format });
      return;
    }
    this.patch({ format });
  }

  setOpponentTeam(id: string): void {
    this.patch({ opponentTeamId: id });
  }

  setPreset(id: string): void {
    this.patch({ presetId: id });
  }

  /** Species name of a team slot in the active UI language (stored name is German). */
  monName(mon: { speciesNum: number; name: string }): string {
    return this.gn.species(mon.speciesNum, mon.name);
  }

  /** Opponents built right here (Custom Battle editor). */
  setCustomConfig(custom: CustomBattleConfig): void {
    this.patch({ custom: clampConfig(custom) });
  }

  setKind(kind: SimChallengeKind): void {
    this.patchChallenge({ kind });
    if (kind === 'gyms' || kind === 'elite-four') {
      const regions = this.planner.regions(kind);
      if (!regions.some((r) => r.id === this.setup().challenge.regionId)) {
        this.patchChallenge({ regionId: regions[0]?.id ?? '' });
      }
    }
    if (kind === 'cup' && !this.setup().challenge.cup) this.setCupRuleset(CUP_RULESETS[0].id);
  }

  setRegion(id: string): void {
    this.patchChallenge({ regionId: id });
  }

  /** Top-Vier: whether the selected region has a champion to add. */
  readonly hasChampion = computed(() => {
    const ch = this.setup().challenge;
    return ch.kind === 'elite-four' && !!this.regions().find((r) => r.id === ch.regionId)?.champions?.length;
  });

  setChampion(on: boolean): void {
    this.patchChallenge({ champion: on });
  }

  setRunOptions(options: RunOptions): void {
    this.patchChallenge({ options });
  }

  setTournamentSize(size: TournamentSize): void {
    this.patchChallenge({ tournamentSize: size });
  }

  setCupRuleset(id: string): void {
    const ruleset = rulesetById(id);
    if (!ruleset) return;
    const prev = this.setup().challenge.cup;
    const fresh = defaultCupConfig(ruleset);
    const cfg: CupConfig = prev
      ? { ...prev, rulesetId: ruleset.id, options: fresh.options }
      : { ...fresh, teamSize: this.ownTeamSize(ruleset.rollsEntry) };
    this.patchChallenge({ cup: clampCupConfig(cfg, ruleset) });
  }

  stepCupTeamSize(delta: number): void {
    const c = this.setup().challenge.cup;
    if (c) this.patchCup({ teamSize: c.teamSize + delta });
  }

  stepCupStages(delta: number): void {
    const c = this.setup().challenge.cup;
    if (c) this.patchCup({ stageCount: c.stageCount + delta });
  }

  setCupChampion(on: boolean): void {
    this.patchCup({ champion: on });
  }

  setCupOption(key: string, value: CupOptionValue): void {
    const c = this.setup().challenge.cup;
    if (c) this.patchCup({ options: { ...c.options, [key]: value } });
  }

  private patchCup(change: Partial<CupConfig>): void {
    const c = this.setup().challenge.cup;
    const r = this.cupRuleset();
    if (c && r) this.patchChallenge({ cup: clampCupConfig({ ...c, ...change }, r) });
  }

  /** A new player team: the cup's team size follows it (at most 6). */
  private resizeCup(): void {
    const r = this.cupRuleset();
    if (r && !r.rollsEntry) this.patchCup({ teamSize: this.ownTeamSize(false) });
  }

  private ownTeamSize(rolled: boolean): number {
    return rolled ? MAX_TEAM_SIZE : Math.max(1, Math.min(MAX_TEAM_SIZE, this.playerTeam()?.pokemon.length ?? 1));
  }

  setRuns(value: unknown): void {
    const runs = clampRuns(value);
    this.patch({ runs, randomTeams: clampRandomTeams(this.setup().randomTeams, runs) });
  }

  /** Number of different random teams for 'custom' opponents (0 = new team every run). */
  setRandomTeams(value: unknown): void {
    this.patch({ randomTeams: clampRandomTeams(value, this.setup().runs) });
  }

  // --- run -----------------------------------------------------------------

  async start(): Promise<void> {
    if (!this.canStart()) return;
    const setup = this.setup();
    try {
      localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
    } catch {
      /* storage unavailable: the setup is just not remembered */
    }
    this.preparing.set(true);
    this.prepareFailed.set(false);
    this.savedId.set(null);
    try {
      const seed = `sim-${Date.now().toString(36)}`;
      const { plan, summary } = await this.planner.prepare(setup, seed);
      this.preparing.set(false);
      await this.sim.start(plan, summary);
      const r = this.result();
      if (r) this.saveName.set(r.name);
    } catch (e) {
      if (!(e instanceof SimPlanError)) throw e;
      this.prepareFailed.set(true);
    } finally {
      this.preparing.set(false);
    }
  }

  cancel(): void {
    this.sim.cancel();
    const r = this.result();
    if (r) this.saveName.set(r.name);
  }

  // --- store / files ---------------------------------------------------------

  save(): void {
    const r = this.result();
    if (!r) return;
    const stored = this.store.save(r, this.saveName());
    this.sim.show(stored);
    this.savedId.set(stored.id);
  }

  load(id: string): void {
    const s = this.store.get(id);
    if (!s) return;
    this.sim.show(s);
    this.saveName.set(s.name);
    this.savedId.set(s.id);
  }

  remove(id: string): void {
    this.store.remove(id);
    if (this.savedId() === id) this.savedId.set(null);
  }

  close(): void {
    this.sim.show(null);
    this.savedId.set(null);
  }

  exportResult(): void {
    const r = this.result();
    if (r) void this.store.export({ ...r, name: this.saveName().trim() || r.name });
  }

  async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const sim: SavedSimulation | null = await this.store.import(file);
    this.importFailed.set(!sim);
    if (!sim) return;
    this.sim.show(sim);
    this.saveName.set(sim.name);
    this.savedId.set(this.store.get(sim.id) ? sim.id : null);
  }

  isSaved(): boolean {
    const r = this.result();
    return !!r && this.savedId() === r.id && !!this.store.get(r.id);
  }

  formatDate(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleString(this.lang.current());
  }

  pct(v: number): string {
    return `${(v * 100).toFixed(1)} %`;
  }
}
