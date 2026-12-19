import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { IonContent, IonButton, IonIcon } from '@ionic/angular/standalone';
import '../../shared/icons';
import { Move } from '../../core/models/move.model';
import {
  BattlePokemon,
  STAT_META,
  STATUS_META,
  StatKey,
  backSpritePath,
  freshBoosts,
  freshStatus,
  frontSpritePath,
  substituteSpritePath,
  typeColor,
} from '../../core/models/pokemon.model';
import { SpeciesInfo } from '../../core/models/team.model';
import { toBattlePokemon } from '../../core/models/battle-pokemon';
import {
  Side,
  Slot,
  SlotPos,
  forcesSwitch,
  livingFoes,
  needsTargetChoice,
  otherSide,
  positions,
  slotKey,
  targetChoices,
} from '../../core/battle/battle-format';
import { GameNameService } from '../../core/services/game-name.service';
import { BattleStatsService } from '../../core/services/battle-stats.service';
import { TournamentService } from '../../core/services/tournament.service';
import { ItemIconComponent } from '../../shared/item-icon/item-icon.component';
import { BattleBackground, backgroundUrl } from '../../core/battle/battle-background';
import { DebugPanelComponent } from './debug-panel/debug-panel.component';
import { BagMenuComponent } from './bag-menu/bag-menu.component';
import { Bag } from '../../core/battle/bag';
import { bagItem } from '../../core/models/bag-item.model';
import { ItemOffer } from '../../core/battle/engine/controller';
import { PartyBallsComponent } from './party-balls/party-balls.component';
import { TrainerPanelComponent } from './trainer-panel/trainer-panel.component';
import { BattleLogDialogComponent } from './battle-log-dialog/battle-log-dialog.component';
import { AudioService } from '../../core/services/audio.service';
import { DamageCalcService } from '../../core/services/damage-calc.service';
import { LanguageService } from '../../core/services/language.service';
import { LogTextService } from '../../core/services/log-text.service';
import { BATTLE_PRESENTER, DomPresenter } from './services/dom-presenter.service';
import { LocalController } from './services/local-controller.service';
import { BattlePad } from './services/battle-pad.service';
import { MoveAnimationService } from '../../core/services/move-animation.service';
import { SettingsService } from '../../core/services/settings.service';
import { TeamService } from '../../core/services/team.service';
import { MoveHint, PartyEmblem, SlotView } from './battle.types';
import { SessionService } from '../../core/multiplayer/session.service';
import { CoopRunLeg } from '../../core/battle/engine/events';
import { BattleFlowService } from './services/battle-flow.service';
import { SpectatorFlow } from './services/spectator-flow';
import { ReplayFlow } from './services/replay-flow';
import { SpectatorBarComponent } from './spectator-bar/spectator-bar.component';
import { ReplayBarComponent } from './replay-bar/replay-bar.component';
import { BattleSetupService } from './services/battle-setup.service';
import { BattleStageService } from './services/battle-stage.service';
import { BattleStateService } from './services/battle-state.service';
import { TrainerImageDirective } from '../../shared/trainer-image/trainer-image.directive';
import { L, LogLine, itemRef, monRef, moveRef } from '../../core/battle/log-line';

/**
 * The battle screen: view models for the template and the player's input.
 * The battle itself runs in the page-scoped services in `./services`.
 */
@Component({
  selector: 'app-battle',
  standalone: true,
  imports: [
    IonContent,
    IonButton,
    IonIcon,
    ItemIconComponent,
    BagMenuComponent,
    DebugPanelComponent,
    PartyBallsComponent,
    TrainerPanelComponent,
    BattleLogDialogComponent,
    TrainerImageDirective,
    SpectatorBarComponent,
    ReplayBarComponent,
    TranslatePipe,
  ],
  providers: [
    BattleStateService,
    BattleStageService,
    BattleSetupService,
    BattleFlowService,
    SpectatorFlow,
    ReplayFlow,
    DomPresenter,
    { provide: BATTLE_PRESENTER, useExisting: DomPresenter },
    LocalController,
    BattlePad,
  ],
  templateUrl: './battle.page.html',
  styleUrls: ['./battle.page.scss', './battle-portrait.scss', './battle-backgrounds.scss'],
})
export class BattlePage implements OnInit, OnDestroy {
  @ViewChild('field', { static: true }) fieldRef!: ElementRef<HTMLElement>;
  @ViewChild('fx', { static: true }) fxRef!: ElementRef<HTMLElement>;
  @ViewChild('screenFx', { static: true }) screenFxRef!: ElementRef<HTMLElement>;
  @ViewChild('fieldSlot', { static: true }) fieldSlotRef!: ElementRef<HTMLElement>;
  @ViewChild('layout', { static: true }) layoutRef!: ElementRef<HTMLElement>;
  @ViewChild('playerPanel', { static: true, read: ElementRef })
  playerPanelRef!: ElementRef<HTMLElement>;
  @ViewChild('opponentPanel', { static: true, read: ElementRef })
  opponentPanelRef!: ElementRef<HTMLElement>;

