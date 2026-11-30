import { hashSeed, randomSeed, seededRng } from './rng';
import { refOf, slotFromRef } from './events';
import { Slot } from '../battle-format';

describe('seededRng', () => {
  it('is deterministic for the same numeric seed', () => {
    const a = seededRng(42);
    const b = seededRng(42);
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).toEqual(seqB);
  });

  it('is deterministic for the same string seed and differs across seeds', () => {
    const a = seededRng('kampf-1');
    const b = seededRng('kampf-1');
    const c = seededRng('kampf-2');
    expect(a()).toBe(b());
    expect(a()).toBe(b());
    expect(seededRng('kampf-1')()).not.toBe(c());
  });

  it('produces values in [0, 1)', () => {
    const rng = seededRng(hashSeed('range'));
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('randomSeed returns unique non-empty strings', () => {
    expect(randomSeed()).not.toBe(randomSeed());
  });
});

describe('slot refs', () => {
  it('round-trips every slot', () => {
    const slots: Slot[] = [
      { side: 'player', pos: 0 },
      { side: 'player', pos: 1 },
      { side: 'opponent', pos: 0 },
      { side: 'opponent', pos: 1 }
    ];
    for (const s of slots) expect(slotFromRef(refOf(s))).toEqual(s);
  });

  it('rejects malformed refs', () => {
    expect(slotFromRef('x0')).toBeNull();
    expect(slotFromRef('p2')).toBeNull();
    expect(slotFromRef('')).toBeNull();
  });
});
