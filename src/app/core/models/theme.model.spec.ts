import { DEFAULT_THEME, SUPPORTED_THEMES, isDarkTheme, isTheme } from './theme.model';

describe('theme.model', () => {
  it('accepts only the supported themes', () => {
    expect(SUPPORTED_THEMES).toEqual(['light', 'dark', 'system']);
    expect(isTheme('light')).toBeTrue();
    expect(isTheme('dark')).toBeTrue();
    expect(isTheme('system')).toBeTrue();
    expect(isTheme('blue')).toBeFalse();
    expect(isTheme(null)).toBeFalse();
    expect(isTheme(undefined)).toBeFalse();
  });

  it('defaults to following the system setting', () => {
    expect(DEFAULT_THEME).toBe('system');
  });

  it('resolves light/dark explicitly and system via the OS preference', () => {
    expect(isDarkTheme('light', true)).toBeFalse();
    expect(isDarkTheme('light', false)).toBeFalse();
    expect(isDarkTheme('dark', true)).toBeTrue();
    expect(isDarkTheme('dark', false)).toBeTrue();
    expect(isDarkTheme('system', true)).toBeTrue();
    expect(isDarkTheme('system', false)).toBeFalse();
  });
});
