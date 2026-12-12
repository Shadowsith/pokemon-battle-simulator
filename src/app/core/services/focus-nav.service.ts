import { DestroyRef, Injectable, Signal, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { pickNext } from '../input/spatial-nav';
import { InputEvent, PadHandler, UiDirection, isDirection } from '../input/ui-action';
import { GamepadService } from './gamepad.service';

/** Everything that can take pad focus. */
const FOCUSABLE = [
  'button',
  'a[href]',
  'ion-button',
  'ion-back-button',
  'ion-item[button]',
  'ion-select',
  'ion-range',
  'ion-segment-button',
  'input:not([type=hidden])',
  'select',
  'textarea',
  '[tabindex]:not([tabindex="-1"])',
  '[data-pad-focusable]',
].join(', ');

/** Elements a "back" press clicks when no page handler took it (after `[data-pad-back]`). */
const BACK_TARGETS = 'ion-back-button, .back-link';

/** Root class while the user navigates with pad / keys; the focus ring only shows then. */
const NAV_CLASS = 'pad-nav';
const FOCUSED_CLASS = 'pad-focused';

/**
 * Generic controller / keyboard navigation (see docs/controller-support.md):
 * moves a focus ring spatially through the focusables of the current scope,
 * clicks on confirm and goes back on back. Pages hook in with `register()`.
 */
@Injectable({ providedIn: 'root' })
export class FocusNavService {
  private readonly router = inject(Router, { optional: true });

  private readonly navModeSignal = signal(false);
  readonly navMode: Signal<boolean> = this.navModeSignal.asReadonly();

  /** Registered page handlers; the last one is asked first. */
  private readonly handlers: PadHandler[] = [];
  /** The element carrying the `pad-focused` class. */
  private focused: HTMLElement | null = null;

  private readonly onPointer = (): void => this.setNavMode(false);

  constructor() {
    const sub = inject(GamepadService).events$.subscribe((ev) => this.handle(ev));
    const routeSub = this.router?.events.subscribe((ev) => {
      if (ev instanceof NavigationEnd && this.navModeSignal()) this.refocusSoon();
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('pointerdown', this.onPointer, true);
      document.addEventListener('touchstart', this.onPointer, true);
    }
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      routeSub?.unsubscribe();
      if (typeof document === 'undefined') return;
      document.removeEventListener('pointerdown', this.onPointer, true);
      document.removeEventListener('touchstart', this.onPointer, true);
      document.documentElement.classList.remove(NAV_CLASS);
    });
  }

  /** Pushes a page handler; returns the function that removes it again. */
  register(handler: PadHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const i = this.handlers.lastIndexOf(handler);
      if (i >= 0) this.handlers.splice(i, 1);
    };
  }

  /** Moves focus (and the focus ring) to `el` and scrolls it into view. */
  focus(el: HTMLElement): void {
    if (this.focused !== el) this.focused?.classList.remove(FOCUSED_CLASS);
    this.focused = el;
    el.classList.add(FOCUSED_CLASS);
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  /** Focuses the scope's `[data-pad-autofocus]` element, else its first focusable (nav mode only). */
  focusFirst(): void {
    if (!this.navModeSignal()) return;
    const candidates = this.candidates();
    const target = candidates.find((el) => el.hasAttribute('data-pad-autofocus')) ?? candidates[0];
    if (target) this.focus(target);
  }

  /** Runs `focusFirst()` once the next render is on screen (after a menu change). */
  refocusSoon(): void {
    setTimeout(() => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => this.focusFirst());
      else this.focusFirst();
    }, 0);
  }

  /** The element navigation is confined to: open popover, `[data-pad-scope]`, else the visible page. */
  currentScope(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const popover = this.topPopover();
    if (popover) return popover;
    const page = this.page();
    const scopes = Array.from(page.querySelectorAll<HTMLElement>('[data-pad-scope]')).filter(isVisible);
    return scopes[scopes.length - 1] ?? page;
  }

  private setNavMode(on: boolean): void {
    if (this.navModeSignal() === on) return;
    this.navModeSignal.set(on);
    document.documentElement.classList.toggle(NAV_CLASS, on);
  }

  private handle(ev: InputEvent): void {
    this.setNavMode(true);
    for (let i = this.handlers.length - 1; i >= 0; i--) {
      if (this.handlers[i].onAction(ev)) return;
    }
    if (ev.kind === 'release') return;
    if (isDirection(ev.action)) this.move(ev.action);
    else if (ev.kind === 'press' && ev.action === 'confirm') this.confirm();
    else if (ev.kind === 'press' && ev.action === 'back') this.back();
  }

  private move(dir: UiDirection): void {
    const candidates = this.candidates();
    const current = this.current(candidates);
    if (!current) {
      this.focusFirst();
      return;
    }
    if (current.tagName === 'ION-RANGE' && (dir === 'left' || dir === 'right')) {
      this.stepRange(current, dir === 'right' ? 1 : -1);
      return;
    }
    const others = candidates.filter((el) => el !== current);
    const next = pickNext(
      current.getBoundingClientRect(),
      others.map((el) => el.getBoundingClientRect()),
      dir,
    );
    if (next >= 0) this.focus(others[next]);
  }

  private confirm(): void {
    const current = this.current(this.candidates());
    if (current) current.click();
    else this.focusFirst();
  }

  private back(): void {
    const popover = this.topPopover();
    if (popover) {
      void (popover as HTMLElement & { dismiss?: () => Promise<boolean> }).dismiss?.();
      return;
    }
    const scope = this.currentScope();
    if (!scope) return;
    const target =
      Array.from(scope.querySelectorAll<HTMLElement>('[data-pad-back]')).find(isVisible) ??
      Array.from(scope.querySelectorAll<HTMLElement>(BACK_TARGETS)).find(isVisible);
    if (target) target.click();
    // An overlay (picker / sheet) without a back button closes on a click on its backdrop.
    else if (scope.getAttribute('data-pad-scope') === 'overlay') scope.click();
  }

  /** Changes a focused `ion-range` by its step and fires the events its bindings listen to. */
  private stepRange(el: HTMLElement, sign: 1 | -1): void {
    const range = el as HTMLElement & { value?: unknown; step?: unknown; min?: unknown; max?: unknown };
    const num = (prop: unknown, attr: string, fallback: number): number => {
      const v = Number(prop ?? el.getAttribute(attr) ?? fallback);
      return Number.isFinite(v) ? v : fallback;
    };
    const step = num(range.step, 'step', 1) || 1;
    const min = num(range.min, 'min', 0);
    const max = num(range.max, 'max', 100);
    const value = Math.min(max, Math.max(min, num(range.value, 'value', min) + sign * step));
    range.value = value;
    el.dispatchEvent(new CustomEvent('ionInput', { detail: { value }, bubbles: true }));
    el.dispatchEvent(new CustomEvent('ionChange', { detail: { value }, bubbles: true }));
  }

  /** The focused element if it is still a candidate in scope. */
  private current(candidates: readonly HTMLElement[]): HTMLElement | null {
    if (this.focused && candidates.includes(this.focused)) return this.focused;
    const active = document.activeElement;
    return active instanceof HTMLElement && candidates.includes(active) ? active : null;
  }

  /** Focusables in the current scope, in DOM order, without ones nested in another focusable. */
  private candidates(): HTMLElement[] {
    const scope = this.currentScope();
    if (!scope) return [];
    const all = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => !isDisabled(el) && !el.closest('[data-pad-ignore]') && isVisible(el),
    );
    const set = new Set(all);
    return all.filter((el) => {
      for (let p = el.parentElement; p && p !== scope; p = p.parentElement) {
        if (set.has(p)) return false;
      }
      return true;
    });
  }

  private topPopover(): HTMLElement | null {
    const popovers = Array.from(
      document.querySelectorAll<HTMLElement>('ion-popover, ion-select-popover'),
    ).filter((el) => !el.classList.contains('overlay-hidden') && isVisible(el));
    return popovers[popovers.length - 1] ?? null;
  }

  private page(): HTMLElement {
    const pages = Array.from(
      document.querySelectorAll<HTMLElement>('ion-router-outlet > .ion-page:not(.ion-page-hidden)'),
    ).filter(isVisible);
    return pages[pages.length - 1] ?? document.body;
  }
}

function isVisible(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  return getComputedStyle(el).visibility !== 'hidden';
}

function isDisabled(el: HTMLElement): boolean {
  if ((el as HTMLElement & { disabled?: unknown }).disabled === true) return true;
  return (
    el.hasAttribute('disabled') && el.getAttribute('disabled') !== 'false'
  ) || el.classList.contains('button-disabled') || el.getAttribute('aria-disabled') === 'true';
}
