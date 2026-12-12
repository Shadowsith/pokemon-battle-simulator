import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import {
  CupConfig,
  MAX_STAGES,
  MIN_STAGES,
  clampCupConfig,
  defaultCupConfig,
} from '../../core/cups/cup-config';
import type { CupOptionValue } from '../../core/cups/cup-options';
import { CUP_RULESETS, rulesetById } from '../../core/cups/cup-registry';
import type { CupDex, CupGroup, CupRuleset } from '../../core/cups/cup-ruleset';
import { RandomOpponentRules, defaultOpponentRules } from '../../core/models/custom-battle.model';
import type { TeamPokemon } from '../../core/models/team.model';
import { CupRollError, CupRollerService } from '../../core/services/cup-roller.service';
import { CupRunService } from '../../core/services/cup-run.service';
import { TeamService } from '../../core/services/team.service';
import { DamageCalcService } from '../../core/services/damage-calc.service';
import { GameNameService } from '../../core/services/game-name.service';
import { toBattlePokemon } from '../../core/models/battle-pokemon';
import { movesByIds } from '../battle/battle-defaults';
import { OpponentRulesComponent } from '../../shared/opponent-rules/opponent-rules.component';
import { RunInventoryComponent, type RunItemUse } from '../../shared/run-inventory/run-inventory.component';
import { RunOptionsComponent } from '../../shared/run-options/run-options.component';
import { DEFAULT_RUN_OPTIONS, type RunOptions } from '../../core/models/run-options.model';
import { CupIssueTextService } from './cup-issue-text.service';
import { CupOptionFieldComponent } from './cup-option-field/cup-option-field.component';
import { CupRunViewComponent } from './cup-run-view/cup-run-view.component';
import { CupTeamPickComponent } from './cup-team-pick/cup-team-pick.component';

type View = 'list' | 'config' | 'run';

/**
 * Cups (docs/cups-concept.md): pick a cup, configure it, choose the team when
 * it has more Pokémon than the cup allows, then fight the rolled trainers one
 * after the other.
 */
@Component({
  selector: 'app-cups',
  standalone: true,
  imports: [
    IonContent,
    IonButton,
    IonIcon,
    RouterLink,
    TranslatePipe,
    OpponentRulesComponent,
    CupOptionFieldComponent,
    CupRunViewComponent,
    CupTeamPickComponent,
    RunInventoryComponent,
    RunOptionsComponent,
  ],
  templateUrl: './cups.page.html',
  styleUrl: './cups.page.scss',
})
export class CupsPage {
  private readonly router = inject(Router);
  private readonly roller = inject(CupRollerService);
  private readonly issueText = inject(CupIssueTextService);
  readonly teamService = inject(TeamService);
  readonly cupRun = inject(CupRunService);
  private readonly damageCalc = inject(DamageCalcService);
  private readonly gn = inject(GameNameService);
  /** The options card's toggles, applied when the run starts (phase B). */
  readonly runOptions = signal<RunOptions>({ ...DEFAULT_RUN_OPTIONS });

  readonly minStages = MIN_STAGES;
  readonly maxStages = MAX_STAGES;
  readonly groups: { id: CupGroup; labelKey: string; cups: CupRuleset[] }[] = [
    {
      id: 'main',
      labelKey: 'cups.groups.main',
      cups: CUP_RULESETS.filter((r) => r.group === 'main'),
    },
    {
      id: 'region',
      labelKey: 'cups.groups.region',
      cups: CUP_RULESETS.filter((r) => r.group === 'region'),
    },
  ];

  readonly view = signal<View>(this.cupRun.run() ? 'run' : 'list');
  readonly config = signal<CupConfig | null>(null);
  readonly dex = signal<CupDex | null>(null);
  /** True while the NPC teams are being rolled. */
  readonly starting = signal(false);
  /** The team selection sheet is open. */
  readonly picking = signal(false);
  readonly rollFailed = signal(false);

  readonly ruleset = computed(() => {
    const c = this.config();
    return c ? rulesetById(c.rulesetId) : undefined;
  });

  readonly team = computed<TeamPokemon[]>(() => this.teamService.activeTeam()?.pokemon ?? []);
  /**
   * The player's entry is rolled under the cup's rules instead of picked from
   * the active team: the cup hands out teams (Random Cup) or the active team
   * is an unedited Zufallsteam.
   */
  readonly rollsEntry = computed(
    () => !!this.ruleset()?.rollsEntry || this.teamService.activeIsRandom()
  );
  readonly canDouble = computed(() => this.rollsEntry() || this.team().length >= 2);

  /** The part of the config the shared opponent-rules controls edit. */
  readonly basics = computed<RandomOpponentRules>(() => {
    const c = this.config();
    return {
      ...defaultOpponentRules(),
      format: c?.format ?? 'singles',
      opponentCount: c?.teamSize ?? 6,
      background: c?.background ?? 'random',
    };
  });

  /** Why the active team can't enter the configured cup (empty = it can). */
  readonly blockers = computed<string[]>(() => {
    const c = this.config();
    const r = this.ruleset();
    const dex = this.dex();
    const team = this.team();
    if (!c || !r || !dex || this.rollsEntry() || !this.teamService.activeReady()) return [];
    if (team.length < c.teamSize) return [this.tooFewText(team.length, c.teamSize)];
    if (r.hasValidSelection(team, c.teamSize, dex)) return [];
    const lines = this.issueText.lines(team.flatMap((m) => r.monIssues(m, dex)));
    return lines.length ? lines : this.issueText.lines(r.teamIssues(team, dex));
  });

  readonly canStart = computed(
    () =>
      (this.rollsEntry() || this.teamService.activeReady()) &&
      !!this.dex() &&
      !!this.config() &&
      !this.blockers().length &&
      !this.starting()
  );

