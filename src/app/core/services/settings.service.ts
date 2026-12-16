import { Injectable, signal } from '@angular/core';
import {
  DEFAULT_BUTTON_COLOR,
  ButtonColor,
  isButtonColor,
} from '../models/button-color.model';
import { Language, browserLanguage, isLanguage } from '../models/language.model';
import { DEFAULT_MUSIC_SOURCE, MusicSource, isMusicSource } from '../models/music-source.model';
import { DEFAULT_THEME, Theme, isTheme } from '../models/theme.model';
import { DEFAULT_TRAINER_AVATAR, isTrainerAvatarId } from '../models/trainer.model';

const TRAINER_AVATAR_KEY = 'pbs.settings.trainerAvatar';
const VOLUME_KEY = 'pbs.settings.volume';
const MUSIC_VOLUME_KEY = 'pbs.settings.musicVolume';
const MUSIC_SOURCE_KEY = 'pbs.settings.musicSource';
const ALLOW_LEGENDARIES_KEY = 'pbs.settings.allowLegendaries';
const ALLOW_DOUBLES_KEY = 'pbs.settings.allowDoubles';
const TRAINER_ARTWORK_KEY = 'pbs.settings.trainerArtwork';
const LANGUAGE_KEY = 'pbs.settings.language';
const THEME_KEY = 'pbs.settings.theme';
const BUTTON_COLOR_KEY = 'pbs.settings.buttonColor';
const SHOW_INTRO_KEY = 'pbs.settings.showIntro';
const ONLINE_NAME_KEY = 'pbs.settings.onlineName';
const DEFAULT_VOLUME = 0.5;