  private readonly router = inject(Router);
  private readonly settings = inject(SettingsService);
  private readonly teamService = inject(TeamService);
  private readonly animation = inject(MoveAnimationService);
  private readonly audio = inject(AudioService);
  private readonly damageCalc = inject(DamageCalcService);
  private readonly state = inject(BattleStateService);
  private readonly stage = inject(BattleStageService);
  private readonly setup = inject(BattleSetupService);
  private readonly flow = inject(BattleFlowService);
  private readonly session = inject(SessionService);
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);
  private readonly battleStats = inject(BattleStatsService);
  private readonly tournaments = inject(TournamentService);
  private readonly logTexts = inject(LogTextService);
  private readonly local = inject(LocalController);
  private readonly pad = inject(BattlePad);
  /** Controller support: the fight menu focuses the last used move. */
  readonly lastMoveId = this.pad.lastMoveId;

  readonly debug = this.state.debug;
  readonly inCustomBattle = this.setup.customBattle !== null;
  /** A run leg or tournament match: the result screen hands back to that mode's page. */
  readonly inRunBattle = this.setup.challenge !== null || this.setup.tournament !== null;
  /** A multiplayer tournament final: the result screen hands back to the tournament hub. */
  readonly inTournamentFinal = !!this.setup.multiplayer?.config.tournament;
  /** A multiplayer battle: no rematch, the result screen leads back out. */
  readonly inMultiplayer = this.setup.multiplayer !== null;
  /** A spectator watches this battle: the bar replaces the move menu. */
  readonly spectating = !!this.setup.multiplayer?.spectator;
  /** A saved replay plays back here: the control bar replaces the move menu. */
  readonly replaying = this.state.replay;
  private readonly spectator = inject(SpectatorFlow);
  private readonly replayFlow = inject(ReplayFlow);
  /** The watched trainer's name and the trainer facing them. */
  readonly spectatorWatched = this.spectator.watched;
  readonly spectatorOther = this.spectator.other;
  readonly spectatorCanSwitch = this.spectator.canSwitch;
  /** The bottom trainer's name: the watched trainer for a spectator, else "Du". */
  readonly playerLabel = computed(() => {
    this.lang.current();
    if (this.spectating) return this.spectator.watched();
    if (this.replaying) return this.replayFlow.playerName();
    return this.lang.t('battle.you');
  });
  /** Multiplayer: false once the peer crossed the grace period (banner during the wait). */
  readonly connected = this.session.connected;
  /** Coop host: the AI plays the partner who left. */
  readonly partnerReplaced = this.flow.partnerReplaced;
  /** Multiplayer result screen: this device already confirmed the rematch. */
  readonly rematchRequested = this.session.rematchRequested;
  /** "Zur Lobby" was pressed here; the host reopens the lobby and every device heads back. */
  readonly lobbyRequested = signal(false);
  readonly gymTitle = this.setup.gymTitle;
  readonly masterIntro = this.setup.masterIntro;

  /** Intro overlay line: "Challenger X challenges you!" (gym / Masters variants). */
  readonly introText = computed(() => {
    this.lang.current();
    const name = this.npcName();
    const master = this.masterIntro;
    if (master) {
      const params = { rank: master.rank, title: master.title, name };
      return this.isDoubles()
        ? this.lang.t('battle.intro.mastersChallengeDoubles', params)
        : this.lang.t('battle.intro.mastersChallenge', params);
    }
    const title = this.gymTitle;
    if (title) {
      return this.isDoubles()
        ? this.lang.t('battle.intro.gymChallengeDoubles', { title, name })
        : this.lang.t('battle.intro.gymChallenge', { title, name });
    }
    return this.isDoubles()
      ? this.lang.t('battle.intro.challengeDoubles', { name })
      : this.lang.t('battle.intro.challenge', { name });
  });

  /** Every Pokémon in this simulator battles at level 100. */
  readonly level = this.damageCalc.level;

  /** Status badge / stat-stage presentation, used by the template. */
  readonly statusMeta = STATUS_META;
  readonly statMeta = STAT_META;

  // --- battle state, as read by the template ---
  readonly log = this.state.log;
  /** The prompt or log line, in the player's UI language. */
  readonly logText = computed(() => this.logTexts.render(this.state.shownLine()));
  /** Every line the battle wrote so far, for the event log dialog. */
  readonly logEntries = this.state.logBook.entries;
  /** The event log dialog is open. */
  readonly eventLogOpen = signal(false);
  readonly isAnimating = this.state.isAnimating;
  readonly menuState = this.state.menuState;
  readonly phase = this.state.phase;
  readonly outcome = this.state.outcome;
  /** Spectator result screen (or a spectator's replay): "X hat gewonnen!" instead of win / lose. */
  readonly spectatorResultText = computed(() =>
    this.logTexts.render(
      this.spectating
        ? this.spectator.result(this.outcome())
        : this.replayFlow.resultText(this.outcome()),
    ),
  );
  /** Prize money (₽) paid for a won run fight, shown on the result screen (phase B). */
  readonly runPrize = signal(0);
  readonly format = this.state.format;
  readonly isDoubles = this.state.isDoubles;
  readonly background = this.state.background;
  /** The active weather kind (sun / rain / sand / hail), null under clear sky — tints the field. */
  readonly weatherKind = computed(() => this.state.weather()?.kind ?? null);
  /** CSS `background-image` for the field; white shows through if the file is missing. */
  readonly backgroundImage = computed(() => `url(${backgroundUrl(this.background())})`);
  readonly playerTeam = this.state.playerTeam;
  readonly activePlayer = this.state.activePlayer;
  readonly opponentTeam = this.state.opponentTeam;
  readonly activeOpponent = this.state.activeOpponent;
  readonly actingPos = this.state.actingPos;
  readonly pendingMove = this.state.pendingMove;
  /** Multiplayer: seconds left on the open question (turn timer), null when off. */
  readonly turnLeft = this.local.turnLeft;
  readonly replacingPos = this.state.replacingPos;
  readonly player = this.state.player;
  readonly activePlayerIndex = this.state.activePlayerIndex;
  readonly opponent = this.state.opponent;
  readonly npcName = this.state.npcName;

  /** true when the fight is using the player's active team rather than the prototype trio. */
  readonly usingBuiltTeam = computed(() => this.teamService.activeReady());

  /** The fight menu's moves as the open request offers them, with PP and effectiveness hints vs the foe(s). */
  readonly activeMoveViews = computed(() => {
    const request = this.local.requests().find((r) => r.slot.pos === this.actingPos());
    const user: Slot = { side: 'player', pos: this.actingPos() };
    const foes = livingFoes(user, this.state.field())
      .map((s) => this.state.monAt(s))
      .filter((m): m is BattlePokemon => !!m);
    return (request?.moves ?? []).map(({ move, pp, locked }) => {
      const max = this.damageCalc.maxPp(move);
      return { move, max, cur: pp ?? max, hints: this.moveHints(move, foes), locked };
    });
  });

  /** Target buttons for the pending single-target move. */
  readonly targetOptions = computed(() => {
    const move = this.pendingMove();
    if (!move) return [];
    const user: Slot = { side: 'player', pos: this.actingPos() };
    return targetChoices(move, user, this.state.field()).map((slot) => ({
      slot,
      key: slotKey(slot),
      mon: this.state.monAt(slot)!,
      ally: slot.side === 'player',
    }));
  });

  /** "Zurück" in the main menu undoes the previous Pokémon's command (doubles). */
  readonly undoTarget = computed(() => {
    const hist = this.state.commandHistory();
    if (!hist.length || this.replacingPos() !== null) return null;
    const pos = hist[hist.length - 1];
    return this.playerTeam()[this.activePlayer()[pos]] ?? null;
  });

  /** Doubles: whose command is being chosen, shown above the menu. */
  readonly commandPrompt = computed(() => {
    if (
      !this.isDoubles() ||
      this.phase() !== 'fight' ||
      this.isAnimating() ||
      this.replacingPos() !== null
    ) {
      return null;
    }
    const open = positions(this.format()).filter((pos) =>
      this.state.alive({ side: 'player', pos }),
    ).length;
    const step = this.state.commandHistory().length + 1;
    this.lang.current();
    const name = this.player().name;
    return open > 1
      ? this.lang.t('battle.commandPromptStep', { name, step, open })
      : this.lang.t('battle.commandPrompt', { name });
  });

  readonly playerSlotViews = computed(() => this.slotViews('player'));
  readonly opponentSlotViews = computed(() => this.slotViews('opponent'));

  /** Six Poké Ball emblems per side: owned / active / knocked-out. */
  readonly playerEmblems = computed(() => this.emblems(this.playerTeam(), this.activePlayer()));
  readonly opponentEmblems = computed(() =>
    this.emblems(this.opponentTeam(), this.activeOpponent()),
  );

  /** Trainer avatars shown on the intro and result screens. */
  readonly playerAvatar = computed(() => {
    if (this.spectating) return this.spectator.watchedAvatar();
    if (this.replaying) return this.replayFlow.playerAvatar();
    return this.settings.trainerAvatar();
  });
  readonly npcAvatar = computed(() => this.state.npcAvatarId());

  /** The prompt the target question replaced, restored when the menu closes. */
  private promptBeforeTarget: LogLine | null = null;
  private promptBeforeBag: LogLine | null = null;

  constructor() {
    // Persistent weather overlay (rain / sandstorm / sun / hail) follows the
    // battle state's weather signal - on the host and on multiplayer guests alike.
    effect(() => {
      const weather = this.state.weather()?.kind ?? null;
      this.animation.setWeatherOverlay(
        weather,
        this.fxRef.nativeElement,
        this.screenFxRef.nativeElement,
        this.fieldRef.nativeElement,
      );
    });
    // The lobby is open again (pressed here or on the other device): back to it together.
    if (this.inMultiplayer) {
      this.session.lobbyReturn$.pipe(takeUntilDestroyed()).subscribe(() => void this.router.navigateByUrl('/multiplayer'));
    }
  }

  /**
   * The acting position's trainer bag, minus items already reserved by the
   * partner's command this turn (doubles). Empty when no bag is set up.
   */
  readonly bag = computed(() => {
    const real = this.state.bagOf('player', this.actingPos()) ?? new Bag();
    const shown = new Bag();
    for (const { item, count } of real.entries()) {
      const reserved = this.state
        .commands()
        .filter((c) => c?.kind === 'item' && c.itemId === item.id).length;
      shown.add(item.id, count - reserved);
    }
    return shown;
  });

  /** The bag items the acting position may use right now (empty = none allowed). */
  readonly itemOffers = computed<ItemOffer[]>(
    () => this.local.requestFor(this.actingPos())?.items ?? [],
  );

  /** Target picking for the pending bag item: own party members, valid ones enabled. */
  readonly bagTargetOptions = computed(() => {
    const itemId = this.state.pendingItem();
    const offer = this.itemOffers().find((o) => o.itemId === itemId);
    const pos = this.actingPos();
    return this.playerTeam()
      .map((mon, idx) => ({
        idx,
        mon,
        valid: !!offer && offer.targets.includes(idx) && this.state.ownedBy('player', pos, idx),
      }))
      .filter((t) => this.state.ownedBy('player', pos, t.idx));
  });

  /** Move picking for a pending single-move PP item: the target's moves with their PP. */
  readonly bagMoveOptions = computed(() => {
    const target = this.state.pendingItemTarget();
    if (target === null || target < 0) return [];
    const moves = this.state.movesFor('player', target);
    return moves.map((move) => {
      const max = this.damageCalc.maxPp(move);
      const cur = this.state.movePp()[this.state.ppKey('player', target, move.showdownId)] ?? max;
      return { move, max, cur, valid: cur < max };
    });
  });

  ngOnInit(): void {
    this.stage.attach(
      this.fieldRef.nativeElement,
      this.fxRef.nativeElement,
      this.screenFxRef.nativeElement,
    );
    this.stage.fitField(this.fieldSlotRef.nativeElement, this.layoutRef.nativeElement, [
      this.playerPanelRef.nativeElement,
      this.opponentPanelRef.nativeElement,
    ]);
    this.flow.startBattle();
    this.pad.attach(this);
  }

  ngOnDestroy(): void {
    this.stage.detach();
    this.flow.dispose();
  }

  monAt(slot: Slot): BattlePokemon | null {
    return this.state.monAt(slot);
  }

  private slotViews(side: Side): SlotView[] {
    const active = side === 'player' ? this.activePlayer() : this.activeOpponent();
    const team = side === 'player' ? this.playerTeam() : this.opponentTeam();
    const commanding = this.phase() === 'fight' && !this.isAnimating() && this.isDoubles();
    return positions(this.format())
      .map((pos) => {
        const mon = team[active[pos]];
        const slot: Slot = { side, pos };
        return mon
          ? {
              slot,
              key: slotKey(slot),
              mon,
              acting: commanding && side === 'player' && pos === this.actingPos(),
            }
          : null;
      })
      .filter((v): v is SlotView => v !== null);
  }

  private moveHints(move: Move, foes: BattlePokemon[]): MoveHint[] {
    this.lang.current();
    if (this.damageCalc.isStatusMove(move)) {
      return [
        {
          kind: 'status',
          label: this.lang.t('battle.hint.status'),
          short: this.lang.t('battle.hint.status'),
          foe: null,
        },
      ];
    }
    const hints = foes.map((foe) => {
      const e = this.damageCalc.effectiveness(move, foe);
      const kind: MoveHint['kind'] =
        e === 0 ? 'immune' : e < 1 ? 'weak' : e > 1 ? 'strong' : 'neutral';
      return {
        kind,
        label: this.lang.t(`battle.hint.${kind}`),
        short: this.lang.t(`battle.hint.${kind}Short`),
        foe: foe.name,
      };
    });
    return hints.length
      ? hints
      : [
          {
            kind: 'neutral' as const,
            label: this.lang.t('battle.hint.neutral'),
            short: this.lang.t('battle.hint.neutralShort'),
            foe: null,
          },
        ];
  }

  private emblems(team: BattlePokemon[], active: number[]): PartyEmblem[] {
    return Array.from({ length: 6 }, (_, i) => {
      const mon = team[i];
      return {
        owned: !!mon,
        fainted: !!mon && mon.currentHp <= 0,
        active: !!mon && active.includes(i),
      };
    });
  }

  spriteSrc(view: SlotView): string {
    const back = view.slot.side === 'player';
    if (this.state.substituteOf(view.slot) > 0) return substituteSpritePath(back);
    return back ? backSpritePath(view.mon.dexId) : frontSpritePath(view.mon.dexId);
  }

  partySpriteSrc(pokemon: BattlePokemon): string {
    return frontSpritePath(pokemon.dexId);
  }

  // --- battle lifecycle -------------------------------------------------

  beginFight(): Promise<void> {
    return this.flow.beginFight();
  }

  resetBattle(): void {
    this.flow.startBattle();
  }

  /** Coop run: this fight's place in the run; null outside one. */
  coopRun(): CoopRunLeg | null {
    return this.setup.rematchLink?.config.run ?? null;
  }

  /** Coop run result: the fight was won and another trainer follows. */
  coopRunContinues(): boolean {
    const run = this.coopRun();
    return !!run && this.outcome() === 'win' && run.index + 1 < run.total;
  }

  /** Coop run result line: the next fight, the run won, or the run over. */
  coopRunResultKey(): string {
    const run = this.coopRun();
    if (this.coopRunContinues()) return 'multiplayer.run.next';
    return run && this.outcome() === 'win' ? 'multiplayer.run.won' : 'multiplayer.run.lost';
  }

  /** Multiplayer result screen: confirm a rematch (a coop run: the next fight); the host starts it once both seats did. */
  requestRematch(): void {
    this.session.rematch();
  }

  /** Multiplayer result screen: back to the lobby with the same players (teams can be changed there). */
  toLobby(): void {
    this.lobbyRequested.set(true);
    this.session.toLobby();
  }

  /** Spectator bar: watch the battle from the other side. */
  switchSpectatorSide(): void {
    this.spectator.switchSide();
  }

  /** Multiplayer result screen: leave the session and go to the main menu (the page's teardown leaves it). */
  toMainMenu(): void {
    this.router.navigateByUrl('/start');
  }

  // --- replay recording (result screen) ---------------------------------

  /** True when this battle was recorded: the save button shows (the debug battle never records). */
  canSaveReplay(): boolean {
    return !this.debug && this.flow.replayRecording;
  }

  /** The result screen's save button: "Replay gespeichert ✓" once pressed. */
  readonly replaySaved = this.flow.replaySaved;

  saveReplay(): void {
    void this.flow.saveReplay();
  }

  // --- replay playback (the control bar) ---------------------------------

  /** True while the replay playback runs (the bar's button shows "Pause"). */
  readonly replayPlaying = computed(() => !this.replayFlow.paused());
  readonly replaySpeed = this.replayFlow.speed;
  readonly replayRound = this.replayFlow.round;
  readonly replayRounds = this.replayFlow.rounds;
  /** True when a spectator's recording plays back (the result names the winner). */
  readonly replayFromSpectator = this.replayFlow.spectatorReplay;

  toggleReplayPlay(): void {
    this.replayFlow.togglePlay();
  }

  cycleReplaySpeed(): void {
    this.replayFlow.cycleSpeed();
  }

  replayPrevRound(): void {
    this.replayFlow.prevRound();
  }

  replayNextRound(): void {
    this.replayFlow.nextRound();
  }

  replayJumpTo(round: number): void {
    void this.replayFlow.jumpTo(round);
  }

  /** The result screen's "Nochmal ansehen": the intro shows, then it replays. */
  watchReplayAgain(): void {
    this.replayFlow.restart();
  }

  /** The result screen's "Zur Replay-Liste". */
  toReplays(): void {
    this.router.navigateByUrl('/replays');
  }

  /** Tournament final over: back to the multiplayer hub, which shows the bracket's result. */
  toTournamentHub(): void {
    this.router.navigateByUrl('/multiplayer');
  }

  toTeamSelect(): void {
    this.router.navigateByUrl('/start');
  }

  /** Run leg / tournament match over: report the outcome and hand back to that mode's page. */
  continueRun(): void {
    const won = this.outcome() === 'win';
    const fight = this.setup.tournament;
    if (fight) {
      fight.report(won);
      // The single-player tournament: a decided bracket is one finished run for the statistics.
      if (fight.returnRoute === this.tournaments.route) {
        this.battleStats.recordRunStatus('tournament', this.tournaments.tournament()?.status);
      }
      this.router.navigateByUrl(fight.returnRoute);
      return;
    }
    const challenge = this.setup.challenge;
    if (!challenge) return;
    const { svc } = challenge;
    // Phase B: hand the remaining bag back into the run inventory (8.5) and
    // show the prize money on the result screen.
    const bag = won ? this.setup.snapshotRunBag() : undefined;
    this.runPrize.set(svc.recordOutcome(won, won ? this.setup.snapshotRunCarry() : null, bag ? { bag } : undefined));
    this.battleStats.recordRunStatus(svc.statsKey(), svc.run()?.status);
    this.router.navigate([svc.route], { queryParams: { resume: 1 } });
  }

  // --- command phase ------------------------------------------------------

  private canCommand(): boolean {
    return this.phase() === 'fight' && !this.isAnimating() && this.replacingPos() === null;
  }

  async useMove(move: Move): Promise<void> {
    if (!this.canCommand()) return;

    const option = this.local
      .requestFor(this.actingPos())
      ?.moves.find((o) => o.move.showdownId === move.showdownId);
    if (!option) return;
    if (option.pp !== null && option.pp <= 0) {
      this.state.setPrompt(L('battle.log.noPp', { move: moveRef(move) }));
      return;
    }
    if (option.locked) {
      this.state.setPrompt(
        L('battle.log.lockedUse', {
          name: monRef(this.player()),
          move: moveRef(move),
          reason: L(option.locked),
        }),
      );
      return;
    }
    this.pad.rememberMove(move.id);
    const user: Slot = { side: 'player', pos: this.actingPos() };
    if (needsTargetChoice(move, user, this.state.field())) {
      this.pendingMove.set(move);
      this.menuState.set('target');
      this.promptBeforeTarget = this.state.prompt();
      this.state.setPrompt(L('battle.log.targetAsk', { name: monRef(this.player()) }));
      return;
    }
    this.local.commit({ kind: 'move', move, target: null });
  }

  async chooseTarget(slot: Slot): Promise<void> {
    const move = this.pendingMove();
    if (!move || !this.canCommand()) return;
    this.pendingMove.set(null);
    this.state.setPrompt(this.promptBeforeTarget);
    this.local.commit({ kind: 'move', move, target: slot });
  }

  /** Doubles: take back the previous Pokémon's command. */
  undoCommand(): void {
    if (!this.canCommand()) return;
    this.local.undo();
  }

  // --- Debug-Kampf (driven by the debug panel; singles, position 0 only) ---

  private debugSlot(side: Side): Slot {
    return { side, pos: 0 };
  }

  private debugReady(): boolean {
    return this.debug && this.phase() === 'fight' && !this.isAnimating();
  }

  /**
   * One move from `side`. Without battle logic only its animation and sound
   * play (a charge move shows both turns); with logic it resolves fully via
   * the move resolver. A pending charge / recharge turn takes precedence,
   * just as in a real turn.
   */
  async debugUseMove(e: { side: Side; move: Move; logic: boolean }): Promise<void> {
    if (!this.debugReady()) return;
    const user = this.debugSlot(e.side);
    const foe = this.debugSlot(otherSide(e.side));
    this.isAnimating.set(true);
    try {
      if (e.logic) {
        // Each side acting once makes a turn: Protect, Helping Hand … end when a side acts again.
        if (this.state.moved.has(slotKey(user))) this.state.clearTurnVolatiles();
        await this.flow.resolver.performMove(this.state.chargeOf(user)?.move ?? e.move, user, foe);
        await this.flow.switchOutsAfterMove();
        this.state.moved.add(slotKey(user));
      } else {
        this.log.set(
          L('battle.log.usesMove', {
            name: monRef(this.state.monAt(user)!),
            move: moveRef(e.move),
          }),
        );
        this.audio.playMove(e.move.showdownId);
        const refs = this.stage.refsFor(user, foe);
        if (this.damageCalc.isChargeMove(e.move)) {
          await this.animation.playMove(e.move, refs, 'charge');
          await this.stage.wait(500);
          await this.animation.playMove(e.move, refs, 'release');
        } else {
          await this.animation.playMove(e.move, refs);
        }
        // Whirlwind & co. / Baton Pass: preview the switch, then the same Pokémon comes back.
        if (e.move.showdownId === 'batonpass') {
          const el = this.stage.spriteEl(user);
          await this.animation.playRecall(el, this.stage.fxEl, this.stage.fieldEl, user.side);
          await this.animation.playSendOut(el, this.stage.fxEl, this.stage.fieldEl, user.side);
        } else if (forcesSwitch(e.move)) {
          const el = this.stage.spriteEl(foe);
          await this.animation.playBlownAway(el, e.side === 'player' ? 1 : -1);
          await this.animation.playSendOut(el, this.stage.fxEl, this.stage.fieldEl, foe.side);
        }
      }
    } finally {
      this.isAnimating.set(false);
    }
  }

  /** Put a fresh `species` in the bench slot, then switch it in with the normal recall / send-out. */
  async debugSetPokemon(e: { side: Side; species: SpeciesInfo }): Promise<void> {
    if (!this.debugReady()) return;
    const slot = this.debugSlot(e.side);
    const bench = this.state.partyIdxAt(slot) === 0 ? 1 : 0;
    const mon = toBattlePokemon(
      { speciesNum: e.species.num, name: e.species.name, types: e.species.types },
      (dexId) => this.damageCalc.hpStat(dexId),
    );
    const put = (team: BattlePokemon[]) => {
      const next = [...team];
      next[bench] = mon;
      return next;
    };
    if (e.side === 'player') this.playerTeam.update(put);
    else this.opponentTeam.update(put);

    this.isAnimating.set(true);
    try {
      await this.flow.switchSlot(slot, bench);
    } finally {
      this.isAnimating.set(false);
    }
  }

  debugSetItem(e: { side: Side; item: string | null }): void {
    if (!this.debug) return;
    const slot = this.debugSlot(e.side);
    this.state.patchSlot(slot, { item: e.item, itemRevealed: true });
    this.state.clearChoiceLock(slot);
    const mon = this.state.monAt(slot)!;
    this.log.set(
      e.item
        ? L('battle.item.now', { name: monRef(mon), item: itemRef(e.item) })
        : L('battle.item.none', { name: monRef(mon) }),
    );
  }

  /** Full HP, no status / stat changes / charge / Substitute / Choice lock on both sides. */
  debugReset(): void {
    if (!this.debugReady()) return;
    for (const side of ['player', 'opponent'] as const) {
      const slot = this.debugSlot(side);
      this.state.patchSlot(slot, {
        currentHp: this.state.monAt(slot)!.maxHp,
        status: freshStatus(),
        boosts: freshBoosts(),
      });
    }
    this.state.charge.set({});
    this.state.substitutes.set({});
    this.state.weather.set(null);
    this.state.cursed = new Set();
    this.state.futureAttacks = {};
    this.state.destinyBonds = new Set();
    this.state.lastMoves = {};
    this.state.encores = {};
    this.state.choiceLocks.set({});
    this.state.protectStreak = {};
    this.state.clearTurnVolatiles();
    this.log.set(L('battle.log.bothReset'));
  }

  debugPlayMusic(track: string): void {
    this.audio.playMusicTrack(track);
  }

  debugSetBackground(bg: BattleBackground): void {
    if (this.debug) this.state.background.set(bg);
  }

  // --- template helpers -------------------------------------------------

  /** Type-coloured gradient for a move button (yellow for Electric, blue for Water …). */
  moveGradient(type: string): string {
    const c = typeColor(type);
    return `linear-gradient(140deg, ${c} 0%, ${shadeHex(c, -40)} 100%)`;
  }

  /** Non-zero stat stages for the HUD indicator row. */
  boostChips(mon: BattlePokemon): { stat: StatKey; stage: number }[] {
    return (Object.keys(mon.boosts) as StatKey[])
      .filter((k) => mon.boosts[k] !== 0)
      .map((stat) => ({ stat, stage: mon.boosts[stat] }));
  }

  // --- menus ------------------------------------------------------------

  openFightMenu(): void {
    if (!this.canCommand()) return;
    this.menuState.set('fight');
  }

  openPokemonMenu(): void {
    if (this.phase() !== 'fight' || this.isAnimating()) return;
    this.menuState.set('pokemon');
  }

  openBag(): void {
    if (!this.canCommand()) return;
    if (this.bag().isEmpty) {
      this.state.setPrompt(L('battle.bagEmpty'));
      return;
    }
    if (!this.itemOffers().length) {
      this.state.setPrompt(L('battle.bagNone'));
      return;
    }
    this.promptBeforeBag = this.state.prompt();
    this.menuState.set('bag');
  }

  /** A bag item was picked: X items apply to the active Pokémon at once, every other item first asks which party member it is used on (as in the games). */
  pickBagItem(itemId: string): void {
    if (!this.canCommand()) return;
    const offer = this.itemOffers().find((o) => o.itemId === itemId);
    if (!offer || !offer.targets.length) {
      this.state.setPrompt(L('battle.log.bag.noEffect'));
      return;
    }
    const item = bagItem(itemId);
    if (!item) return;
    this.state.pendingItem.set(itemId);
    if (item.effect.kind === 'boost') {
      this.commitItem(itemId, offer.targets[0]);
      return;
    }
    this.menuState.set('bagTarget');
  }

  /** Single-move PP restorers (Äther / Top-Äther) need a move after the target. */
  private needsMovePick(item: NonNullable<ReturnType<typeof bagItem>>): boolean {
    return item.effect.kind === 'restorePp' && !item.effect.allMoves;
  }

  /** A target was picked for the pending item: PP items ask for a move next, the rest commit. */
  chooseBagTarget(idx: number): void {
    const itemId = this.state.pendingItem();
    if (!itemId || !this.canCommand()) return;
    const item = bagItem(itemId);
    if (!item) return;
    if (this.needsMovePick(item)) {
      this.state.pendingItemTarget.set(idx);
      this.menuState.set('bagMove');
      return;
    }
    this.commitItem(itemId, idx);
  }

  /** A move was picked for a pending PP item: commit the item command. */
  chooseBagMove(moveId: string): void {
    const itemId = this.state.pendingItem();
    const target = this.state.pendingItemTarget();
    if (!itemId || target === null || !this.canCommand()) return;
    this.local.commit({ kind: 'item', itemId, target, moveId });
    this.state.pendingItem.set(null);
    this.state.pendingItemTarget.set(null);
  }

  private commitItem(itemId: string, target: number): void {
    this.local.commit({ kind: 'item', itemId, target });
    this.state.pendingItem.set(null);
    this.state.pendingItemTarget.set(null);
  }

  closeBag(): void {
    this.state.setPrompt(this.promptBeforeBag);
    this.state.pendingItem.set(null);
    this.state.pendingItemTarget.set(null);
    this.backToMain();
  }

  /** "Aufgeben" is allowed between turns, never mid-animation — except while a multiplayer host waits for the guest. */
  readonly forfeitEnabled = computed(() => !this.isAnimating() || this.flow.waitingForGuest());

  /** "Aufgeben": ask first; only allowed between turns, never mid-animation. */
  /** Opens the event log dialog (the "Log" badge, or Start / M on a pad / keyboard). */
  openEventLog(): void {
    this.eventLogOpen.set(true);
  }

  closeEventLog(): void {
    this.eventLogOpen.set(false);
    this.pad.refocus();
  }

  openForfeit(): void {
    if (this.phase() !== 'fight' || !this.forfeitEnabled()) return;
    this.menuState.set('forfeit');
  }

  confirmForfeit(): void {
    if (this.menuState() !== 'forfeit' || this.phase() !== 'fight' || !this.forfeitEnabled()) return;
    this.flow.forfeit();
  }

  backToMain(): void {
    if (this.menuState() === 'target') {
      this.pendingMove.set(null);
      this.menuState.set('fight');
      this.state.setPrompt(this.promptBeforeTarget);
      return;
    }
    if (this.menuState() === 'bagMove') {
      this.state.pendingItemTarget.set(null);
      this.menuState.set('bagTarget');
      return;
    }
    if (this.menuState() === 'bagTarget') {
      this.state.pendingItem.set(null);
      this.menuState.set('bag');
      return;
    }
    if (this.replacingPos() !== null) return; // a forced replacement can't be skipped
    this.menuState.set('main');
  }

  /** True while the acting Pokémon can't act (only a forced replacement is possible). */
  isActiveFainted(): boolean {
    return this.replacingPos() !== null;
  }

  isPartyActive(index: number): boolean {
    return this.activePlayer().includes(index);
  }

  /** The position the menu decides for: the one being refilled, else the acting one. */
  private menuPos(): SlotPos {
    return this.replacingPos() ?? this.actingPos();
  }

  /** Coop: only this player's own Pokémon are listed (the partner's belong to their position). */
  isOwnMember(index: number): boolean {
    return this.state.ownedBy('player', this.menuPos(), index);
  }

  canSwitchTo(index: number): boolean {
    const mon = this.playerTeam()[index];
    if (!mon || mon.currentHp <= 0 || this.activePlayer().includes(index) || !this.isOwnMember(index)) return false;
    if (this.replacingPos() !== null) return true;
    // A trapped Pokémon (Mean Look, Block) may not switch out: the open
    // request offers no reserves then, and the menu greys them out.
    if (this.local.picking) return true;
    const req = this.local.requestFor(this.actingPos());
    if (req && !req.switches.includes(index)) return false;
    // Not already picked to come in by the partner's command this turn.
    return !this.state.commands().some((c) => c?.kind === 'switch' && c.to === index);
  }

  async switchPokemon(index: number): Promise<void> {
    if (this.isAnimating() || !this.canSwitchTo(index)) return;

    // Refill a fainted position (free, doesn't use a turn) or take the baton mid-turn.
    if (this.local.picking) {
      this.local.pick(index);
      return;
    }

    if (!this.canCommand()) return;
    this.local.commit({ kind: 'switch', to: index });
  }

  hpPercent(pokemon: BattlePokemon): number {
    return Math.round((pokemon.currentHp / pokemon.maxHp) * 100);
  }

  /** Ability name in the active UI language (HUD chip). */
  abilityName(id: string): string {
    return this.gn.ability(id);
  }

  /** Ability description in the active UI language (HUD chip tooltip). */
  abilityDesc(id: string): string {
    return this.gn.abilityDesc(id);
  }

  hpColor(pokemon: BattlePokemon): string {
    const pct = this.hpPercent(pokemon);
    if (pct < 25) return '#E24B4A';
    if (pct < 50) return '#EF9F27';
    return '#639922';
  }
}

/** Lighten (positive amount) or darken (negative) a `#rrggbb` colour. */
function shadeHex(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp(((n >> 16) & 255) + amount);
  const g = clamp(((n >> 8) & 255) + amount);
  const b = clamp((n & 255) + amount);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

