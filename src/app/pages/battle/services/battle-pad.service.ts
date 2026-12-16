import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { FocusNavService } from '../../../core/services/focus-nav.service';
import { InputEvent, isDirection } from '../../../core/input/ui-action';
import { MenuState } from '../battle.types';
import { BattleStateService } from './battle-state.service';

/** The page actions the pad triggers (implemented by `BattlePage`). */
export interface BattlePadActions {
  backToMain(): void;
  closeBag(): void;
  beginFight(): void;
  openEventLog(): void;
}

/** A bag view whose pockets L1 / R1 cycle through (`BagMenuComponent`). */
export interface PadPockets {
  cyclePocket(step: 1 | -1): void;
}

/** Submenus that `back` leaves the same way as their on-screen back button. */
const BACK_MENUS: ReadonlySet<MenuState> = new Set<MenuState>([
  'fight',
  'target',
  'bag',
  'bagTarget',
  'bagMove',
  'pokemon',
  'forfeit',
]);

/**
 * Controller / keyboard support for the battle page, on top of the generic
 * `FocusNavService`: swallows input during animations, maps `back` to the
 * menu's back button, `confirm` on the intro overlay to "Los!", L1 / R1 to
 * the bag pockets, and puts the focus back on the remembered option whenever
 * the menu changes or an animation ends.
 */
@Injectable()
export class BattlePad {
  private readonly nav = inject(FocusNavService);
  private readonly state = inject(BattleStateService);
  private readonly destroyRef = inject(DestroyRef);

  private actions: BattlePadActions | null = null;
  private pockets: PadPockets | null = null;

  /** The move last chosen in the fight menu; its button gets the focus there. */
  readonly lastMoveId = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.state.menuState();
      this.state.phase();
      if (this.state.isAnimating()) return;
      this.nav.refocusSoon();
    });
  }

  /** Starts handling pad input for the page; stops when the page is destroyed. */
  attach(actions: BattlePadActions): void {
    this.actions = actions;
    const unregister = this.nav.register({ onAction: (ev) => this.onAction(ev) });
    this.destroyRef.onDestroy(unregister);
  }

  /** Puts the focus back on the menu (after a dialog over it closed). */
  refocus(): void {
    this.nav.refocusSoon();
  }

  /** The fight menu remembers this move for the next turn. */
  rememberMove(moveId: string): void {
    this.lastMoveId.set(moveId);
  }

  /** Called by the bag view while it is shown (`null` when it goes away). */
  setPockets(pockets: PadPockets | null): void {
    this.pockets = pockets;
  }

  private onAction(ev: InputEvent): boolean {
    if (ev.kind === 'release') return false;
    const phase = this.state.phase();
    // Start / M opens the event log (it then takes the input until it closes).
    if (ev.action === 'menu') {
      if (ev.kind === 'press' && phase !== 'intro') this.actions?.openEventLog();
      return true;
    }
    if (phase === 'intro') {
      if (ev.action === 'confirm' && ev.kind === 'press') void this.actions?.beginFight();
      return true;
    }
    if (phase === 'result') return false;
    if (this.state.isAnimating()) {
      return ev.action === 'confirm' || ev.action === 'back' || isDirection(ev.action);
    }
    if (ev.action === 'back') return this.back();
    if (ev.action === 'prevTab' || ev.action === 'nextTab') {
      if (this.state.menuState() === 'bag' && this.pockets) {
        this.pockets.cyclePocket(ev.action === 'nextTab' ? 1 : -1);
        this.nav.refocusSoon();
      }
      return true;
    }
    return false;
  }

  private back(): boolean {
    const menu = this.state.menuState();
    if (!BACK_MENUS.has(menu)) return false;
    // A forced replacement has no back button: the player must pick a Pokémon.
    if (this.state.replacingPos() !== null) return true;
    if (menu === 'bag') this.actions?.closeBag();
    else this.actions?.backToMain();
    return true;
  }
}
