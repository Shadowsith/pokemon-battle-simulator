import { BAG_ITEMS, BagItem, BagPocket, knownBagItemId } from '../models/bag-item.model';

/** Most of one item a bag can hold. */
export const BAG_MAX_COUNT = 99;

/** One trainer's consumable items for one battle: item id → count. */
export class Bag {
  private readonly counts = new Map<string, number>();

  /** Builds a bag from untrusted data: unknown ids dropped, counts clamped to 0..99. */
  static from(raw: unknown): Bag {
    const bag = new Bag();
    if (!raw || typeof raw !== 'object') return bag;
    for (const [id, n] of Object.entries(raw as Record<string, unknown>)) {
      if (!knownBagItemId(id) || typeof n !== 'number' || !Number.isFinite(n)) continue;
      const count = Math.max(0, Math.min(BAG_MAX_COUNT, Math.floor(n)));
      if (count > 0) bag.counts.set(id, count);
    }
    return bag;
  }

  count(id: string): number {
    return this.counts.get(id) ?? 0;
  }

  /** Spend one `id` (no-op when none left); true when one was taken. */
  take(id: string): boolean {
    const n = this.count(id);
    if (n <= 0) return false;
    if (n === 1) this.counts.delete(id);
    else this.counts.set(id, n - 1);
    return true;
  }

  /** Add `n` of `id` (clamped to 0..99, unknown ids ignored). */
  add(id: string, n: number): void {
    if (!knownBagItemId(id)) return;
    const next = Math.max(0, Math.min(BAG_MAX_COUNT, this.count(id) + Math.floor(n)));
    if (next > 0) this.counts.set(id, next);
    else this.counts.delete(id);
  }

  get isEmpty(): boolean {
    return this.counts.size === 0;
  }

  /** Every held item in catalogue order, with its count. */
  entries(): { item: BagItem; count: number }[] {
    return BAG_ITEMS.filter((it) => this.count(it.id) > 0).map((item) => ({
      item,
      count: this.count(item.id),
    }));
  }

  /** The items held in `pocket`, in catalogue order, with their counts. */
  pocket(pocket: BagPocket): { item: BagItem; count: number }[] {
    return BAG_ITEMS.filter((it) => it.pocket === pocket && this.count(it.id) > 0).map((item) => ({
      item,
      count: this.count(item.id),
    }));
  }

  toJSON(): Record<string, number> {
    return Object.fromEntries(this.counts);
  }
}
