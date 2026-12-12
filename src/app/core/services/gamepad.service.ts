import { Injectable, OnDestroy, Signal, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { GamepadMapper, PadSnapshot } from '../input/gamepad-mapper';
import { KeyboardMapper } from '../input/keyboard-mapper';
import { InputEvent } from '../input/ui-action';

/**
 * The Android WebView also turns pad D-pad / A / B into key events; a key event
 * this soon after the same pad action is the duplicate and gets dropped.
 */
export const PAD_KEY_DEDUPE_MS = 80;

/**
 * Single source of UI input from gamepads and the keyboard (see
 * docs/controller-support.md). Polls connected pads with requestAnimationFrame
 * (only while at least one is connected) and maps document key events.
 */
@Injectable({ providedIn: 'root' })
export class GamepadService implements OnDestroy {
  private readonly subject = new Subject<InputEvent>();
  readonly events$: Observable<InputEvent> = this.subject.asObservable();

  private readonly connectedSignal = signal(false);
  readonly connected: Signal<boolean> = this.connectedSignal.asReadonly();

  private readonly padMapper = new GamepadMapper();
  private readonly keyMapper = new KeyboardMapper();
  /** `action:kind` → time of the last pad event, for the Android dedupe. */
  private readonly lastPadEvent = new Map<string, number>();
  private frame: number | null = null;

  private readonly onConnect = (): void => this.refreshConnected();
  private readonly onDisconnect = (): void => this.refreshConnected();
  private readonly onKeyDown = (ev: KeyboardEvent): void => this.handleKey(ev, 'press');
  private readonly onKeyUp = (ev: KeyboardEvent): void => this.handleKey(ev, 'release');

  constructor() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    window.addEventListener('gamepadconnected', this.onConnect);
    window.addEventListener('gamepaddisconnected', this.onDisconnect);
    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    this.refreshConnected();
  }

  ngOnDestroy(): void {
    this.stopPolling();
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    window.removeEventListener('gamepadconnected', this.onConnect);
    window.removeEventListener('gamepaddisconnected', this.onDisconnect);
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    this.subject.complete();
  }

  private pads(): Gamepad[] {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
    return Array.from(navigator.getGamepads() ?? []).filter((p): p is Gamepad => !!p && p.connected !== false);
  }

  private refreshConnected(): void {
    const any = this.pads().length > 0;
    this.connectedSignal.set(any);
    if (any) this.startPolling();
    else {
      this.stopPolling();
      this.padMapper.reset();
    }
  }

  private startPolling(): void {
    if (this.frame !== null || typeof requestAnimationFrame !== 'function') return;
    const tick = (now: number): void => {
      this.frame = requestAnimationFrame(tick);
      this.poll(now);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private stopPolling(): void {
    if (this.frame === null) return;
    cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  private poll(now: number): void {
    const pads = this.pads();
    if (pads.length === 0) return;
    for (const ev of this.padMapper.update(this.merge(pads), now)) {
      this.lastPadEvent.set(`${ev.action}:${ev.kind}`, now);
      this.subject.next(ev);
    }
  }

  /** All pads act as one: a button is held if held on any pad, each axis takes its largest deflection. */
  private merge(pads: readonly Gamepad[]): PadSnapshot {
    if (pads.length === 1) return pads[0];
    const buttons: { pressed: boolean }[] = [];
    const axes: number[] = [];
    for (const pad of pads) {
      pad.buttons.forEach((b, i) => (buttons[i] = { pressed: !!buttons[i]?.pressed || b.pressed }));
      pad.axes.forEach((a, i) => {
        if (Math.abs(a) > Math.abs(axes[i] ?? 0)) axes[i] = a;
      });
    }
    return { buttons, axes };
  }

  private handleKey(ev: KeyboardEvent, kind: 'press' | 'release'): void {
    const mapped = this.keyMapper.map(ev, kind);
    if (!mapped) return;
    // Mapped keys never get their browser default: no page scroll on arrows, and
    // no native Enter / Space activation on top of FocusNavService's click().
    ev.preventDefault();
    const padAt = this.lastPadEvent.get(`${mapped.action}:${mapped.kind}`);
    if (padAt !== undefined && performance.now() - padAt < PAD_KEY_DEDUPE_MS) return;
    this.subject.next(mapped);
  }
}
