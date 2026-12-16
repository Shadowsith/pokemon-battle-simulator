import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { background, backgroundUrl, timeOfDay } from '../../core/battle/battle-background';
import {
  INTRO_CUES,
  INTRO_REDUCED_START_MS,
  IntroBeat,
  IntroCueId,
  IntroMon,
  beatAt,
  pickIntroPair,
} from '../../core/intro/intro-timeline';
import { KeyboardMapper } from '../../core/input/keyboard-mapper';
import { InputEvent, isDirection } from '../../core/input/ui-action';
import { backSpritePath, frontSpritePath, typeColor } from '../../core/models/pokemon.model';
import { AudioService } from '../../core/services/audio.service';
import { FocusNavService } from '../../core/services/focus-nav.service';
import { SettingsService } from '../../core/services/settings.service';
import { IntroAttacks } from './intro-attacks';

/** Length of the closing fade (and of the music fade-out). */
export const INTRO_FADE_MS = 300;

/** Unscaled height of the attack stage, as the battle field (the move animations are drawn for it). */
const STAGE_HEIGHT = 300;
/** Unscaled minimum width of the attack stage (portrait screens). */
const STAGE_MIN_WIDTH = 360;

/** Class of the control the pad / arrow keys moved to (the app-wide focus ring). */
const PAD_FOCUSED = 'pad-focused';

/**
 * Size of the over-the-shoulder stage: the move animations are laid out in
 * battle-field pixels, so the stage is a `.field` of about 300 px height (or
 * 360 px width in portrait) scaled up by `k` to fill the `vw` × `vh` screen.
 */
export function introStageSize(vw: number, vh: number): { w: number; h: number; k: number } {
  const k = Math.min(vw / STAGE_MIN_WIDTH, vh / STAGE_HEIGHT) || 1;
  return { w: vw / k, h: vh / k, k };
}

const keyboard = new KeyboardMapper();

/**
 * The opening intro overlay (see .omc/plans/opening-intro.md): two rival
 * Pokémon face off in a forest, each attacks with a strong move of its primary
 * type (the battle's own move animation), then the Clash logo slams in. The
 * picture follows the intro theme's clock (`currentTime` while it plays, the
 * wall clock when autoplay is blocked). Any tap, key or pad press skips to the
 * end, except Tab / pad directions, which move to the two controls.
 */
