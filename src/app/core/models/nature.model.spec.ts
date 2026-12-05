import { Dex } from '@pkmn/sim';
import {
  DEFAULT_NATURE,
  NATURE_IDS,
  NatureId,
  applyNature,
  knownNatureId,
  natureEffect,
  randomNature
} from './nature.model';

describe('nature.model', () => {
  it('has all 25 natures from @pkmn/sim, five of them neutral', () => {
    expect(NATURE_IDS.length).toBe(25);
    expect(new Set(NATURE_IDS).size).toBe(25);
    // The table is read from the Dex, not hand-copied.
    expect([...NATURE_IDS].sort()).toEqual(Dex.forGen(6).natures.all().map((n) => n.id as NatureId).sort());
    const neutral = NATURE_IDS.filter((id) => {
      const { plus, minus } = natureEffect(id);
      return plus === null && minus === null;
    });
    expect(neutral.sort()).toEqual(['bashful', 'docile', 'hardy', 'quirky', 'serious']);
  });

  it('defaults to Serious (the neutral default, like @pkmn/sim)', () => {
    expect(DEFAULT_NATURE).toBe('serious');
    expect(natureEffect(DEFAULT_NATURE)).toEqual({ plus: null, minus: null });
  });

  it('maps plus / minus from the Dex table', () => {
    expect(natureEffect('adamant')).toEqual({ plus: 'atk', minus: 'spa' });
    expect(natureEffect('timid')).toEqual({ plus: 'spe', minus: 'atk' });
    expect(natureEffect('brave')).toEqual({ plus: 'atk', minus: 'spe' });
  });

  it('applyNature uses the Gen 3+ integer formula', () => {
    expect(applyNature(299, 'adamant', 'atk')).toBe(328); // floor(floor(299×110)/100)
    expect(applyNature(299, 'modest', 'atk')).toBe(269); // floor(floor(299×90)/100)
    expect(applyNature(299, 'adamant', 'spa')).toBe(269); // lowered stat
    expect(applyNature(299, 'adamant', 'spe')).toBe(299); // untouched stat
    expect(applyNature(299, 'serious', 'atk')).toBe(299); // neutral
    expect(applyNature(299, undefined, 'atk')).toBe(299); // missing = neutral
  });

  it('knownNatureId keeps known ids and drops anything else', () => {
    expect(knownNatureId('jolly')).toBe('jolly');
    expect(knownNatureId('serious')).toBe('serious');
    expect(knownNatureId('mild')).toBe('mild');
    expect(knownNatureId('adamantt')).toBeUndefined();
    expect(knownNatureId('')).toBeUndefined();
    expect(knownNatureId(null)).toBeUndefined();
    expect(knownNatureId(42)).toBeUndefined();
    expect(knownNatureId(undefined)).toBeUndefined();
  });

  it('randomNature is uniform over all 25 and uses the given rng', () => {
    expect(randomNature(() => 0)).toBe(NATURE_IDS[0]);
    expect(randomNature(() => 0.999999)).toBe(NATURE_IDS[24]);
    const seen = new Set<ReturnType<typeof randomNature>>();
    for (let i = 0; i < 500; i++) seen.add(randomNature());
    expect(seen.size).toBe(25);
  });
});
