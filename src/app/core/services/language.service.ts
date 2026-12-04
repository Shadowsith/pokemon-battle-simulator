import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  DEFAULT_LANGUAGE,
  Language,
  SUPPORTED_LANGUAGES,
  isLanguage,
} from '../models/language.model';
import { SettingsService } from './settings.service';

/**
 * App-level wrapper around ngx-translate: owns the active UI language, keeps
 * it in sync with the persisted {@link SettingsService} choice, and offers a
 * synchronous `t()` for TS-side strings (battle log, notices). Templates use
 * the `translate` pipe and react to language changes automatically.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly translate = inject(TranslateService);
  private readonly settings = inject(SettingsService);
  private readonly document = inject(DOCUMENT);

  /** Languages the user can pick, in display order. */
  readonly languages: readonly Language[] = SUPPORTED_LANGUAGES;

  /** The active UI language. */
  readonly current = signal<Language>(this.settings.language());

  constructor() {
    this.translate.addLangs([...SUPPORTED_LANGUAGES]);
    this.translate.setFallbackLang(DEFAULT_LANGUAGE);
    this.translate.use(this.settings.language());
    // <html lang> follows the UI language, so CSS `hyphens: auto` and screen
    // readers use the right language rules.
    effect(() => (this.document.documentElement.lang = this.current()));
  }

  setLanguage(lang: Language): void {
    if (!isLanguage(lang) || lang === this.current()) return;
    this.translate.use(lang);
    this.settings.setLanguage(lang);
    this.current.set(lang);
  }

  /** Synchronous lookup for strings built in TS (log lines, alerts). */
  t(key: string, params?: Record<string, unknown>): string {
    return this.translate.instant(key, params);
  }
}