@Component({
  selector: 'app-intro',
  imports: [TranslatePipe],
  templateUrl: './intro.component.html',
  styleUrl: './intro.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntroComponent implements OnInit {
  private readonly audio = inject(AudioService);
  private readonly settings = inject(SettingsService);
  private readonly focusNav = inject(FocusNavService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly attacks = inject(IntroAttacks);

  /** Emitted once the overlay has faded out. */
  readonly done = output<void>();

  readonly pair = pickIntroPair();
  readonly backgroundUrl = backgroundUrl(background('forest', timeOfDay(new Date())));
  readonly reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  readonly beat = signal<IntroBeat>(this.reduced ? beatAt(INTRO_REDUCED_START_MS) : 'iris');
  readonly shaking = signal(false);
  readonly leaving = signal(false);
  readonly dontShowAgain = signal(false);
  /** Size and scale of the attack stage (see {@link introStageSize}). */
  readonly stage = signal(this.measureStage());

  private readonly stageEl = viewChild.required<ElementRef<HTMLElement>>('stageField');
  private readonly fxEl = viewChild.required<ElementRef<HTMLElement>>('fx');
  private readonly screenFxEl = viewChild.required<ElementRef<HTMLElement>>('screenFx');
  private readonly ownEl = viewChild.required<ElementRef<HTMLElement>>('own');
  private readonly foeEl = viewChild.required<ElementRef<HTMLElement>>('foe');
  private readonly checkboxEl = viewChild.required<ElementRef<HTMLInputElement>>('checkbox');
  private readonly skipEl = viewChild.required<ElementRef<HTMLButtonElement>>('skipButton');

  private music: HTMLAudioElement | null = null;
  /** Wall-clock anchor: intro time `ms` was reached at `at` (Date.now()). */
  private anchor = { ms: 0, at: 0 };
  private readonly fired = new Set<IntroCueId>();
  private frame: number | null = null;
  private doneTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const unregister = this.focusNav.register({ onAction: (ev) => this.onPad(ev) });
    this.destroyRef.onDestroy(() => {
      unregister();
      this.stopLoop();
      if (this.doneTimer !== null) clearTimeout(this.doneTimer);
      if (!this.leaving()) this.audio.fadeOutIntroTheme(0);
    });
  }

  ngOnInit(): void {
    const start = this.reduced ? INTRO_REDUCED_START_MS : 0;
    for (const cue of INTRO_CUES) if (cue.at < start) this.fired.add(cue.id);
    this.anchor = { ms: start, at: Date.now() };
    this.music = this.audio.playIntroTheme(start / 1000);
    if (!this.reduced) this.attacks.preload();
    this.frame = requestAnimationFrame(this.tick);
  }

  front(mon: IntroMon): string {
    return frontSpritePath(mon.id);
  }

  back(mon: IntroMon): string {
    return backSpritePath(mon.id);
  }

  /** Colour band of a Pokémon in the face-off close-up (its type colours). */
  band(mon: IntroMon): string {
    const [first, second = first] = mon.types.map(typeColor);
    return `linear-gradient(135deg, ${first} 0%, ${first} 55%, ${second} 100%)`;
  }

  /**
   * Keys the app maps to UI actions (arrows, Enter, Space, Escape …) reach the
   * intro as pad events ({@link onPad}). Tab cycles through the two controls
   * and stays inside the overlay; any other key skips.
   */
  @HostListener('document:keydown', ['$event'])
  onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Tab') {
      ev.preventDefault();
      this.moveFocus(ev.shiftKey ? -1 : 1);
      return;
    }
    if (keyboard.map(ev, 'press')) return;
    this.skip();
  }

  @HostListener('window:resize')
  onResize(): void {
    this.stage.set(this.measureStage());
  }

  /** Jump straight to the end: fade the overlay and the music out. */
  skip(): void {
    this.finish();
  }

  /** Clicks on the controls must not count as a skip of the whole overlay. */
  keep(ev: Event): void {
    ev.stopPropagation();
  }

  onDontShowAgain(ev: Event): void {
    this.dontShowAgain.set((ev.target as HTMLInputElement).checked);
  }

  onSkipButton(ev: Event): void {
    ev.stopPropagation();
    this.skip();
  }

  /** A sprite that fails to load ends the intro. */
  onSpriteError(): void {
    this.finish();
  }

  /**
   * Pad (and mapped key) input: a direction moves to the checkbox (left / up)
   * or the skip button (right / down), confirm activates the control that has
   * focus; every other press, and confirm without a focused control, skips.
   */
  private onPad(ev: InputEvent): boolean {
    if (ev.kind === 'release') return true;
    if (isDirection(ev.action)) {
      this.focusControl(ev.action === 'left' || ev.action === 'up' ? 0 : 1);
      return true;
    }
    if (ev.kind !== 'press') return true;
    const focused = this.focusedControl();
    if (ev.action === 'confirm' && focused) focused.click();
    else this.skip();
    return true;
  }

  private controls(): HTMLElement[] {
    return [this.checkboxEl().nativeElement, this.skipEl().nativeElement];
  }

  private focusedControl(): HTMLElement | null {
    const active = typeof document === 'undefined' ? null : document.activeElement;
    return this.controls().find((el) => el === active) ?? null;
  }

  /** Tab order: from the focused control `step` on, wrapping; the first Tab lands on the checkbox. */
  private moveFocus(step: 1 | -1): void {
    const controls = this.controls();
    const current = this.focusedControl();
    const index = current ? controls.indexOf(current) : step > 0 ? -1 : controls.length;
    this.focusControl((index + step + controls.length) % controls.length);
  }

  private focusControl(index: number): void {
    this.controls().forEach((el, i) => {
      el.classList.toggle(PAD_FOCUSED, i === index);
      if (i === index) el.focus({ preventScroll: true });
    });
  }

  private measureStage(): { w: number; h: number; k: number } {
    return typeof window === 'undefined'
      ? introStageSize(STAGE_MIN_WIDTH, STAGE_HEIGHT)
      : introStageSize(window.innerWidth, window.innerHeight);
  }

  private readonly tick = (): void => {
    this.frame = null;
    if (this.leaving()) return;
    const ms = this.now();
    this.beat.set(beatAt(ms));
    for (const cue of INTRO_CUES) {
      if (ms < cue.at || this.fired.has(cue.id)) continue;
      this.fired.add(cue.id);
      this.fire(cue.id);
    }
    if (!this.leaving()) this.frame = requestAnimationFrame(this.tick);
  };

  /** Intro time in ms: the music's position while it plays (or loads), else the wall clock. */
  private now(): number {
    const wall = Date.now();
    const m = this.music;
    if (m && !m.paused && !m.error) {
      const ms = m.ended ? Number.POSITIVE_INFINITY : Math.max(this.anchor.ms, m.currentTime * 1000);
      this.anchor = { ms, at: wall };
      return ms;
    }
    if (m?.ended) return Number.POSITIVE_INFINITY;
    return this.anchor.ms + (wall - this.anchor.at);
  }

  private fire(id: IntroCueId): void {
    switch (id) {
      case 'cryA':
        this.audio.playCry(this.pair.a.id);
        break;
      case 'cryB':
        this.audio.playCry(this.pair.b.id);
        break;
      case 'attackA':
        this.attack(this.pair.a, this.ownEl(), this.foeEl());
        break;
      case 'attackB':
        this.attack(this.pair.b, this.foeEl(), this.ownEl());
        break;
      case 'shake':
        if (!this.reduced) this.shaking.set(true);
        break;
      case 'end':
        this.finish();
        break;
      default:
        // the flash and the logo are drawn by the beat classes
        break;
    }
  }

  /** `mon` attacks with its move: the move's sound and battle animation, then the hit. */
  private attack(mon: IntroMon, launch: ElementRef<HTMLElement>, target: ElementRef<HTMLElement>): void {
    this.audio.playMove(mon.attack);
    void this.attacks
      .play(mon.attack, {
        fieldEl: this.stageEl().nativeElement,
        fxEl: this.fxEl().nativeElement,
        screenFxEl: this.screenFxEl().nativeElement,
        launchEl: launch.nativeElement,
        targetEl: target.nativeElement,
      })
      .then((hit) => {
        if (hit && !this.leaving()) this.audio.playHit(1);
      });
  }

  private finish(): void {
    if (this.leaving()) return;
    this.leaving.set(true);
    this.stopLoop();
    if (this.dontShowAgain()) this.settings.setShowIntro(false);
    this.audio.fadeOutIntroTheme(INTRO_FADE_MS);
    this.doneTimer = setTimeout(() => {
      this.doneTimer = null;
      this.done.emit();
    }, INTRO_FADE_MS);
  }

  private stopLoop(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}
