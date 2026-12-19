import { Dex } from '@pkmn/sim';
import { heldItem } from '../models/item.model';

/**
 * Natural Gift and Fling turn the user's held item into the attack: type and
 * power come from @pkmn/sim's item data (`naturalGift`, `fling`). Only items
 * the engine models count (`heldItem`).
 */

const DEX = Dex.forGen(6);

export const NATURAL_GIFT = 'naturalgift';
export const FLING = 'fling';

/** What a berry makes of Natural Gift, or null for any other item. */
export function naturalGiftOf(itemId: string | null): { type: string; power: number } | null {
  if (!itemId || !heldItem(itemId)) return null;
  const g = DEX.items.get(itemId).naturalGift;
  return g ? { type: g.type, power: g.basePower } : null;
}

/** What throwing an item does: its power and the status / flinch it adds. */
export interface FlingEffect {
  power: number;
  status?: 'brn' | 'par' | 'psn' | 'tox';
  flinch?: boolean;
}

/** The Fling effect of an item, or null when it can't be thrown. */
export function flingOf(itemId: string | null): FlingEffect | null {
  if (!itemId || !heldItem(itemId)) return null;
  const f = DEX.items.get(itemId).fling;
  if (!f?.basePower) return null;
  const status = f.status as FlingEffect['status'] | undefined;
  return { power: f.basePower, ...(status ? { status } : {}), ...(f.volatileStatus === 'flinch' ? { flinch: true } : {}) };
}

/** How Natural Gift / Fling use the user's item this time (power, type, thrown effect). */
export interface ItemMoveUse {
  power: number;
  /** Natural Gift only: the berry's type. */
  type?: string;
  fling?: FlingEffect;
}

/** The use of `itemId` by Natural Gift / Fling (`moveId`), or null when the move fails with it. */
export function itemMoveUse(moveId: string, itemId: string | null): ItemMoveUse | null {
  if (moveId === NATURAL_GIFT) {
    const g = naturalGiftOf(itemId);
    return g ? { power: g.power, type: g.type } : null;
  }
  const f = flingOf(itemId);
  return f ? { power: f.power, fling: f } : null;
}
