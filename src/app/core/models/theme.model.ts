/** UI themes the user can pick. 'system' follows the OS-level prefers-color-scheme. */
export type Theme = 'light' | 'dark' | 'system';

export const SUPPORTED_THEMES: readonly Theme[] = ['light', 'dark', 'system'];

export const DEFAULT_THEME: Theme = 'system';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** Whether the device currently prefers a dark color scheme. */
export function systemPrefersDark(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Resolves a theme choice to the effective dark/light state. */
export function isDarkTheme(theme: Theme, systemDark: boolean): boolean {
  return theme === 'dark' || (theme === 'system' && systemDark);
}