/**
 * Player-facing preferences that outlive a single battle. Persisted to
 * localStorage; falls back to in-memory only when storage is unavailable
 * (private browsing, embedded webviews).
 */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly _trainerAvatar = signal<string>(this.loadTrainerAvatar());
  private readonly _volume = signal<number>(this.loadVolume(VOLUME_KEY));
  private readonly _musicVolume = signal<number>(this.loadVolume(MUSIC_VOLUME_KEY));
  private readonly _musicSource = signal<MusicSource>(this.loadMusicSource());
  private readonly _allowLegendaries = signal<boolean>(this.loadFlag(ALLOW_LEGENDARIES_KEY, true));
  private readonly _allowDoubleBattles = signal<boolean>(this.loadFlag(ALLOW_DOUBLES_KEY, true));
  private readonly _trainerArtwork = signal<boolean>(this.loadFlag(TRAINER_ARTWORK_KEY, false));
  private readonly _language = signal<Language>(this.loadLanguage());
  private readonly _theme = signal<Theme>(this.loadTheme());
  private readonly _buttonColor = signal<ButtonColor>(this.loadButtonColor());
  private readonly _showIntro = signal<boolean>(this.loadFlag(SHOW_INTRO_KEY, true));
  private readonly _onlineName = signal<string>(this.loadOnlineName());

  /** Showdown sprite id of the player's chosen trainer avatar. */
  readonly trainerAvatar = this._trainerAvatar.asReadonly();

  /** Base volume (0-1) for sound effects and cries. */
  readonly volume = this._volume.asReadonly();

  /** Volume (0-1) for the looping battle music. */
  readonly musicVolume = this._musicVolume.asReadonly();

  /** Which battle music folder is used ('original' | 'free-midi' | 'free-ai'). */
  readonly musicSource = this._musicSource.asReadonly();

  /** Whether the random NPC opponent may field Legendary / Mythical Pokémon. */
  readonly allowLegendaries = this._allowLegendaries.asReadonly();

  /** Whether a random battle may roll a double battle (50 % chance). */
  readonly allowDoubleBattles = this._allowDoubleBattles.asReadonly();

  /** Whether trainers are shown as anime artwork (where generated) instead of pixel sprites. */
  readonly trainerArtwork = this._trainerArtwork.asReadonly();

  /** Active UI language ('de' | 'en'). */
  readonly language = this._language.asReadonly();

  /** UI theme choice ('light' | 'dark' | 'system'). */
  readonly theme = this._theme.asReadonly();

  /** UI element color for buttons, switches, tab groups and selection controls. */
  readonly buttonColor = this._buttonColor.asReadonly();

  /** Whether the opening intro plays on a cold start of the start screen. */
  readonly showIntro = this._showIntro.asReadonly();

  /**
   * The player's own online lobby name ('' = none: the lobby then shows the
   * label of the trainer sprite, see `core/multiplayer/online-name`).
   */
  readonly onlineName = this._onlineName.asReadonly();

  setLanguage(value: Language): void {
    if (!isLanguage(value)) return;
    this._language.set(value);
    try {
      localStorage.setItem(LANGUAGE_KEY, value);
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
  }

  setTheme(value: Theme): void {
    if (!isTheme(value)) return;
    this._theme.set(value);
    try {
      localStorage.setItem(THEME_KEY, value);
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
  }

  private loadTheme(): Theme {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (isTheme(saved)) return saved;
    } catch {
      /* ignore - use the default */
    }
    return DEFAULT_THEME;
  }

  setButtonColor(value: ButtonColor): void {
    if (!isButtonColor(value)) return;
    this._buttonColor.set(value);
    try {
      localStorage.setItem(BUTTON_COLOR_KEY, value);
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
  }

  private loadButtonColor(): ButtonColor {
    try {
      const saved = localStorage.getItem(BUTTON_COLOR_KEY);
      if (isButtonColor(saved)) return saved;
    } catch {
      /* ignore - use the default */
    }
    return DEFAULT_BUTTON_COLOR;
  }

  private loadLanguage(): Language {
    try {
      const saved = localStorage.getItem(LANGUAGE_KEY);
      if (isLanguage(saved)) return saved;
    } catch {
      /* ignore - use the default */
    }
    return browserLanguage();
  }

  setAllowLegendaries(value: boolean): void {
    this._allowLegendaries.set(value);
    this.persistFlag(ALLOW_LEGENDARIES_KEY, value);
  }

  setAllowDoubleBattles(value: boolean): void {
    this._allowDoubleBattles.set(value);
    this.persistFlag(ALLOW_DOUBLES_KEY, value);
  }

  setTrainerArtwork(value: boolean): void {
    this._trainerArtwork.set(value);
    this.persistFlag(TRAINER_ARTWORK_KEY, value);
  }

  setShowIntro(value: boolean): void {
    this._showIntro.set(value);
    this.persistFlag(SHOW_INTRO_KEY, value);
  }

  /** Stores the online name trimmed; an empty value clears it. Callers validate. */
  setOnlineName(name: string): void {
    const trimmed = name.trim();
    if (trimmed === this._onlineName()) return;
    this._onlineName.set(trimmed);
    try {
      if (trimmed) localStorage.setItem(ONLINE_NAME_KEY, trimmed);
      else localStorage.removeItem(ONLINE_NAME_KEY);
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
  }

  private loadOnlineName(): string {
    try {
      return localStorage.getItem(ONLINE_NAME_KEY)?.trim() ?? '';
    } catch {
      return '';
    }
  }

  private persistFlag(key: string, value: boolean): void {
    try {
      localStorage.setItem(key, value ? '1' : '0');
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
  }

  private loadFlag(key: string, fallback: boolean): boolean {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) return saved === '1' || saved === 'true';
    } catch {
      /* ignore - use the default */
    }
    return fallback;
  }

  setVolume(value: number): void {
    this._volume.set(this.persistVolume(VOLUME_KEY, value));
  }

  setMusicVolume(value: number): void {
    this._musicVolume.set(this.persistVolume(MUSIC_VOLUME_KEY, value));
  }

  setMusicSource(value: MusicSource): void {
    if (!isMusicSource(value)) return;
    this._musicSource.set(value);
    try {
      localStorage.setItem(MUSIC_SOURCE_KEY, value);
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
  }

  private loadMusicSource(): MusicSource {
    try {
      const saved = localStorage.getItem(MUSIC_SOURCE_KEY);
      if (isMusicSource(saved)) return saved;
    } catch {
      /* ignore - use the default */
    }
    return DEFAULT_MUSIC_SOURCE;
  }

  private persistVolume(key: string, value: number): number {
    const clamped = Math.max(0, Math.min(1, value));
    try {
      localStorage.setItem(key, String(clamped));
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
    return clamped;
  }

  private loadVolume(key: string): number {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) {
        const n = Number(saved);
        if (Number.isFinite(n) && n >= 0 && n <= 1) return n;
      }
    } catch {
      /* ignore - use the default */
    }
    return DEFAULT_VOLUME;
  }

  setTrainerAvatar(id: string): void {
    if (!isTrainerAvatarId(id) || id === this._trainerAvatar()) return;
    this._trainerAvatar.set(id);
    try {
      localStorage.setItem(TRAINER_AVATAR_KEY, id);
    } catch {
      /* storage unavailable - keep the choice in memory for this session */
    }
  }

  private loadTrainerAvatar(): string {
    try {
      const saved = localStorage.getItem(TRAINER_AVATAR_KEY);
      if (saved && isTrainerAvatarId(saved)) return saved;
    } catch {
      /* ignore - use the default */
    }
    return DEFAULT_TRAINER_AVATAR;
  }
}
