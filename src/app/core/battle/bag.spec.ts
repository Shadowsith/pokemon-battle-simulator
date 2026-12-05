import { Bag } from './bag';
import { BAG_ITEMS, bagItem } from '../models/bag-item.model';

describe('Bag', () => {
  it('drops unknown ids and junk, clamps counts to 0..99', () => {
    const bag = Bag.from({ potion: 3, hyperpotion: 250, revive: -2, ether: 1.9, magnet: 4, elixir: 'x' });
    expect(bag.toJSON()).toEqual({ potion: 3, hyperpotion: 99, ether: 1 });
  });

  it('is empty for non-object input', () => {
    expect(Bag.from(null).isEmpty).toBeTrue();
    expect(Bag.from('potion').isEmpty).toBeTrue();
  });

  it('lists a pocket in catalogue order', () => {
    const bag = Bag.from({ maxpotion: 1, potion: 2, antidote: 1 });
    expect(bag.pocket('hp').map((e) => [e.item.id, e.count])).toEqual([
      ['potion', 2],
      ['maxpotion', 1],
    ]);
    expect(bag.pocket('pp')).toEqual([]);
  });
});

describe('BAG_ITEMS', () => {
  it('has unique ids', () => {
    expect(new Set(BAG_ITEMS.map((it) => it.id)).size).toBe(BAG_ITEMS.length);
    expect(bagItem('fullrestore')?.pocket).toBe('hp');
  });
});
