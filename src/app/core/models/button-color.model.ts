/**
 * Colors the user can pick for the app's UI elements: the colored (solid)
 * buttons and "back" buttons, segmented switches and tab groups, selected
 * cards/rows and checkbox ticks. Applied as a `button-color-<id>` class on
 * <html>, which overrides the `--ion-color-primary*` and `--app-accent*`
 * variables (see theme/_button-colors.scss).
 */
export type ButtonColor =
  | 'green'
  | 'blue'
  | 'red'
  | 'yellow'
  | 'silver'
  | 'gold'
  | 'ruby'
  | 'sapphire'
  | 'emerald'
  | 'diamond'
  | 'pearl'
  | 'black'
  | 'white';

export const SUPPORTED_BUTTON_COLORS: readonly ButtonColor[] = [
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
];

export const DEFAULT_BUTTON_COLOR: ButtonColor = 'green';

export function isButtonColor(value: unknown): value is ButtonColor {
  return typeof value === 'string' && (SUPPORTED_BUTTON_COLORS as readonly string[]).includes(value);
}

/** Swatch hex (light-mode base) shown in the settings color picker. */
export const BUTTON_COLOR_SWATCH: Record<ButtonColor, string> = {
  green: '#3b6d11',
  blue: '#3c6cb4',
  red: '#c0392b',
  yellow: '#d4a017',
  silver: '#9aa5b1',
  gold: '#d4af37',
  ruby: '#9b111e',
  sapphire: '#0f52ba',
  emerald: '#046a38',
  diamond: '#e6dfae',
  pearl: '#e8dcc8',
  black: '#1a1a1a',
  white: '#ffffff',
};
