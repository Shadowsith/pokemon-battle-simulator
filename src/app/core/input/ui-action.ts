/**
 * Shared contract for controller / keyboard navigation (see docs/controller-support.md).
 *
 * Every input source (gamepad, keyboard) is reduced to a small set of UI actions.
 * Pages and services only ever see {@link InputEvent}s, never raw pad buttons or keys.
 */

/** A navigation action, independent of the device that produced it. */
export type UiAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  /** Bottom face button (A / Cross), Enter, Space. */
  | 'confirm'
  /** Right face button (B / Circle), Escape, Backspace. */
  | 'back'
  /** Start, or the M key. */
  | 'menu'
  /** L1 / PageUp. */
  | 'prevTab'
  /** R1 / PageDown. */
  | 'nextTab';

/** The four direction actions. */
export type UiDirection = Extract<UiAction, 'up' | 'down' | 'left' | 'right'>;

export const UI_DIRECTIONS: readonly UiDirection[] = ['up', 'down', 'left', 'right'];

export function isDirection(action: UiAction): action is UiDirection {
  return (UI_DIRECTIONS as readonly UiAction[]).includes(action);
}

/**
 * `press` = the button went down, `repeat` = auto-repeat while held (directions only),
 * `release` = the button went up.
 */
export type InputEventKind = 'press' | 'repeat' | 'release';

export type InputSource = 'pad' | 'key';

export interface InputEvent {
  readonly action: UiAction;
  readonly kind: InputEventKind;
  readonly source: InputSource;
}

/**
 * A page-level hook into navigation, registered with `FocusNavService.register()`.
 * Handlers form a stack: the most recently registered one is asked first.
 * `onAction` returns `true` when it handled the event, which skips the default
 * behaviour (spatial focus move / click / back fallback).
 */
export interface PadHandler {
  onAction(ev: InputEvent): boolean;
}
