import { Injectable, effect, inject } from '@angular/core';
import { MusicSource } from '../models/music-source.model';
import { SettingsService } from './settings.service';

/** Special-fight music: arena_gen<N> (gym leaders), elite4_gen<N> (Elite Four). */
export type BattleMusicTheme = 'arena' | 'elite4';

const MUSIC_GENS = [1, 2, 3, 4, 5, 6];

/** Folder of the battle music per music source (see the original folder's README before a public release). */
const MUSIC_DIRS: Record<MusicSource, string> = {
  original: 'assets/sounds/music/original',
  'free-midi': 'assets/sounds/music/free/midi',
  'free-ai': 'assets/sounds/music/free/ai-generated',
};

/** File-name suffix the AI-generated tracks carry in their folder. */
const AI_FILE_SUFFIX = '_ai_suno';

/** Battle themes (one is picked at random per normal battle); resolved under the active music source's folder. */
const BATTLE_TRACKS = MUSIC_GENS.map((g) => `battle_gen${g}`);

/** The opening intro's one-shot theme (free-midi only, independent of the music source). */
const INTRO_THEME_URL = 'assets/sounds/music/free/midi/intro_clash.mp3';

/** Every track name; the browser can't list the music folders, so they are hardcoded here. */
export const MUSIC_TRACKS: readonly string[] = [
  ...BATTLE_TRACKS,
  ...MUSIC_GENS.map((g) => `arena_gen${g}`),
  ...MUSIC_GENS.map((g) => `elite4_gen${g}`)
];

/**
 * Plays move / cry / misc sound files under assets/sounds/. Move files are
 * named after the move's canonical @pkmn/sim id (e.g. "solarbeam.mp3") in
 * assets/sounds/moves/; a self-made version of the same name in
 * assets/sounds/moves/free/ is preferred when it exists. Every clip is scaled by the base volume from
 * {@link SettingsService}. Missing files fail silently.
 *
 * Also owns the looping battle music ({@link startBattleMusic} /
 * {@link stopBattleMusic}), scaled by the separate music volume setting.
 */
@Injectable({ providedIn: 'root' })
export class AudioService {
  private readonly settings = inject(SettingsService);

  /** The currently looping battle theme, if any. */
  private music: HTMLAudioElement | null = null;

  /** The track list the current music was started with, so a source switch can restart it. */
  private musicTracks: string[] = [];

  /** The playing intro theme, if any (see {@link playIntroTheme}). */
  private intro: HTMLAudioElement | null = null;

  /** Clip files that failed to load; skipped on later plays. */
  private readonly missing = new Set<string>();

  /** Shared context for the synthesized chimes (item use, revive). */
  private audioCtx: AudioContext | null = null;

  constructor() {
    // Keep a playing track in sync with the music-volume slider.
    effect(() => {
      const v = this.settings.musicVolume();
      if (this.music) this.music.volume = v;
    });
    // Restart a playing track in the newly selected music folder (not on the effect's first run).
    let source = this.settings.musicSource();
    effect(() => {
      const next = this.settings.musicSource();
      if (next === source) return;
      source = next;
      if (this.music && this.musicTracks.length) this.playMusic(this.musicTracks);
    });
  }

  /**
   * Start a battle theme on loop, replacing any track already playing.
   * With a `theme` (gym leader / Elite Four fight) the generation's
   * `<theme>_gen<N>` track is tried first, then `battle_gen<N>`, then a random
   * battle theme - each step only taken if the previous file fails to load.
   * Without one, a random battle theme plays. Returns the track that was
   * picked first (the replay header records it, so a replay sounds the same).
   */
  startBattleMusic(special?: { theme: BattleMusicTheme; gen: number }): string {
    this.stopBattleMusic();
    const random = BATTLE_TRACKS[Math.floor(Math.random() * BATTLE_TRACKS.length)];
    const tracks = special
      ? [`${special.theme}_gen${special.gen}`, `battle_gen${special.gen}`, random]
      : [random];
    this.playMusic(tracks);
    return tracks[0];
  }

  /** Loop one specific track (a {@link MUSIC_TRACKS} name), replacing any track already playing. */
  playMusicTrack(track: string): void {
    this.stopBattleMusic();
    this.playMusic([track]);
  }

  /** Loop the first track of `tracks` that loads, moving on when a file is missing. */
  private playMusic(tracks: string[]): void {
    this.releaseMusic();
    this.musicTracks = tracks;
    const [track, ...rest] = tracks;
    if (!track) return;
    const audio = new Audio(this.musicUrl(track));
    audio.loop = true;
    audio.volume = this.settings.musicVolume();
    audio.addEventListener('error', () => {
      if (this.music === audio) this.playMusic(rest);
    });
    this.music = audio;
    audio.play().catch(() => {
      /* autoplay blocked or file missing - a missing file is handled by the error listener */
    });
  }

  /** Full URL of a track under the active music source's folder. */
  private musicUrl(track: string): string {
    const source = this.settings.musicSource();
    const file = source === 'free-ai' ? `${track}${AI_FILE_SUFFIX}.mp3` : `${track}.mp3`;
    return `${MUSIC_DIRS[source]}/${file}`;
  }

