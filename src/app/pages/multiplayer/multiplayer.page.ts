import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonSelect, IonSelectOption, NavController } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { BattleFormat } from '../../core/battle/battle-format';
import { CoopChallenge, CoopRunChoice } from '../../core/battle/engine/events';
import { coopRunRegions } from '../../core/multiplayer/coop-run';
import { frontSpritePath } from '../../core/models/pokemon.model';
import { LanguageService } from '../../core/services/language.service';
import { ItemIconComponent } from '../../shared/item-icon/item-icon.component';
import { SessionService } from '../../core/multiplayer/session.service';
import { SessionInfo } from '../../core/multiplayer/transport';
import { TrainerImageDirective } from '../../shared/trainer-image/trainer-image.directive';

/**
 * Multiplayer entry page (docs/multiplayer-concept.md, section "UI"):
 * host / join over the local network, then the lobby with seats, team
 * previews and ready states. Once the host starts, both devices move on to
 * the battle page, which takes the battle from the session.
 */
@Component({
  selector: 'app-multiplayer',
  standalone: true,
  imports: [TrainerImageDirective, IonContent, IonButton, IonSelect, IonSelectOption, ItemIconComponent, TranslatePipe],
  templateUrl: './multiplayer.page.html',
  styleUrl: './multiplayer.page.scss',
})
export class MultiplayerPage implements OnInit {
  private readonly router = inject(Router);
  private readonly nav = inject(NavController);
  private readonly lang = inject(LanguageService);
  readonly session = inject(SessionService);

  readonly spritePath = frontSpritePath;
  readonly format = signal<BattleFormat>('singles');
  /** PvP 1 vs 1, or coop: both players together against an NPC / through a run (doubles, 3 Pokémon each). */
  readonly mode = signal<'pvp-1v1' | 'coop' | 'coop-run'>('pvp-1v1');
  /** Coop run: Top-Vier or the gym leaders, and the region. */
  readonly challenge = signal<CoopChallenge>('elite-four');
  readonly regionId = signal('kanto');
  readonly regions = computed(() => coopRunRegions(this.challenge()));
  /** Host lobby option: turn timer of 60 s per decision (off by default). */
  readonly turnTimer = signal(false);
  readonly busy = signal(false);

  constructor() {
    effect(() => {
      if (this.session.phase() === 'battle' && this.session.hasPendingBattle()) {
        void this.router.navigateByUrl('/battle');
      }
    });
  }

  ngOnInit(): void {
    if (this.session.phase() === 'idle') this.session.startDiscovery();
  }

  async host(): Promise<void> {
    this.busy.set(true);
    try {
      const run: CoopRunChoice = { challenge: this.challenge(), regionId: this.regionId() };
      await this.session.host(this.mode(), this.format(), this.turnTimer() ? 60 : undefined, run);
    } catch (e) {
      this.session.setError(e instanceof Error ? e.message : String(e));
    } finally {
      this.busy.set(false);
    }
  }

  async join(info: SessionInfo): Promise<void> {
    this.busy.set(true);
    try {
      await this.session.join(info);
    } finally {
      this.busy.set(false);
    }
  }

  setFormat(ev: Event): void {
    const value = (ev as CustomEvent<{ value: BattleFormat }>).detail.value;
    if (value === 'singles' || value === 'doubles') this.format.set(value);
  }

  setMode(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (value === 'pvp-1v1' || value === 'coop' || value === 'coop-run') this.mode.set(value);
  }

  setChallenge(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (value !== 'elite-four' && value !== 'gyms') return;
    this.challenge.set(value);
    if (!this.regions().some((r) => r.id === this.regionId())) this.regionId.set(this.regions()[0]?.id ?? 'kanto');
  }

  setRegion(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (this.regions().some((r) => r.id === value)) this.regionId.set(value);
  }

  /** Lobby line of a coop run: challenge and region. */
  runLabel(run: CoopRunChoice): string {
    const region = coopRunRegions(run.challenge).find((r) => r.id === run.regionId);
    return `${this.lang.t(`multiplayer.challenge.${run.challenge}`)} · ${region?.label ?? run.regionId}`;
  }

  toggleReady(): void {
    this.session.setReady(!this.session.myReady());
  }

  async start(): Promise<void> {
    this.busy.set(true);
    try {
      await this.session.start();
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Back to the hub with Ionic's back transition. Navigate first: awaiting the
   * session close before navigating re-rendered this page (phase -> idle) and
   * delayed the transition by however long the transport took to close.
   */
  leave(): void {
    void this.nav.navigateBack('/team-select');
    void this.session.leave();
  }

  formatLabel(f: BattleFormat): string {
    return this.lang.t(f === 'singles' ? 'format.singlesShort' : 'format.doublesShort');
  }
}
