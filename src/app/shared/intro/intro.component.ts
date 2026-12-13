import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  inject,
  output,
  signal,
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
import { backSpritePath, frontSpritePath, typeColor } from '../../core/models/pokemon.model';
import { AudioService } from '../../core/services/audio.service';
import { FocusNavService } from '../../core/services/focus-nav.service';
import { SettingsService } from '../../core/services/settings.service';

/** Length of the closing fade (and of the music fade-out). */
export const INTRO_FADE_MS = 300;

/**
 * The opening intro overlay (see .omc/plans/opening-intro.md): two rival
 * Pokémon face off in a forest; the opponent attacks with a strong move of its
 * primary type, then the Clash logo slams in. The picture follows the intro
 * theme's clock (`currentTime` while it plays, the wall clock when autoplay is
 * blocked). Any tap, key or pad press skips to the end.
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

  /** Emitted once the overlay has faded out. */
  readonly done = output<void>();

  readonly pair = pickIntroPair();
  readonly backgroundUrl = backgroundUrl(background('forest', timeOfDay(new Date())));
  /** Colour of the opponent's attack: the type of the move it was given. */
  readonly attackColor = typeColor(this.pair.b.types[0]);
  readonly reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  readonly beat = signal<IntroBeat>(this.reduced ? beatAt(INTRO_REDUCED_START_MS) : 'iris');
  readonly shaking = signal(false);
  readonly leaving = signal(false);
  readonly dontShowAgain = signal(false);

  private music: HTMLAudioElement | null = null;
  /** Wall-clock anchor: intro time `ms` was reached at `at` (Date.now()). */
  private anchor = { ms: 0, at: 0 };
  private readonly fired = new Set<IntroCueId>();
  private frame: number | null = null;
  private doneTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const unregister = this.focusNav.register({
      onAction: (ev) => {
        if (ev.kind === 'press') this.skip();
        return true;
      },
    });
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

  @HostListener('document:keydown', ['$event'])
  onKey(ev: KeyboardEvent): void {
    if (ev.target instanceof HTMLInputElement) return;
    this.skip();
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
      case 'move':
        this.audio.playMove(this.pair.b.attack);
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
