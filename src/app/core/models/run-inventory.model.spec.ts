import {
  EMPTY_INVENTORY,
  MAX_MONEY,
  inventoryWithBag,
  sanitizeRunInventory,
} from './run-inventory.model';
import { Bag } from '../battle/bag';

describe('run-inventory.model', () => {
  it('defaults to an empty inventory for missing or broken data', () => {
    expect(sanitizeRunInventory(undefined)).toEqual({ money: 0, bag: {} });
    expect(sanitizeRunInventory(null)).toEqual(EMPTY_INVENTORY);
    expect(sanitizeRunInventory('potion')).toEqual({ money: 0, bag: {} });
  });

  it('clamps money to 0..MAX_MONEY and floors it', () => {
    expect(sanitizeRunInventory({ money: -50, bag: {} }).money).toBe(0);
    expect(sanitizeRunInventory({ money: 12.9, bag: {} }).money).toBe(12);
    expect(sanitizeRunInventory({ money: MAX_MONEY * 10, bag: {} }).money).toBe(MAX_MONEY);
    expect(sanitizeRunInventory({ money: Number.NaN, bag: {} }).money).toBe(0);
  });

  it('keeps only known bag items with sanitized counts', () => {
    const inv = sanitizeRunInventory({
      money: 100,
      bag: { hyperpotion: 3, notanitem: 5, revive: 250, potion: 'x' },
    });
    expect(inv.money).toBe(100);
    expect(inv.bag).toEqual({ hyperpotion: 3, revive: 99 });
  });

  it('inventoryWithBag swaps the bag and keeps the money', () => {
    const bag = Bag.from({ ether: 2 });
    const inv = inventoryWithBag({ money: 500, bag: { potion: 1 } }, bag);
    expect(inv).toEqual({ money: 500, bag: { ether: 2 } });
  });
});
