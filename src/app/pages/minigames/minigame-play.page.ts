import { Component, HostListener, OnDestroy, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import '../../shared/icons';
import { randomSeed } from '../../core/battle/engine/rng';
import { CutView } from '../../core/minigames/cut/cut-game';
import { DynamoView } from '../../core/minigames/dynamo/dynamo-game';
import { GrabView } from '../../core/minigames/grab/grab-game';
import { HardenView } from '../../core/minigames/harden/harden-game';
import { RepeatView } from '../../core/minigames/repeat/repeat-game';
import { SnoreView } from '../../core/minigames/snore/snore-game';
import { MinigameDef, minigameById, soloSetup } from '../../core/minigames/minigame-registry';
import { MinigameGame, MinigameStateBase } from '../../core/minigames/minigame-game';
import { MinigameSession } from '../../core/minigames/minigame-session';
import { MinigameDifficulty, MinigameResult, MinigameViewBase } from '../../core/minigames/minigame-types';
import { LocalSeat, NpcSeat, SeatController } from '../../core/minigames/seat-controller';
import { AudioService } from '../../core/services/audio.service';
import { MinigameScoreService } from '../../core/services/minigame-score.service';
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

  readonly def: MinigameDef | undefined = minigameById(this.route.snapshot.paramMap.get('id'));

  readonly phase = signal<Phase>('intro');
  readonly species = signal<number>(this.initialSpecies());
  readonly difficulty = computed(() => this.scores.prefs().difficulty);
  readonly record = computed(() => (this.def ? this.scores.scores()[this.def.id] : undefined));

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

  readonly effects = computed(() => this.sink()?.effects() ?? []);

  constructor() {
    if (!this.def) this.router.navigateByUrl('/minigames');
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
    const session = new MinigameSession(game, seats, sink);
    this.game = game;
    this.runner = new MinigameRunner(
      session,
      PLAYER_SLOT,
      (v) => this.view.set(v),
      () => this.finish(),
    );
    this.view.set(game.view(PLAYER_SLOT));
    this.results.set([]);
    this.newRecord.set(false);
    this.phase.set('countdown');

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
      this.phase.set('playing');
      this.runner?.start();
    });
    this.later(steps.length * 800 + 700, () => this.countdown.set(''));
  }

  press(button?: string): void {
    if (this.phase() !== 'playing' || !this.def) return;
    this.localSeat?.press(button ?? this.def.button);
  }

  release(button?: string): void {
    if (!this.def) return;
    this.localSeat?.release(button ?? this.def.button);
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

  again(): void {
    this.start();
  }

  toIntro(): void {
    this.teardown();
    this.phase.set('intro');
  }

  private finish(): void {
    const game = this.game;
    const def = this.def;
    if (!game || !def) return;
    const results = game.results();
    const me = results.find((r) => r.slot === PLAYER_SLOT)!;
    this.newRecord.set(this.scores.submit(def.id, me.score, me.species, me.place === 1));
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
    this.countdown.set('');
  }

  ngOnDestroy(): void {
    this.teardown();
  }
}
