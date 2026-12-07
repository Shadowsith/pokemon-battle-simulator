import { Component, computed, inject, input, output, signal } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import {
  BAG_POCKETS,
  bagItem,
  bagItemSellPrice,
  type BagItem,
  type BagPocket,
} from '../../core/models/bag-item.model';
import { Bag } from '../../core/battle/bag';
import { canUseOn, type BagItemContext } from '../../core/battle/bag-effects';
import type { RunInventory } from '../../core/models/run-inventory.model';
import type { RunCarry } from '../../core/services/run-progress.service';
import type { BattlePokemon } from '../../core/models/pokemon.model';
import { STATUS_META } from '../../core/models/pokemon.model';
import type { Move } from '../../core/models/move.model';
import { DamageCalcService } from '../../core/services/damage-calc.service';
import { ItemIconComponent } from '../item-icon/item-icon.component';

/** One party member as the panel shows it: the carry applied to a fresh battle Pokémon. */
export interface RunPartyMon {
  mon: BattlePokemon;
  moves: { move: Move; pp: number | null }[];
}

/** What the Beutel tab asks for: an item, a target, and for PP items a move. */
export interface RunItemUse {
  itemId: string;
  slot: number;
  moveId: string | null;
}

/**
 * The run page's inventory panel (phase B): wallet, the shop ("Markt") between
 * fights and the bag ("Beutel") for using consumables on the carried team
 * outside battle (concept 8.3). All state changes go through the outputs; the
 * run service owns the data.
 */
@Component({
  selector: 'app-run-inventory',
  standalone: true,
  imports: [IonButton, IonIcon, TranslatePipe, ItemIconComponent],
  templateUrl: './run-inventory.component.html',
  styleUrl: './run-inventory.component.scss',
})
export class RunInventoryComponent {
  readonly damageCalc = inject(DamageCalcService);
  readonly bagItemSellPrice = bagItemSellPrice;

  /** The run's money + bag. */
  readonly inventory = input.required<RunInventory>();
  /** The shop's catalogue (already restricted by the challenge rules). */
  readonly stock = input.required<readonly BagItem[]>();
  readonly canShop = input.required<boolean>();
  readonly itemsAllowed = input.required<boolean>();
  /** The team that would enter the next fight, fresh; the carry is applied on top. */
  readonly party = input.required<readonly BattlePokemon[]>();
  readonly movesets = input.required<readonly Move[][]>();
  readonly carry = input.required<RunCarry | null>();

  readonly buy = output<string>();
  readonly sell = output<string>();
  readonly useItem = output<RunItemUse>();

  readonly statusMeta = STATUS_META;

  readonly tab = signal<'shop' | 'bag'>('shop');
  readonly pocket = signal<BagPocket>('hp');
  /** Beutel flow: picked item → target → (PP items) move. */
  readonly pickedItem = signal<string | null>(null);
  readonly pickedSlot = signal<number | null>(null);

  readonly bag = computed(() => Bag.from(this.inventory().bag));

  /** The party with the carry applied (HP / status), plus per-move PP. */
  readonly partyView = computed<RunPartyMon[]>(() => {
    const carry = this.carry();
    return this.party().map((p, i) => {
      const hp = carry?.hp?.[i];
      const mon: BattlePokemon = {
        ...p,
        currentHp:
          hp === undefined || hp === null
            ? p.maxHp
            : Math.max(0, Math.min(p.maxHp, hp)),
        status: { ...p.status, ...(carry?.status[i] ?? {}) },
      };
      const moves = (this.movesets()[i] ?? []).map((move) => ({
        move,
        pp: carry?.pp[`${i}:${move.showdownId}`] ?? this.damageCalc.maxPp(move),
      }));
      return { mon, moves };
    });
  });

  readonly pockets = BAG_POCKETS;

  readonly bagEntries = computed(() =>
    this.bag().pocket(this.pocket()).map((e) => ({
      ...e,
      usable: this.partyView().some((p) => this.canUse(e.item, p, null)),
    })),
  );

  /** Targets valid for the currently picked item. */
  readonly targets = computed(() => {
    const id = this.pickedItem();
    if (!id) return [];
    const item = bagItem(id);
    if (!item) return [];
    return this.partyView().map((p, idx) => ({ idx, ...p, valid: this.canUse(item, p, null) }));
  });

  /** Moves to pick from for a single-move PP item on the picked target. */
  readonly ppMoves = computed(() => {
    const id = this.pickedItem();
    const slot = this.pickedSlot();
    if (!id || slot === null) return [];
    const item = bagItem(id);
    const target = this.partyView()[slot];
    if (!item || !target) return [];
    return target.moves
      .map((m) => ({ ...m, valid: this.canUse(item, target, m.move.showdownId) }))
      .filter((m) => m.move.showdownId);
  });

  pickTab(t: 'shop' | 'bag'): void {
    this.tab.set(t);
    this.pickedItem.set(null);
    this.pickedSlot.set(null);
  }

  pickPocket(p: BagPocket): void {
    this.pocket.set(p);
  }

  pickItem(id: string): void {
    this.pickedItem.set(id);
    this.pickedSlot.set(null);
  }

  pickTarget(idx: number): void {
    const id = this.pickedItem();
    const item = id ? bagItem(id) : undefined;
    const target = this.partyView()[idx];
    if (!item || !target) return;
    if (item.effect.kind === 'restorePp' && !item.effect.allMoves) {
      this.pickedSlot.set(idx);
      return;
    }
    this.useItem.emit({ itemId: item.id, slot: idx, moveId: null });
    this.pickedItem.set(null);
    this.pickedSlot.set(null);
  }

  pickMove(moveId: string): void {
    const id = this.pickedItem();
    const slot = this.pickedSlot();
    if (!id || slot === null) return;
    this.useItem.emit({ itemId: id, slot, moveId });
    this.pickedItem.set(null);
    this.pickedSlot.set(null);
  }

  backFromPick(): void {
    if (this.pickedSlot() !== null) this.pickedSlot.set(null);
    else this.pickedItem.set(null);
  }

  canBuy(item: BagItem): boolean {
    return this.canShop() && this.inventory().money >= item.price && this.bag().count(item.id) < 99;
  }

  canSell(item: BagItem): boolean {
    return this.canShop() && this.bag().count(item.id) > 0;
  }

  hpPercent(mon: BattlePokemon): number {
    return Math.max(0, Math.min(100, (mon.currentHp / mon.maxHp) * 100));
  }

  hpColor(mon: BattlePokemon): string {
    const pct = this.hpPercent(mon);
    return pct > 50 ? '#4caf50' : pct > 20 ? '#ff9800' : '#f44336';
  }

  private canUse(item: BagItem, target: RunPartyMon, moveId: string | null): boolean {
    const ctx: BagItemContext = {
      moves: target.moves.map((m) => m.move),
      ppOf: (id: string) => target.moves.find((m) => m.move.showdownId === id)?.pp ?? null,
      maxPp: (m: Move) => this.damageCalc.maxPp(m),
    };
    // X items only make sense in battle; the run service rejects them anyway.
    if (item.effect.kind === 'boost') return false;
    return canUseOn(item, target.mon, moveId, ctx);
  }
}
