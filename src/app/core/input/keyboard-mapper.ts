import { InputEvent, UiAction, isDirection } from './ui-action';

/** `KeyboardEvent.code` / `.key` → UI action. */
export const KEY_ACTIONS: Readonly<Record<string, UiAction>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  Space: 'confirm',
  Escape: 'back',
  Backspace: 'back',
  KeyM: 'menu',
  PageUp: 'prevTab',
  PageDown: 'nextTab',
};

/** Input types that don't take typed text, so keys still navigate. */
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset']);

/**
 * Maps keyboard events to UI input events. Keys typed into a text field are
 * never mapped, so typing (and caret movement) keeps working.
 */
export class KeyboardMapper {
  map(ev: KeyboardEvent, kind: 'press' | 'release'): InputEvent | null {
    if (ev.ctrlKey || ev.altKey || ev.metaKey) return null;
    const action = KEY_ACTIONS[ev.code] ?? KEY_ACTIONS[ev.key === ' ' ? 'Space' : ev.key];
    if (!action) return null;
    if (this.isTextField(ev.target)) return null;
    if (kind === 'press' && ev.repeat) {
      return isDirection(action) ? { action, kind: 'repeat', source: 'key' } : null;
    }
    return { action, kind, source: 'key' };
  }

  private isTextField(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
    if (target instanceof HTMLTextAreaElement) return true;
    if (target instanceof HTMLElement && target.isContentEditable) return true;
    return !!target.closest('[contenteditable=""], [contenteditable="true"], ion-input, ion-searchbar, ion-textarea');
  }
}