  /** Stop and release the looping battle theme. */
  stopBattleMusic(): void {
    this.releaseMusic();
    this.musicTracks = [];
  }

  /** Pause and drop the current music element, so only one track can ever be playing. */
  private releaseMusic(): void {
    if (!this.music) return;
    const old = this.music;
    this.music = null;
    old.pause();
    old.src = '';
  }

  /**
   * Play the opening intro's theme once from `startSec`, stopping any battle music first.
   * Returns the element so the intro can follow its `currentTime`; when autoplay is
   * blocked it stays `paused` and the intro runs on the wall clock instead.
   */
  playIntroTheme(startSec = 0): HTMLAudioElement | null {
    this.stopBattleMusic();
    this.stopIntro();
    try {
      const audio = new Audio(INTRO_THEME_URL);
      audio.loop = false;
      audio.volume = this.settings.musicVolume();
      if (startSec > 0) audio.currentTime = startSec;
      this.intro = audio;
      audio.play().catch(() => {
        /* autoplay blocked or file missing - the intro falls back to the wall clock */
      });
      return audio;
    } catch {
      return null;
    }
  }

  /** Fade the intro theme out over `ms` and release it. */
  fadeOutIntroTheme(ms = 300): void {
    const audio = this.intro;
    if (!audio) return;
    this.intro = null;
    const start = audio.volume;
    const t0 = performance.now();
    const step = (): void => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      audio.volume = start * (1 - k);
      if (k < 1) setTimeout(step, 30);
      else this.release(audio);
    };
    if (ms > 0 && !audio.paused) step();
    else this.release(audio);
  }

  private stopIntro(): void {
    if (this.intro) this.release(this.intro);
    this.intro = null;
  }

  private release(audio: HTMLAudioElement): void {
    audio.pause();
    audio.src = '';
  }

  playMove(showdownId?: string): void {
    if (showdownId) this.play(this.moveSources(showdownId));
  }

  /**
   * A Pokémon's cry. When `faint` is set the cry is slowed and pitched down
   * for the classic "wound-down" fainting sound.
   */
  playCry(dexId: number, faint = false): void {
    this.play([`assets/sounds/cries/${dexId}.mp3`], faint);
  }

  /** The pop of a Poké Ball springing open as a Pokémon is released. */
  playBallOpen(): void {
    this.play(this.miscSources('ball_open'));
  }

  /** The whir of a Poké Ball recalling a Pokémon to its ball. */
  playBallReturn(): void {
    this.play(this.miscSources('ball_return'));
  }

  /**
   * Impact sound keyed by the type-effectiveness multiplier:
   * `> 1` super effective, `< 1` not very effective, `1` normal, `0` (immune) silent.
   */
  playHit(effectiveness: number): void {
    const file =
      effectiveness > 1
        ? 'hit-super-effective'
        : effectiveness > 0 && effectiveness < 1
          ? 'hit-weak-not-very-effective'
          : effectiveness === 1
            ? 'hit-normal-damage'
            : null;
    if (file) this.play(this.moveSources(file));
  }

  /** A minigame sound effect (`mg_<id>`, synthesized into assets/sounds/misc/free/). */
  playMinigameSfx(id: string): void {
    this.play(this.miscSources(`mg_${id}`));
  }

  /** A short synthesized chime when a bag item is used (no asset file). */
  playItemUse(): void {
    this.chime([523.25, 783.99], 0.09);
  }

  /** A rising arpeggio when a fainted Pokémon is revived. */
  playItemRevive(): void {
    this.chime([392, 523.25, 659.25, 783.99], 0.11);
  }

  /** Play `freqs` as a small sine arpeggio, scaled by the base volume. */
  private chime(freqs: number[], step: number): void {
    try {
      this.audioCtx ??= new AudioContext();
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') void ctx.resume();
      const vol = Math.max(0.01, this.settings.volume() * 0.5);
      const t0 = ctx.currentTime + 0.01;
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = f;
        const at = t0 + i * step;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(vol, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + step * 2.4);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + step * 2.6);
      });
    } catch {
      /* no audio context available - stay silent */
    }
  }

  /** A misc clip: the self-made free version first, the regular clip as fallback. */
  private miscSources(file: string): string[] {
    return [`assets/sounds/misc/free/${file}.mp3`, `assets/sounds/misc/${file}.mp3`];
  }

  /** A move clip: the self-made free version first, the regular clip as fallback. */
  private moveSources(file: string): string[] {
    return [`assets/sounds/moves/free/${file}.mp3`, `assets/sounds/moves/${file}.mp3`];
  }

  /**
   * Play the first of `sources` that loads. A source that failed once is
   * remembered and skipped from then on, so missing files are requested only once.
   */
  private play(sources: string[], faint = false): void {
    const [src, ...rest] = sources.filter((s) => !this.missing.has(s));
    if (!src) return;
    const audio = new Audio(src);
    audio.volume = this.settings.volume();
    if (faint) {
      audio.playbackRate = 0.55;
      (audio as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = false;
    }
    audio.addEventListener('error', () => {
      this.missing.add(src);
      this.play(rest, faint);
    });
    audio.play().catch(() => {
      /* autoplay blocked or file missing - a missing file is handled by the error listener */
    });
  }
}
