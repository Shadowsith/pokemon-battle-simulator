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

  get isEmpty(): boolean {
    return this.counts.size === 0;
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
