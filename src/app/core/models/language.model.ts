/** UI languages the app ships with. German is the default (game content is German-first). */
export type Language = 'de' | 'en';

export const SUPPORTED_LANGUAGES: readonly Language[] = ['de', 'en'];

export const DEFAULT_LANGUAGE: Language = 'de';

export function isLanguage(value: unknown): value is Language {
  return value === 'de' || value === 'en';
}

/** The browser's preferred language if we support it, else the default. */
export function browserLanguage(): Language {
  const nav = typeof navigator !== 'undefined' ? (navigator.language ?? '').slice(0, 2) : '';
  return isLanguage(nav) ? nav : DEFAULT_LANGUAGE;
}

/**
 * Synchronous translation lookup `(key, params) => string`, as provided by
 * LanguageService. Pure (Angular-free) core code takes this as a parameter so
 * it can build translated log lines without depending on Angular.
 */
export type Translator = (key: string, params?: Record<string, unknown>) => string;
