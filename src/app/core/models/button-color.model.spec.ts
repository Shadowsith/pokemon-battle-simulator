import {
  BUTTON_COLOR_SWATCH,
  DEFAULT_BUTTON_COLOR,
  SUPPORTED_BUTTON_COLORS,
  isButtonColor,
} from './button-color.model';

describe('button-color.model', () => {
  it('offers the 13 supported colors in display order', () => {
    expect(SUPPORTED_BUTTON_COLORS).toEqual([
      'green',
      'blue',
      'red',
      'yellow',
      'silver',
      'gold',
      'ruby',
      'sapphire',
      'emerald',
      'diamond',
      'pearl',
      'black',
      'white',
    ]);
  });

  it('accepts only the supported colors', () => {
    for (const color of SUPPORTED_BUTTON_COLORS) {
      expect(isButtonColor(color)).toBeTrue();
    }
    expect(isButtonColor('purple')).toBeFalse();
    expect(isButtonColor('')).toBeFalse();
    expect(isButtonColor(null)).toBeFalse();
    expect(isButtonColor(undefined)).toBeFalse();
    expect(isButtonColor(42)).toBeFalse();
  });

  it('defaults to the current green', () => {
    expect(DEFAULT_BUTTON_COLOR).toBe('green');
  });

  it('has a swatch hex for every supported color', () => {
    for (const color of SUPPORTED_BUTTON_COLORS) {
      expect(BUTTON_COLOR_SWATCH[color]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
