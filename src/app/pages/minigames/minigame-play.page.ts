import { Component, DestroyRef, HostListener, OnDestroy, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon } from '@ionic/angular/standalone';
import { Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import '../../shared/icons';
import { randomSeed } from '../../core/battle/engine/rng';
import { InputEvent, isDirection } from '../../core/input/ui-action';
import { FocusNavService } from '../../core/services/focus-nav.service';
import { GamepadService } from '../../core/services/gamepad.service';
import { CutView } from '../../core/minigames/cut/cut-game';
import { DynamoView } from '../../core/minigames/dynamo/dynamo-game';
import { GrabView } from '../../core/minigames/grab/grab-game';
import { HardenView } from '../../core/minigames/harden/harden-game';
import { RepeatView } from '../../core/minigames/repeat/repeat-game';
import { SnoreView } from '../../core/minigames/snore/snore-game';
import { StampedeView } from '../../core/minigames/stampede/stampede-game';
import { MinigameDef, minigameById, multiplayerSetup, soloSetup } from '../../core/minigames/minigame-registry';
import { MinigameGame, MinigameStateBase } from '../../core/minigames/minigame-game';
import { MinigameEventPlayer } from '../../core/minigames/minigame-event-player';
import { MinigameSession } from '../../core/minigames/minigame-session';
import { MinigameDifficulty, MinigameResult, MinigameViewBase } from '../../core/minigames/minigame-types';
import { LocalSeat, NpcSeat, SeatController } from '../../core/minigames/seat-controller';
import { RemoteSeat } from '../../core/minigames/remote-seat';
import { AudioService } from '../../core/services/audio.service';
import { MinigameScoreService } from '../../core/services/minigame-score.service';
import { MinigameLink, BroadcastMinigameSink } from '../../core/multiplayer/minigame-link';
import { SessionService } from '../../core/multiplayer/session.service';
import { FanOutMinigameSink } from '../../core/minigames/minigame-sink';
import { MinigameButtonComponent } from './components/minigame-button/minigame-button.component';
import { MinigameIntroComponent } from './components/minigame-intro/minigame-intro.component';
import { MinigamePadComponent, PadButton } from './components/minigame-pad/minigame-pad.component';
import { MinigamePodiumComponent } from './components/minigame-podium/minigame-podium.component';
import { CutViewComponent } from './games/cut-view/cut-view.component';
import { DynamoViewComponent } from './games/dynamo-view/dynamo-view.component';
import { GrabViewComponent } from './games/grab-view/grab-view.component';
import { HardenViewComponent } from './games/harden-view/harden-view.component';
import { RepeatViewComponent } from './games/repeat-view/repeat-view.component';
import { SnoreViewComponent } from './games/snore-view/snore-view.component';
import { StampedeViewComponent } from './games/stampede-view/stampede-view.component';
import { DomMinigameSink } from './services/dom-minigame-sink';
import { MinigameRunner } from './services/minigame-runner';

type Phase = 'intro' | 'countdown' | 'playing' | 'result';

/** The local player always sits in slot 0 in single player. */
const PLAYER_SLOT = 0;

/** Keys that act as the game button of a single-button game. */
const ACTION_KEYS = new Set([' ', 'Spacebar', 'Enter']);

/** Icon per direction button id of the pad. */
const PAD_ICONS: Record<string, string> = {
  up: 'arrow-up',
  right: 'arrow-forward',
  down: 'arrow-down',
  left: 'arrow-back',
};

/** Keys that act as pad buttons: arrows, WASD and 1-4. */
const PAD_KEYS: Record<string, string> = {
  ArrowUp: 'up',
  KeyW: 'up',
  Digit1: 'up',
  ArrowRight: 'right',
  KeyD: 'right',
  Digit2: 'right',
  ArrowDown: 'down',
  KeyS: 'down',
  Digit3: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  Digit4: 'left',
};

/**
 * Hosts one minigame round: intro (pick + difficulty) → countdown → play →
 * podium. The rules run in `core/minigames/` through a `MinigameSession`;
 * this page only provides the seats' input, the frame loop and the sink.
 */
@Component({
  selector: 'app-minigame-play',
  standalone: true,
  imports: [
    IonContent,
    IonButton,
    IonIcon,
    RouterLink,
    TranslatePipe,
    MinigameIntroComponent,
    MinigamePodiumComponent,
    MinigameButtonComponent,
    HardenViewComponent,
    DynamoViewComponent,
    SnoreViewComponent,
    CutViewComponent,
    RepeatViewComponent,
    GrabViewComponent,
    StampedeViewComponent,
    MinigamePadComponent,
  ],
  templateUrl: './minigame-play.page.html',
  styleUrl: './minigame-play.page.scss',
})
export class MinigamePlayPage implements OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly audio = inject(AudioService);
  private readonly translate = inject(TranslateService);
  readonly scores = inject(MinigameScoreService);
  private readonly session = inject(SessionService);
  private readonly gamepad = inject(GamepadService);
  private readonly focusNav = inject(FocusNavService);
  private readonly destroyRef = inject(DestroyRef);

  readonly def: MinigameDef | undefined = minigameById(this.route.snapshot.paramMap.get('id'));

  readonly phase = signal<Phase>('intro');
  readonly species = signal<number>(this.initialSpecies());
  readonly difficulty = computed(() => this.scores.prefs().difficulty);
  readonly record = computed(() => (this.def ? this.scores.scores()[this.def.id] : undefined));

  /** Multiplayer round (docs/minigames-concept.md, section 7): set once the page took the session's `mgStart`. */
  readonly mpLink = signal<MinigameLink | null>(null);
  readonly isMp = computed(() => !!this.mpLink());
  /** This device's lane: its own seat in multiplayer, slot 0 in single player. */
  readonly mySlot = computed(() => this.mpLink()?.mySlot ?? PLAYER_SLOT);
  /** Multiplayer: the other device dropped within the grace period. */
  readonly waiting = computed(() => this.isMp() && !this.session.connected());

  /** Countdown label: 3, 2, 1, then "Los!". */
  readonly countdown = signal<string>('');
  readonly view = signal<MinigameViewBase | null>(null);
  readonly results = signal<MinigameResult[]>([]);
  readonly newRecord = signal(false);
  /** Button ids currently held via keyboard (shown pressed on the pad). */
  readonly keysHeld = signal<readonly string[]>([]);

  /** The pad buttons of a multi-button game (undefined for single-button games). */
  readonly padButtons = computed<readonly PadButton[] | undefined>(() => {
    const bs = this.def?.buttons;
    return bs && bs.length > 1 ? bs.map((id) => ({ id, icon: PAD_ICONS[id] ?? 'ellipse' })) : undefined;
  });

  readonly timePct = computed(() => {
    const v = this.view();
    return v ? (v.timeLeftMs / v.durationMs) * 100 : 100;
  });
  readonly secondsLeft = computed(() => Math.ceil((this.view()?.timeLeftMs ?? 0) / 1000));

  /** The current round's sink (its effects drive the lane animations). */
  private readonly sink = signal<DomMinigameSink | null>(null);
  private runner: MinigameRunner<MinigameViewBase> | null = null;
  private localSeat: LocalSeat | null = null;
  private game: MinigameGame<MinigameStateBase, MinigameViewBase> | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  /** The round loop of this device (host: simulation; null on the guest). */
  private mgSession: MinigameSession<MinigameStateBase, MinigameViewBase> | null = null;
  /** Multiplayer round state (host: remote seat + relay; guest: event player). */
  private remoteSeat: RemoteSeat | null = null;
  private mpPlayer: MinigameEventPlayer | null = null;
  private mpSubs: Subscription | null = null;
  private restartSub: Subscription | null = null;

  readonly effects = computed(() => this.sink()?.effects() ?? []);

  constructor() {
    // Gamepad: held pad buttons play the round; focus navigation stays out of the way meanwhile.
    const unregister = this.focusNav.register({ onAction: () => this.phase() === 'playing' });
    const padSub = this.gamepad.events$.subscribe((ev) => this.onPad(ev));
    this.destroyRef.onDestroy(() => {
      unregister();
      padSub.unsubscribe();
    });
    if (!this.def) {
      this.router.navigateByUrl('/minigames');
      return;
    }
    // Opened from the multiplayer lobby (`/minigames/:id?mp=1`): the round comes from the session.
    if (this.route.snapshot.queryParamMap.get('mp')) this.startMultiplayer();
    // A rematch (both seats confirmed): the session re-arms the round, this page restarts in place.
    this.restartSub = this.session.minigameRestart$.subscribe(() => {
      if (!this.isMp()) return;
      this.teardown();
      this.startMultiplayer();
    });
  }

  asHarden(v: MinigameViewBase): HardenView {
    return v as HardenView;
  }

  asDynamo(v: MinigameViewBase): DynamoView {
    return v as DynamoView;
  }

  asSnore(v: MinigameViewBase): SnoreView {
    return v as SnoreView;
  }

  asCut(v: MinigameViewBase): CutView {
    return v as CutView;
  }

  asRepeat(v: MinigameViewBase): RepeatView {
    return v as RepeatView;
  }

  asGrab(v: MinigameViewBase): GrabView {
    return v as GrabView;
  }

  asStampede(v: MinigameViewBase): StampedeView {
    return v as StampedeView;
  }

  pickSpecies(num: number): void {
    this.species.set(num);
    if (this.def) this.scores.setSpecies(this.def.id, num);
    this.audio.playCry(num);
  }

  setDifficulty(d: MinigameDifficulty): void {
    this.scores.setDifficulty(d);
  }

  /** Builds the round and runs the countdown. */
  start(): void {
    const def = this.def;
    if (!def) return;
    this.teardown();
    const seed = randomSeed();
    const setup = soloSetup(def, this.species(), seed);
    const game = def.create(setup);
    this.localSeat = new LocalSeat(PLAYER_SLOT);
    const seats: SeatController[] = setup.seats.map((s) =>
      s.kind === 'local' ? this.localSeat! : new NpcSeat(def.createNpc(s.slot, this.difficulty(), seed)),
    );
    const sink = new DomMinigameSink(this.audio, PLAYER_SLOT);
    this.sink.set(sink);
    this.mgSession = new MinigameSession(game, seats, sink);
    this.game = game;
    this.runner = new MinigameRunner(this.mgSession, PLAYER_SLOT, (v) => this.view.set(v), () => this.finish());
    this.beginRound(game.view(PLAYER_SLOT));
  }

  /**
   * The multiplayer round from the session (both roles): the host simulates
   * and streams every step to the guest; the guest only renders and sends its
   * button presses. The species pick happened in the lobby.
   */
  private startMultiplayer(): void {
    const def = this.def;
    const link = this.session.takeMinigame();
    if (!def || !link) {
      this.router.navigateByUrl('/multiplayer');
      return;
    }
    this.teardown();
    this.mpLink.set(link);
    this.mpSubs = new Subscription();
    const mySlot = link.mySlot;
    const setup = multiplayerSetup(link.start);
    const game = def.create(setup);
    this.game = game;
    this.species.set(link.start.seats.find((s) => s.slot === mySlot)?.species ?? this.species());

    // Seats: this device's own lane is local; NPCs and the remote lane follow the host's config.
    this.localSeat = new LocalSeat(mySlot);
    const seats: SeatController[] = link.start.seats.map((s) => {
      if (s.slot === mySlot) return this.localSeat!;
      if (s.kind === 'npc') return new NpcSeat(def.createNpc(s.slot, link.start.difficulty, link.start.seed));
      const remote = new RemoteSeat(s.slot);
      if (link.host) this.remoteSeat = remote;
      return remote;
    });

    if (link.host) {
      const guestSlot = link.start.seats.find((s) => s.kind === 'remote' && s.slot !== mySlot)?.slot;
      const broadcast = new BroadcastMinigameSink(
        (step, events, view) => link.sendFrame(step, events, view),
        (slot) => game.view(slot),
        guestSlot ?? mySlot,
      );
      const local = new DomMinigameSink(this.audio, mySlot);
      this.sink.set(local);
      this.mgSession = new MinigameSession(game, seats, new FanOutMinigameSink([local, broadcast]));
      this.runner = new MinigameRunner(this.mgSession, mySlot, (v) => this.view.set(v), () => this.finish());
      this.mpSubs?.add(link.inputs$.subscribe(({ inputs }) => this.remoteSeat?.handle(inputs)));
      // The guest is gone for good: its lane is taken over by an NPC.
      this.mpSubs?.add(link.lost$.subscribe(() => this.takeOverSeat()));
    } else {
      // The guest never simulates: frames carry the events and the full view.
      const local = new DomMinigameSink(this.audio, mySlot);
      this.sink.set(local);
      this.mpPlayer = new MinigameEventPlayer(local);
      this.mpSubs?.add(
        link.frames$.subscribe((frame) => this.mpPlayer!.apply(frame, (v) => this.view.set(v as MinigameViewBase))),
      );
      this.mpSubs?.add(link.end$.subscribe((results) => this.showResults(results)));
      this.mpSubs?.add(link.lost$.subscribe(() => this.leaveMp()));
    }

    this.beginRound(game.view(mySlot));
  }

  /** Host: the guest is gone for good — its lane is taken over by an NPC (like the coop battle's AI takeover). */
  private takeOverSeat(): void {
    const def = this.def;
    const link = this.mpLink();
    if (!def || !link || !this.remoteSeat || !this.mgSession) return;
    const slot = this.remoteSeat.slot;
    this.remoteSeat = null;
    this.mgSession.replaceSeat(slot, new NpcSeat(def.createNpc(slot, link.start.difficulty, link.start.seed)));
  }

  /** Shared countdown; `onGo` starts the round (only the host's runner actually advances it). */
  private beginRound(initialView: MinigameViewBase): void {
    this.view.set(initialView);
    this.results.set([]);
    this.newRecord.set(false);
    this.phase.set('countdown');
    this.runCountdown(() => {
      this.phase.set('playing');
      this.runner?.start();
    });
  }

  private runCountdown(onGo: () => void): void {
    const steps = ['3', '2', '1'];
    steps.forEach((label, i) =>
      this.later(i * 800, () => {
        this.countdown.set(label);
        this.audio.playMinigameSfx('count');
      }),
    );
    this.later(steps.length * 800, () => {
      this.countdown.set(this.translate.instant('minigames.go'));
      this.audio.playMinigameSfx('go');
      onGo();
    });
    this.later(steps.length * 800 + 700, () => this.countdown.set(''));
  }

  press(button?: string): void {
    if (this.phase() !== 'playing' || !this.def) return;
    const btn = button ?? this.def.button;
    // Guest: the press travels to the host; the host's view change comes back with the next frame.
    if (this.isMp() && !this.mpLink()!.host) this.mpLink()!.sendInput([{ button: btn, kind: 'down' }]);
    else this.localSeat?.press(btn);
  }

  release(button?: string): void {
    if (!this.def) return;
    const btn = button ?? this.def.button;
    if (this.isMp() && !this.mpLink()!.host) this.mpLink()!.sendInput([{ button: btn, kind: 'up' }]);
    else this.localSeat?.release(btn);
  }

  @HostListener('document:keydown', ['$event'])
  onKeyDown(ev: KeyboardEvent): void {
    if (this.phase() !== 'playing') return;
    const pad = this.padButtons();
    const btn = pad ? PAD_KEYS[ev.code] : ACTION_KEYS.has(ev.key) ? this.def?.button : undefined;
    if (!btn) return;
    ev.preventDefault();
    if (ev.repeat) return;
    this.keysHeld.update((ks) => (ks.includes(btn) ? ks : [...ks, btn]));
    this.press(btn);
  }

  @HostListener('document:keyup', ['$event'])
  onKeyUp(ev: KeyboardEvent): void {
    const pad = this.padButtons();
    const btn = pad ? PAD_KEYS[ev.code] : ACTION_KEYS.has(ev.key) ? this.def?.button : undefined;
    if (!btn) return;
    if (this.phase() === 'playing') ev.preventDefault();
    this.keysHeld.update((ks) => ks.filter((k) => k !== btn));
    this.release(btn);
  }

  private onPad(ev: InputEvent): void {
    if (ev.source !== 'pad' || ev.kind === 'repeat' || this.phase() !== 'playing') return;
    const btn = ev.action === 'confirm' && !this.padButtons() ? this.def?.button : undefined;
    const padBtn = this.padButtons() && isDirection(ev.action) ? ev.action : btn;
    if (!padBtn) return;
    if (ev.kind === 'press') {
      this.keysHeld.update((ks) => (ks.includes(padBtn) ? ks : [...ks, padBtn]));
      this.press(padBtn);
    } else {
      this.keysHeld.update((ks) => ks.filter((k) => k !== padBtn));
      this.release(padBtn);
    }
  }

  again(): void {
    // Multiplayer: a rematch needs both seats to confirm (like a battle's "Revanche").
    if (this.isMp()) {
      this.session.rematch();
      return;
    }
    this.start();
  }

  toIntro(): void {
    this.teardown();
    this.phase.set('intro');
  }

  /** Leave the multiplayer session from the play page (back link / "Anderes Spiel"). */
  leaveMp(): void {
    this.teardown();
    void this.session.leave();
    void this.router.navigateByUrl('/multiplayer');
  }

  /** The host's round ended: hand the ranking to the guest and show the podium. */
  private finish(): void {
    const game = this.game;
    if (!game) return;
    const results = game.results();
    if (this.mpLink()?.host) this.mpLink()!.sendEnd(results);
    this.showResults(results);
  }

  private showResults(results: MinigameResult[]): void {
    const def = this.def;
    if (!def) return;
    const me = results.find((r) => r.slot === this.mySlot());
    // Highscores are a single-player affair.
    if (me && !this.isMp()) this.newRecord.set(this.scores.submit(def.id, me.score, me.species, me.place === 1));
    this.results.set(results);
    this.keysHeld.set([]);
    this.later(900, () => {
      this.phase.set('result');
      this.audio.playMinigameSfx('fanfare');
      this.audio.playCry(results[0].species);
    });
  }

  private initialSpecies(): number {
    if (!this.def) return 0;
    return this.scores.prefs().species[this.def.id] ?? this.def.speciesPool[0];
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private teardown(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.runner?.stop();
    this.runner = null;
    this.sink()?.dispose();
    this.sink.set(null);
    this.localSeat = null;
    this.game = null;
    this.mgSession = null;
    this.remoteSeat = null;
    this.mpPlayer = null;
    this.countdown.set('');
    this.mpSubs?.unsubscribe();
    this.mpSubs = null;
    this.mpLink.set(null);
  }

  ngOnDestroy(): void {
    this.teardown();
    this.restartSub?.unsubscribe();
  }
}
