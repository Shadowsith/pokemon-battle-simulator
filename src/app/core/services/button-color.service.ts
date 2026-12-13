import { Injectable, inject, signal } from '@angular/core';
import {
  SUPPORTED_BUTTON_COLORS,
  ButtonColor,
  isButtonColor,
} from '../models/button-color.model';
import { SettingsService } from './settings.service';

const CLASS_PREFIX = 'button-color-';

/**
 * Applies the chosen UI element color to the document. Each supported color
 * has a `button-color-<id>` class on <html> whose rules (in
 * `theme/_button-colors.scss`) override the `--ion-color-primary*` and
 * `--app-accent*` variables, so every solid primary `ion-button`, every clear
 * "back" button and every custom UI element (segmented switches, tab groups,
 * selected cards, checkboxes) picks up the color in both light and dark mode.
 * The choice is persisted via {@link SettingsService}.
 */
@Injectable({ providedIn: 'root' })
export class ButtonColorService {
  private readonly settings = inject(SettingsService);

  /** Colors the user can pick, in display order. */
  readonly colors: readonly ButtonColor[] = SUPPORTED_BUTTON_COLORS;

  /** The active button color choice. */
  readonly current = signal<ButtonColor>(this.settings.buttonColor());

  constructor() {
    this.apply();
  }

  setColor(color: ButtonColor): void {
    if (!isButtonColor(color) || color === this.current()) return;
    this.settings.setButtonColor(color);
    this.current.set(color);
    this.apply();
  }

  private apply(): void {
    if (typeof document === 'undefined') return;
    const el = document.documentElement;
    for (const color of SUPPORTED_BUTTON_COLORS) {
      el.classList.remove(CLASS_PREFIX + color);
    }
    el.classList.add(CLASS_PREFIX + this.current());
  }
}
