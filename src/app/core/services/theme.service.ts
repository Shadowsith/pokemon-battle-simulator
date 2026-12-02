import { Injectable, inject, signal } from '@angular/core';
import {
  SUPPORTED_THEMES,
  Theme,
  isDarkTheme,
  isTheme,
  systemPrefersDark,
} from '../models/theme.model';
import { SettingsService } from './settings.service';

const DARK_PALETTE_CLASS = 'ion-palette-dark';
const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Applies the UI theme to the document. Ionic's dark palette
 * (`palettes/dark.class.css`) is scoped to the `ion-palette-dark` class, so
 * toggling that class on the root element switches every Ionic component
 * between the light and dark palettes. 'system' follows the OS setting and
 * re-applies live when it changes. The choice is persisted via
 * {@link SettingsService}.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly settings = inject(SettingsService);

  /** Themes the user can pick, in display order. */
  readonly themes: readonly Theme[] = SUPPORTED_THEMES;

  /** The active theme choice. */
  readonly current = signal<Theme>(this.settings.theme());

  /** Whether the dark palette is currently applied. */
  readonly dark = signal<boolean>(this.resolveDark(this.current()));

  private readonly media = typeof matchMedia !== 'undefined' ? matchMedia(DARK_QUERY) : null;

  constructor() {
    this.media?.addEventListener('change', () => this.apply());
    this.apply();
  }

  setTheme(theme: Theme): void {
    if (!isTheme(theme) || theme === this.current()) return;
    this.settings.setTheme(theme);
    this.current.set(theme);
    this.apply();
  }

  private apply(): void {
    const dark = this.resolveDark(this.current());
    this.dark.set(dark);
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle(DARK_PALETTE_CLASS, dark);
  }

  private resolveDark(theme: Theme): boolean {
    return isDarkTheme(theme, this.media ? this.media.matches : systemPrefersDark());
  }
}
