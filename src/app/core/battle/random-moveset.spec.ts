import { isIgnoredWeakMove, rollRandomMoveset } from './random-moveset';

describe('random moveset (Random Cup)', () => {
  it('ignores weak attacks only when they have no extra effect', () => {
    for (const id of ['pound', 'scratch', 'vinewhip', 'watergun', 'peck']) {
      expect(isIgnoredWeakMove(id)).withContext(id).toBe(true);
    }
    // Secondary effects, priority, multi-hit, drain, trapping, never-miss.
    for (const id of ['ember', 'quickattack', 'doublekick', 'absorb', 'wrap', 'disarmingvoice']) {
      expect(isIgnoredWeakMove(id)).withContext(id).toBe(false);
    }
    // 50 power or more, variable power and status moves are never ignored.
    for (const id of ['tackle', 'flamethrower', 'lowkick', 'seismictoss', 'swordsdance']) {
      expect(isIgnoredWeakMove(id)).withContext(id).toBe(false);
    }
  });

  it('draws distinct moves with at most two status moves', () => {
    const candidates = [
      { id: 'a', status: true },
      { id: 'b', status: true },
      { id: 'c', status: true },
      { id: 'd', status: true },
      { id: 'e', status: false },
      { id: 'f', status: false },
    ];
    for (let i = 0; i < 50; i++) {
      const set = rollRandomMoveset(candidates, 4);
      expect(set.length).toBe(4);
      expect(new Set(set).size).toBe(4);
      expect(set.filter((id) => 'abcd'.includes(id)).length).toBe(2);
    }
  });

  it('returns a shorter set when the pool is small', () => {
    expect(rollRandomMoveset([{ id: 'transform', status: true }], 4)).toEqual(['transform']);
    expect(rollRandomMoveset([], 4)).toEqual([]);
  });
});
