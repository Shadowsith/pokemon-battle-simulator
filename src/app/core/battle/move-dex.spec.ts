import { MOVE_DEX } from './move-dex';

/**
 * The shared move dex (plan decision D4): one source, Gen 8 values, for every
 * move lookup in the battle engine. Moves Gen 8 dropped keep their last known
 * data through `isNonstandard: 'Past'`.
 */
describe('MOVE_DEX', () => {
  it('serves Gen 8 values (Sucker Punch power 70, priority +1)', () => {
    const sp = MOVE_DEX.moves.get('suckerpunch');
    expect(sp.exists).toBeTrue();
    expect(sp.basePower).toBe(70); // Gen 6 had 80; Gen 7+ has 70
    expect(sp.priority).toBe(1);
  });

  it('still serves moves Gen 8 dropped (Pursuit keeps its last data)', () => {
    const pursuit = MOVE_DEX.moves.get('pursuit');
    expect(pursuit.isNonstandard).toBe('Past');
    expect(pursuit.exists).toBeTrue();
    expect(pursuit.basePower).toBe(40);
    expect(pursuit.type).toBe('Dark');
    expect(pursuit.priority).toBe(0);
  });

  it('serves the Gen 6 dex scope (Hidden Power resolves, Fairy-typed moves keep their type)', () => {
    const hp = MOVE_DEX.moves.get('hiddenpower');
    expect(hp.isNonstandard).toBe('Past');
    expect(hp.exists).toBeTrue();
    expect(hp.basePower).toBe(60);
    expect(MOVE_DEX.moves.get('charm').type).toBe('Fairy');
  });
});