  constructor() {
    void this.roller.dex().then((d) => this.dex.set(d));
  }

  /** Whether any member of the active team may enter (lock hint on the cup card). */
  hasEligible(r: CupRuleset): boolean {
    const dex = this.dex();
    return !dex || this.teamService.activeIsRandom() || r.hasValidSelection(this.team(), 1, dex);
  }

  // --- list / config ------------------------------------------------

  openCup(r: CupRuleset): void {
    const keep = this.config();
    // First cup looked at: as many Pokémon as the active team has (at most 6).
    // A rolled team (Random Cup, Zufallsteam) is not bound to the active team's size.
    const rolled = r.rollsEntry || this.teamService.activeIsRandom();
    const size = rolled ? 6 : Math.max(1, Math.min(6, this.team().length));
    const base = { ...defaultCupConfig(r), teamSize: size };
    // Common settings carry over from the last cup looked at.
    this.config.set(
      clampCupConfig(keep ? { ...keep, rulesetId: r.id, options: base.options } : base, r)
    );
    this.rollFailed.set(false);
    this.view.set('config');
  }

  backToList(): void {
    this.view.set('list');
  }

  setBasics(rules: RandomOpponentRules): void {
    this.patch({
      format: rules.format,
      teamSize: rules.opponentCount,
      background: rules.background,
    });
  }

  stepStages(delta: number): void {
    const c = this.config();
    if (c) this.patch({ stageCount: c.stageCount + delta });
  }

  setChampion(on: boolean): void {
    this.patch({ champion: on });
  }

  setOption(key: string, value: CupOptionValue): void {
    const c = this.config();
    if (c) this.patch({ options: { ...c.options, [key]: value } });
  }

  private patch(change: Partial<CupConfig>): void {
    const c = this.config();
    const r = this.ruleset();
    if (c && r) this.config.set(clampCupConfig({ ...c, ...change }, r));
  }

  /** Larger team: pick the members first; otherwise the whole team enters. */
  start(): void {
    const c = this.config();
    if (!c || !this.canStart()) return;
    if (this.rollsEntry()) void this.begin(null);
    else if (this.team().length > c.teamSize) this.picking.set(true);
    else void this.begin(this.team());
  }

  onPicked(entry: TeamPokemon[]): void {
    this.picking.set(false);
    void this.begin(entry);
  }

  /** `entry` null: the player's team is rolled under the cup's rules (Random Cup, Zufallsteam). */
  private async begin(entry: TeamPokemon[] | null): Promise<void> {
    const c = this.config();
    if (!c) return;
    this.starting.set(true);
    this.rollFailed.set(false);
    try {
      const [stages, team] = await Promise.all([
        this.roller.roll(c),
        entry ?? this.roller.rollRandomEntry(c),
      ]);
      this.cupRun.startRun(c, stages, team, this.runOptions(), !entry);
      this.view.set('run');
    } catch (e) {
      if (!(e instanceof CupRollError)) throw e;
      this.rollFailed.set(true);
    } finally {
      this.starting.set(false);
    }
  }

  // --- run ----------------------------------------------------------

  runNameKey(): string {
    return this.cupRun.ruleset()?.nameKey ?? 'cups.title';
  }

  startFight(): void {
    const stage = this.cupRun.currentMember();
    if (!stage) return;
    this.cupRun.setPending(stage);
    void this.router.navigateByUrl('/battle');
  }

  // --- phase B inventory (shop / out-of-battle bag) -------------------

  /** The cup's entry team as fresh battle Pokémon (the run's fixed party). */
  readonly partyBattle = computed(() => {
    const team = this.cupRun.entryTeam() ?? this.teamService.activeTeam()?.pokemon ?? [];
    return team.map((m) =>
      toBattlePokemon(m, (d) => this.damageCalc.hpStat(d), (n, f) => this.gn.species(n, f))
    );
  });

  readonly partyMovesets = computed(() => {
    const team = this.cupRun.entryTeam() ?? this.teamService.activeTeam()?.pokemon ?? [];
    return team.map((m) => movesByIds(m.moves, (id, f) => this.gn.move(id, f)));
  });

  /** Use a bag item on the carried team outside battle (concept 8.3). */
  onUseItem(u: RunItemUse): void {
    this.cupRun.useItemOutOfBattle(
      u.itemId,
      u.slot,
      u.moveId,
      this.partyBattle(),
      this.partyMovesets(),
      (m) => this.damageCalc.maxPp(m),
    );
  }

  /**
   * Same cup, same settings and the same team again, with freshly rolled
   * trainers. A rolled entry (Random Cup, Zufallsteam) is rolled anew.
   */
  async again(): Promise<void> {
    const r = this.cupRun.run();
    if (!r || this.starting()) return;
    this.config.set(r.config);
    this.starting.set(true);
    try {
      const rolled = !!r.rolledEntry || !!rulesetById(r.config.rulesetId)?.rollsEntry;
      const [stages, entry] = await Promise.all([
        this.roller.roll(r.config),
        rolled ? this.roller.rollRandomEntry(r.config) : r.entry,
      ]);
      this.cupRun.startRun(r.config, stages, entry, r.options, rolled);
    } catch (e) {
      if (!(e instanceof CupRollError)) throw e;
    } finally {
      this.starting.set(false);
    }
  }

  forfeit(): void {
    this.cupRun.reset();
    this.view.set('list');
  }

  otherCup(): void {
    this.cupRun.reset();
    this.view.set('list');
  }

  toMenu(): void {
    void this.router.navigateByUrl('/start');
  }

  private tooFewText(have: number, need: number): string {
    return this.issueText.textWith('cups.tooFew', { have, need });
  }
}
