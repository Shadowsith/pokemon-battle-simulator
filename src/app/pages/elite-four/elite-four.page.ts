import { Component, computed, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import { typeColor } from '../../core/models/pokemon.model';
import { ELITE_FOUR_REGIONS } from '../../core/models/elite-four.model';
import { GYM_REGIONS } from '../../core/models/gym-leader.model';
import { MASTERS_EIGHT_REGION } from '../../core/models/masters-eight/masters-eight.model';
import type { MasterMember } from '../../core/models/masters-eight/masters-eight.model';
import type { GymLeader, RunMember, RunRegion } from '../../core/models/trainer-run.model';
import { EliteFourRunService } from '../../core/services/elite-four-run.service';
import { GymRunService } from '../../core/services/gym-run.service';
import { MastersEightRunService } from '../../core/services/masters-eight-run.service';
import { LanguageService } from '../../core/services/language.service';
import { TrainerRunService } from '../../core/services/trainer-run.service';
import { TeamService } from '../../core/services/team.service';
import { DamageCalcService } from '../../core/services/damage-calc.service';
import { GameNameService } from '../../core/services/game-name.service';
import type { BattleFormat } from '../../core/battle/battle-format';
import { toBattlePokemon } from '../../core/models/battle-pokemon';
import { movesByIds } from '../battle/battle-defaults';
import { TrainerImageDirective } from '../../shared/trainer-image/trainer-image.directive';
import { RunInventoryComponent, type RunItemUse } from '../../shared/run-inventory/run-inventory.component';
import { RunOptionsComponent } from '../../shared/run-options/run-options.component';
import { DEFAULT_RUN_OPTIONS, type RunOptions } from '../../core/models/run-options.model';

type MemberState = 'beaten' | 'next' | 'lost' | 'upcoming';
type ChallengeKind = 'elite-four' | 'gyms' | 'masters';

/** Per-kind differences of the shared run page: the service and its regions. */
interface ChallengeKindConfig {
  service: TrainerRunService;
  regions: RunRegion[];
}

@Component({
  selector: 'app-elite-four',
  standalone: true,
  imports: [
    TrainerImageDirective,
    IonContent,
    IonButton,
    IonIcon,
    RouterLink,
    TranslatePipe,
    RunInventoryComponent,
    RunOptionsComponent,
  ],
  templateUrl: './elite-four.page.html',
  styleUrl: './elite-four.page.scss',
})
export class EliteFourPage {
  private readonly router = inject(Router);
  readonly teamService = inject(TeamService);
  private readonly damageCalc = inject(DamageCalcService);
  private readonly gn = inject(GameNameService);

  /** Which run mode this page drives: route data `challenge` ('elite-four' | 'gyms' | 'masters'). */
  private readonly wired = kindConfig(inject(ActivatedRoute).snapshot.data['challenge']);
  readonly kind: ChallengeKind = this.wired.kind;
  private readonly cfg: ChallengeKindConfig = this.wired.cfg;
  /** The run service of this mode (Top-Vier, Arenaleiter or Masters 8). */
  readonly e4 = this.cfg.service;
  /** Translation key prefix for this mode's texts ("eliteFour.modes.<kind>"). */
  readonly modeKey = `eliteFour.modes.${this.kind}`;

  readonly typeColor = typeColor;
  readonly regions: RunRegion[] = this.cfg.regions;

  readonly view = signal<'config' | 'run'>(this.e4.run() ? 'run' : 'config');
  readonly selectedRegionId = signal<string>(this.regions[0]?.id ?? 'kanto');
  readonly selectedFormat = signal<BattleFormat>('singles');
  /** The options card's toggles, applied when the run starts (phase B). */
  readonly runOptions = signal<RunOptions>({ ...DEFAULT_RUN_OPTIONS });
  /** Doubles needs at least two Pokémon in the player's active team. */
  readonly canDouble = computed(() => (this.teamService.activeTeam()?.pokemon.length ?? 0) >= 2);
  /** Masters 8: date of the first full win (completion mark on the start view). */
  readonly wonAt: Signal<string | null> =
    this.kind === 'masters' ? inject(MastersEightRunService).wonAt : signal(null);

  readonly run = this.e4.run;
  readonly runRegion = this.e4.region;
  readonly nextMember = this.e4.currentMember;

  readonly selectedRegion = computed(() => this.findRegion(this.selectedRegionId()));

  /** Config: also fight the region's champion as the final trainer. */
  readonly withChampion = signal(false);
  /** Whether the selected region offers a champion fight. */
  readonly hasChampion = computed(() => !!this.selectedRegion()?.champions?.length);
  /** The champions to preview: one per trainer name (Kalos rolls Kalem / Serena). */
  readonly championPreview = computed<RunMember[]>(() => {
    const seen = new Set<string>();
    return (this.selectedRegion()?.champions ?? []).filter((c) => !seen.has(c.name) && !!seen.add(c.name));
  });

  /** Member rows for the run list, each with its progress state. */
  readonly memberRows = computed<
    { member: RunMember; state: MemberState; badge: GymLeader | null }[]
  >(() => {
    const r = this.run();
    if (!r) return [];
    return this.e4.runMembers().map((member, i) => {
      let state: MemberState;
      if (r.status === 'won') state = 'beaten';
      else if (r.status === 'lost')
        state = i < r.index ? 'beaten' : i === r.index ? 'lost' : 'upcoming';
      else state = i < r.index ? 'beaten' : i === r.index ? 'next' : 'upcoming';
      return { member, state, badge: asGymLeader(member) };
    });
  });

  /** Gym mode: badges earned so far / total. */
  readonly badgeCount = computed(() => {
    const rows = this.memberRows();
    if (!rows.some((r) => r.badge)) return null;
    return {
      earned: rows.filter((r) => r.badge && r.state === 'beaten').length,
      total: rows.filter((r) => r.badge).length,
    };
  });

  private findRegion(id: string): RunRegion | undefined {
    return this.regions.find((r) => r.id === id);
  }

  /** The World Coronation rank of a Masters member; null in the other modes. */
  rankOf(member: RunMember): number | null {
    return typeof (member as MasterMember).rank === 'number' ? (member as MasterMember).rank : null;
  }

  /** Params for the mode hint text (`{n}` = members of the selected region). */
  readonly hintParams = computed(() => ({ n: this.selectedRegion()?.members.length ?? 8 }));

  /** Params for the mode "won" text (`{region}` = label of the run's region). */
  readonly wonParams = computed(() => ({ region: this.runRegion()?.label ?? '' }));

  // --- phase B inventory (shop / out-of-battle bag) ------------------

  /** The team that would enter the next fight, as fresh battle Pokémon. */
  readonly partyBattle = computed(() => {
    const team = this.e4.entryTeam() ?? this.teamService.activeTeam()?.pokemon ?? [];
    return team.map((m) =>
      toBattlePokemon(m, (d) => this.damageCalc.hpStat(d), (n, f) => this.gn.species(n, f))
    );
  });

  readonly partyMovesets = computed(() => {
    const team = this.e4.entryTeam() ?? this.teamService.activeTeam()?.pokemon ?? [];
    return team.map((m) => movesByIds(m.moves, (id, f) => this.gn.move(id, f)));
  });

  /** Use a bag item on the carried team outside battle (concept 8.3). */
  onUseItem(u: RunItemUse): void {
    this.e4.useItemOutOfBattle(
      u.itemId,
      u.slot,
      u.moveId,
      this.partyBattle(),
      this.partyMovesets(),
      (m) => this.damageCalc.maxPp(m),
    );
  }

  // --- config ------------------------------------------------------

  pickRegion(id: string): void {
    const r = this.findRegion(id);
    if (r?.available) this.selectedRegionId.set(id);
  }

  setFormat(format: BattleFormat): void {
    if (format === 'doubles' && !this.canDouble()) return;
    this.selectedFormat.set(format);
  }

  startRun(): void {
    if (!this.teamService.activeReady() || !this.selectedRegion()?.available) return;
    const format = this.selectedFormat() === 'doubles' && this.canDouble() ? 'doubles' : 'singles';
    this.e4.start(this.selectedRegionId(), format, this.runOptions(), this.withChampion() && this.hasChampion());
    this.view.set('run');
  }

  // --- run --------------------------------------------------------

  startNextFight(): void {
    const m = this.nextMember();
    if (!m) return;
    this.e4.setPending(m);
    void this.router.navigateByUrl('/battle');
  }

  restartRun(): void {
    this.e4.start(
      this.run()?.regionId ?? this.selectedRegionId(),
      this.run()?.format ?? this.selectedFormat(),
      this.run()?.options ?? this.runOptions(),
      this.run()?.champion != null,
    );
  }

  newRun(): void {
    this.e4.reset();
    this.view.set('config');
  }

  toMenu(): void {
    void this.router.navigateByUrl('/start');
  }
}

const kinds: Record<ChallengeKind, () => ChallengeKindConfig> = {
  'elite-four': () => ({ service: inject(EliteFourRunService), regions: ELITE_FOUR_REGIONS }),
  gyms: () => ({ service: inject(GymRunService), regions: GYM_REGIONS }),
  masters: () => ({ service: inject(MastersEightRunService), regions: [MASTERS_EIGHT_REGION] }),
};

/** The kind and its config for a route's `challenge` data; unknown data = Top-Vier. */
function kindConfig(challenge: unknown): { kind: ChallengeKind; cfg: ChallengeKindConfig } {
  const kind = (typeof challenge === 'string' && challenge in kinds ? challenge : 'elite-four') as ChallengeKind;
  return { kind, cfg: kinds[kind]() };
}

/** The gym leader whose badge this row shows; null for Top-Vier members and shared-badge partners. */
function asGymLeader(member: RunMember): GymLeader | null {
  return 'badge' in member && !(member as GymLeader).sharedBadge ? (member as GymLeader) : null;
}
