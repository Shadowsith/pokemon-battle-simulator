import { Bag } from '../battle/bag';

/**
 * What a trainer carries through a whole run (phase B of
 * docs/consumable-items-concept.md): Pokédollars and a bag of consumable
 * items that persists between fights (unlike a battle's `Bag`, which is
 * spent during one fight).
 */
export interface RunInventory {
  /** Pokédollars; never negative. */
  money: number;
  /** Consumable bag items (item id → count), sanitized like a battle bag. */
  bag: Record<string, number>;
}

/** The biggest wallet the game tracks. */
export const MAX_MONEY = 999_999_999;

/** An empty inventory: the default for old saves and fresh runs without a shop. */
export const EMPTY_INVENTORY: RunInventory = { money: 0, bag: {} };

/** Reads an inventory from untrusted (stored) data; always returns a valid one. */
export function sanitizeRunInventory(v: unknown): RunInventory {
  if (!v || typeof v !== 'object') return { money: 0, bag: {} };
  const o = v as Record<string, unknown>;
  const money =
    typeof o['money'] === 'number' && Number.isFinite(o['money'])
      ? Math.max(0, Math.min(MAX_MONEY, Math.floor(o['money'])))
      : 0;
  return { money, bag: Bag.from(o['bag']).toJSON() };
}

/** A copy of `inv` carrying `bag` (already sanitized counts) instead of the old bag. */
export function inventoryWithBag(inv: RunInventory, bag: Bag): RunInventory {
  return { money: inv.money, bag: bag.toJSON() };
}
