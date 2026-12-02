import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent, IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import { typeColor } from '../../core/models/pokemon.model';
import { ELITE_FOUR_REGIONS } from '../../core/models/elite-four.model';
import { GYM_REGIONS } from '../../core/models/gym-leader.model';
import type { GymLeader, RunMember, RunRegion } from '../../core/models/trainer-run.model';
import { EliteFourRunService } from '../../core/services/elite-four-run.service';
import { GymRunService } from '../../core/services/gym-run.service';
import { LanguageService } from '../../core/services/language.service';
import { TrainerRunService } from '../../core/services/trainer-run.service';
import { TeamService } from '../../core/services/team.service';
import type { BattleFormat } from '../../core/battle/battle-format';
import { TrainerImageService } from '../../core/services/trainer-image.service';

type MemberState = 'beaten' | 'next' | 'lost' | 'upcoming';
type ChallengeKind = 'elite-four' | 'gyms';

@Component({
  selector: 'app-elite-four',
  standalone: true,
  imports: [IonContent, IonButton, IonIcon, RouterLink, TranslatePipe],
  templateUrl: './elite-four.page.html',
  styleUrl: './elite-four.page.scss',
})
export class EliteFourPage {
  private readonly router = inject(Router);
  readonly teamService = inject(TeamService);

  /** Which run mode this page drives: route data `challenge` ('elite-four' | 'gyms'). */
  readonly kind: ChallengeKind =
    inject(ActivatedRoute).snapshot.data['challenge'] === 'gyms' ? 'gyms' : 'elite-four';
  private readonly e4: TrainerRunService =
    this.kind === 'gyms' ? inject(GymRunService) : inject(EliteFourRunService);
  /** Translation key prefix for this mode's texts ("eliteFour.modes.<kind>"). */
  readonly modeKey = `eliteFour.modes.${this.kind}`;

  private readonly trainerImages = inject(TrainerImageService);
  readonly avatarPath = (id: string): string => this.trainerImages.path(id);
  readonly typeColor = typeColor;
  readonly regions: RunRegion[] = this.kind === 'gyms' ? GYM_REGIONS : ELITE_FOUR_REGIONS;

  readonly view = signal<'config' | 'run'>(this.e4.run() ? 'run' : 'config');
  readonly selectedRegionId = signal<string>('kanto');
  readonly selectedFormat = signal<BattleFormat>('singles');
  /** Doubles needs at least two Pokémon in the player's active team. */
  readonly canDouble = computed(() => (this.teamService.activeTeam()?.pokemon.length ?? 0) >= 2);

  readonly run = this.e4.run;
  readonly runRegion = this.e4.region;
  readonly nextMember = this.e4.currentMember;

  readonly selectedRegion = computed(() => this.findRegion(this.selectedRegionId()));

  /** Member rows for the run list, each with its progress state. */
  readonly memberRows = computed<
    { member: RunMember; state: MemberState; badge: GymLeader | null }[]
  >(() => {
    const r = this.run();
    const region = this.runRegion();
    if (!r || !region) return [];
    return region.members.map((member, i) => {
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

  /** Params for the mode hint text (`{n}` = members of the selected region). */
  readonly hintParams = computed(() => ({ n: this.selectedRegion()?.members.length ?? 8 }));

  /** Params for the mode "won" text (`{region}` = label of the run's region). */
  readonly wonParams = computed(() => ({ region: this.runRegion()?.label ?? '' }));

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
    this.e4.start(this.selectedRegionId(), format);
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
    );
  }

  newRun(): void {
    this.e4.reset();
    this.view.set('config');
  }

  toMenu(): void {
    void this.router.navigateByUrl('/team-select');
  }
}

/** The gym leader whose badge this row shows; null for Top-Vier members and shared-badge partners. */
function asGymLeader(member: RunMember): GymLeader | null {
  return 'badge' in member && !(member as GymLeader).sharedBadge ? (member as GymLeader) : null;
}
