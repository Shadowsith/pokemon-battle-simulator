import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonInput,
  IonSelect,
  IonSelectOption,
  NavController,
} from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { BattleFormat } from '../../core/battle/battle-format';
import { CoopChallenge, CoopRunChoice, isTeamMode } from '../../core/battle/engine/events';
import type { LobbyMessage } from '../../core/multiplayer/protocol';
import { coopRunRegions } from '../../core/multiplayer/coop-run';
import { frontSpritePath } from '../../core/models/pokemon.model';
import type { RandomOpponentRules } from '../../core/models/custom-battle.model';
import { MINIGAME_DIFFICULTIES, MinigameDifficulty } from '../../core/minigames/minigame-types';
import { minigameById } from '../../core/minigames/minigame-registry';
import { GameNameService } from '../../core/services/game-name.service';
import { MinigameScoreService } from '../../core/services/minigame-score.service';
import {
  TOURNAMENT_SIZES,
  TournamentConfig,
  TournamentSize,
  clampTournamentConfig,
  defaultTournamentConfig,
} from '../../core/models/tournament.model';
import { LanguageService } from '../../core/services/language.service';
import { TeamService } from '../../core/services/team.service';
import { SettingsService } from '../../core/services/settings.service';
import { trainerLabel } from '../../core/models/trainer.model';
import { OpponentRulesComponent } from '../../shared/opponent-rules/opponent-rules.component';
import { TournamentHubComponent } from './tournament-hub/tournament-hub.component';
import { ItemIconComponent } from '../../shared/item-icon/item-icon.component';
import { WebServerCardComponent } from './web-server-card.component';
import { SessionService } from '../../core/multiplayer/session.service';
import { SessionInfo } from '../../core/multiplayer/transport';
import { MAX_SPECTATORS } from '../../core/multiplayer/spectator-roster';
import { WebHostContext, isAcceptableNickname, loadNickname } from '../../core/multiplayer/web-host';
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
  imports: [
    TrainerImageDirective,
    IonContent,
    IonButton,
    IonInput,
    IonSelect,
    IonSelectOption,
    ItemIconComponent,
    WebServerCardComponent,
    TranslatePipe,
    OpponentRulesComponent,
    TournamentHubComponent,
  ],
  templateUrl: './multiplayer.page.html',
  styleUrl: './multiplayer.page.scss',
})
export class MultiplayerPage implements OnInit {
  private readonly router = inject(Router);
  private readonly nav = inject(NavController);
  private readonly lang = inject(LanguageService);
  private readonly teams = inject(TeamService);
  private readonly gn = inject(GameNameService);
  private readonly mgScores = inject(MinigameScoreService);
  private readonly settings = inject(SettingsService);
  readonly session = inject(SessionService);

  readonly spritePath = frontSpritePath;
  readonly format = signal<BattleFormat>('singles');
  /** PvP 1 vs 1, coop (both players together against an NPC / through a run), a knockout tournament, or a minigame. */
  readonly mode = signal<'pvp-1v1' | 'pvp-2v2' | 'coop' | 'coop-run' | 'tournament' | 'minigame'>('pvp-1v1');
  /** Minigame mode: the game and the NPC difficulty (the host's lobby choices). */
  readonly mgGame = signal('dynamo');
  readonly mgDifficulty = signal<MinigameDifficulty>('normal');
  readonly mgDifficulties = MINIGAME_DIFFICULTIES;
  /** Minigame mode: this seat's species pick in the lobby (null = not sent yet). */
  readonly mgSpecies = signal<number | null>(null);
  /** The lobby minigame's species pool. */
  readonly mgPool = computed(() => minigameById(this.session.lobby()?.game)?.speciesPool ?? []);
  /** Tournament: bracket size and opponent rules, chosen by the host. */
  readonly tournamentConfig = signal<TournamentConfig>(defaultTournamentConfig());
  readonly tournamentSizes = TOURNAMENT_SIZES;
  /** Doubles needs at least two Pokémon in the host's active team (the guest's is checked at the start). */
  readonly canDouble = computed(() => (this.teams.activeTeam()?.pokemon.length ?? 0) >= 2);
  /** Coop run: Top-Vier, the gym leaders, or the Masters 8, and the region. */
  readonly challenge = signal<CoopChallenge>('elite-four');
  readonly regionId = signal('kanto');
  readonly regions = computed(() => coopRunRegions(this.challenge()));
  /** Coop run (Top-Vier): also fight the region's champion as a final trainer. */
  readonly champion = signal(false);
  readonly hasChampion = computed(
    () =>
      this.challenge() === 'elite-four' &&
      !!this.regions().find((r) => r.id === this.regionId())?.champions?.length,
  );
  /** Host lobby option: turn timer of 60 s per decision (off by default). */
  readonly turnTimer = signal(false);
  readonly busy = signal(false);

