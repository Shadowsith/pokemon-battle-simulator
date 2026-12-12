import { InputEvent, UiAction, isDirection } from './ui-action';

/** Stick values below this magnitude are ignored. */
export const STICK_DEADZONE = 0.5;
/** Delay between pressing a direction and its first auto-repeat. */
export const REPEAT_DELAY_MS = 400;
/** Interval between further auto-repeats while a direction stays held. */
export const REPEAT_INTERVAL_MS = 120;

/** Standard Gamepad API mapping: button index → UI action. */
export const PAD_BUTTONS: Readonly<Record<number, UiAction>> = {
  0: 'confirm',
  1: 'back',
  4: 'prevTab',
  5: 'nextTab',
  9: 'menu',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};

/** The parts of a `Gamepad` the mapper reads (lets tests pass plain objects). */
export interface PadSnapshot {
  readonly buttons: readonly { readonly pressed: boolean }[];
  readonly axes: readonly number[];
}

/**
 * Turns successive pad snapshots into UI input events: edge detection
 * (press / release), left stick merged with the D-pad, and auto-repeat for held
 * directions. Pure and DOM-free.
 */
export class GamepadMapper {
  private readonly held = new Set<UiAction>();
  private readonly nextRepeatAt = new Map<UiAction, number>();

  update(snapshot: PadSnapshot, nowMs: number): InputEvent[] {
    const down = this.heldActions(snapshot);
    const events: InputEvent[] = [];
    for (const action of down) {
      if (!this.held.has(action)) {
        this.held.add(action);
        events.push({ action, kind: 'press', source: 'pad' });
        if (isDirection(action)) this.nextRepeatAt.set(action, nowMs + REPEAT_DELAY_MS);
        continue;
      }
      const due = this.nextRepeatAt.get(action);
      if (due !== undefined && nowMs >= due) {
        events.push({ action, kind: 'repeat', source: 'pad' });
        this.nextRepeatAt.set(action, nowMs + REPEAT_INTERVAL_MS);
      }
    }
    for (const action of [...this.held]) {
      if (down.has(action)) continue;
      this.held.delete(action);
      this.nextRepeatAt.delete(action);
      events.push({ action, kind: 'release', source: 'pad' });
    }
    return events;
  }

  /** Forgets all held buttons (e.g. when the pad disconnects); emits nothing. */
  reset(): void {
    this.held.clear();
    this.nextRepeatAt.clear();
  }

  private heldActions(snapshot: PadSnapshot): Set<UiAction> {
    const down = new Set<UiAction>();
    for (const [index, action] of Object.entries(PAD_BUTTONS)) {
      if (snapshot.buttons[Number(index)]?.pressed) down.add(action);
    }
    const stick = this.stickDirection(snapshot.axes[0] ?? 0, snapshot.axes[1] ?? 0);
    if (stick) down.add(stick);
    return down;
  }

  /** The dominant left-stick axis, or null inside the deadzone. */
  private stickDirection(x: number, y: number): UiAction | null {
    if (Math.max(Math.abs(x), Math.abs(y)) < STICK_DEADZONE) return null;
    if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right';
    return y < 0 ? 'up' : 'down';
  }
}