  /** Web guest mode (concept 5.2): served by a host, joins only. */
  readonly isWebGuest = WebHostContext.active;
  /** Optional for web guests (concept 5.4); prefilled from the last visit. */
  readonly nickname = signal(loadNickname());
  /** Empty (the trainer sprite's name is shown) or a valid nickname. */
  readonly nicknameValid = computed(() => isAcceptableNickname(this.nickname()));
  /** Shown as placeholder: the name used when the field stays empty. */
  readonly fallbackName = computed(() => trainerLabel(this.settings.trainerAvatar()));
  /** Host: the QR code can be shown again in the lobby for latecomers (concept 8). */
  readonly showQr = signal(false);
  /** "Webserver öffnen" exists on Electron (Android gets its host in phase 2). */
  readonly webServerAvailable = SessionService.webServerAvailable();
  /**
   * Plain web build: no local transport, so the LAN host / join UI stays
   * hidden. The page is still the lobby / return route of online rooms; the
   * online lobby itself has its own main menu entry ("Online").
   */
  readonly localAvailable = SessionService.localAvailable();
  /** Spectator cap of a session, shown in the join list ("Zuschauer n/8"). */
  readonly maxSpectators = MAX_SPECTATORS;

  constructor() {
    effect(() => {
      if (this.session.phase() === 'battle' && this.session.hasPendingBattle()) {
        void this.router.navigateByUrl('/battle');
      }
      // A minigame round: both devices open the play page, which takes the round from the session.
      if (this.session.phase() === 'minigame' && this.session.hasPendingMinigame()) {
        const start = this.session.minigameStart();
        if (start)
          void this.router.navigate(['/minigames', start.game], { queryParams: { mp: 1 } });
      }
    });
    // Minigame lobby: send this seat's species pick once (the default from the last round).
    effect(() => {
      const lobby = this.session.lobby();
      if (lobby?.mode !== 'minigame' || this.mgSpecies() !== null) return;
      const def = minigameById(lobby.game);
      if (!def) return;
      const saved = this.mgScores.prefs().species[def.id];
      this.pickMgSpecies(saved && def.speciesPool.includes(saved) ? saved : def.speciesPool[0]);
    });
  }

  ngOnInit(): void {
    if (this.session.phase() === 'idle') this.session.startDiscovery();
  }

  async host(): Promise<void> {
    this.busy.set(true);
    this.mgSpecies.set(null);
    try {
      const run: CoopRunChoice = { challenge: this.challenge(), regionId: this.regionId() };
      if (this.hasChampion() && this.champion()) run.champion = true;
      const t = this.tournamentConfig();
      const tournament = clampTournamentConfig({
        ...t,
        format: t.format === 'doubles' && this.canDouble() ? 'doubles' : 'singles',
      });
      await this.session.host(
        this.mode(),
        this.format(),
        this.turnTimer() ? 60 : undefined,
        run,
        tournament,
        { game: this.mgGame(), difficulty: this.mgDifficulty() }
      );
    } catch (e) {
      this.session.setError(e instanceof Error ? e.message : String(e));
    } finally {
      this.busy.set(false);
    }
  }

  async join(info: SessionInfo): Promise<void> {
    this.busy.set(true);
    this.mgSpecies.set(null);
    try {
      if (this.isWebGuest) this.session.setWebNickname(this.nickname());
      await this.session.join(info);
    } finally {
      this.busy.set(false);
    }
  }

  /** Join a discovered session as a spectator: no seat, a read-only lobby and battle. */
  async spectate(info: SessionInfo): Promise<void> {
    this.busy.set(true);
    this.mgSpecies.set(null);
    try {
      if (this.isWebGuest) this.session.setWebNickname(this.nickname());
      await this.session.spectate(info);
    } finally {
      this.busy.set(false);
    }
  }

  setNickname(ev: Event): void {
    this.nickname.set((ev as CustomEvent<{ value?: string }>).detail.value ?? '');
  }

  setFormat(ev: Event): void {
    const value = (ev as CustomEvent<{ value: BattleFormat }>).detail.value;
    if (value === 'singles' || value === 'doubles') this.format.set(value);
  }

  setMode(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (
      value === 'pvp-1v1' ||
      value === 'pvp-2v2' ||
      value === 'coop' ||
      value === 'coop-run' ||
      value === 'tournament' ||
      value === 'minigame'
    ) {
      this.mode.set(value);
      // Tournaments with more than two players get the turn timer by default.
      if (value === 'tournament' && this.tournamentConfig().size > 2) this.turnTimer.set(true);
    }
  }

  /** Minigame mode: the host's game choice. */
  setMgGame(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (minigameById(value)) this.mgGame.set(value);
  }

  setMgDifficulty(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (value === 'easy' || value === 'normal' || value === 'hard') this.mgDifficulty.set(value);
  }

  /** Minigame lobby: this seat's species pick (host: local, guest: sent to the host). */
  pickMgSpecies(num: number): void {
    this.mgSpecies.set(num);
    this.session.setMgSpecies(num);
  }

  speciesName(num: number): string {
    return this.gn.species(num);
  }

  setTournamentSize(size: TournamentSize): void {
    this.tournamentConfig.update((c) => ({ ...c, size }));
    if (size > 2) this.turnTimer.set(true);
  }

  setChallenge(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (value !== 'elite-four' && value !== 'gyms' && value !== 'masters-eight') return;
    this.challenge.set(value);
    if (!this.regions().some((r) => r.id === this.regionId()))
      this.regionId.set(this.regions()[0]?.id ?? 'kanto');
  }

  setRegion(ev: Event): void {
    const value = (ev as CustomEvent<{ value: string }>).detail.value;
    if (this.regions().some((r) => r.id === value)) this.regionId.set(value);
  }

  /** Lobby line of a coop run: challenge and region. */
  runLabel(run: CoopRunChoice): string {
    const region = coopRunRegions(run.challenge).find((r) => r.id === run.regionId);
    const champion = run.champion ? ` · ${this.lang.t('eliteFour.champion')}` : '';
    return `${this.lang.t(`multiplayer.challenge.${run.challenge}`)} · ${
      region?.label ?? run.regionId
    }${champion}`;
  }

  setTournamentRules(rules: RandomOpponentRules): void {
    this.tournamentConfig.update((c) => clampTournamentConfig({ ...c, ...rules }));
  }

  /** Lobby line of a tournament: entrants and Pokémon per NPC team. */
  tournamentLabel(c: TournamentConfig): string {
    return `${this.lang.t('tournament.sizes', { count: c.size })} · ${this.lang.t(
      'multiplayer.tournament.perTeam',
      {
        count: c.opponentCount,
      }
    )}`;
  }

  /**
   * 2 vs 2 lobby: which team a seat plays for (1 or 2), by its place among the
   * players in seat order — the first two against the next two. Null in the
   * other modes and for an online room's server seat.
   */
  teamOf(lobby: LobbyMessage, seat: number): number | null {
    if (!isTeamMode(lobby.mode)) return null;
    const players = lobby.seats.filter((s) => !(this.session.onlineRoom() && s.seat === 0));
    const rank = players.findIndex((s) => s.seat === seat);
    return rank < 0 ? null : rank < 2 ? 1 : 2;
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
    void this.nav.navigateBack('/start');
    void this.session.leave();
  }

  /** iOS: local network access was turned off; open the app's settings page. */
  openNetworkSettings(): void {
    this.session.openNetworkSettings().catch((e) => console.warn('[multiplayer] settings', e));
  }

  formatLabel(f: BattleFormat): string {
    return this.lang.t(f === 'singles' ? 'format.singlesShort' : 'format.doublesShort');
  }
}
