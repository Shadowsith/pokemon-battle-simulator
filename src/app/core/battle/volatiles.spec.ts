import {
  PERISH_TURNS,
  TAUNT_TURNS,
  isTrapMove,
  leechSeedDamage,
  leechSeedImmune,
  perishCountOf,
  tauntBlocksMove,
  tauntTurns,
  trapImmune,
} from './volatiles';

/**
 * Pure rules of the volatile effects (Gen 8), docs/battle-logic-check.md §4
 * "Taunt vs setup", "Sucker Punch mind games", "Leech Seed + Protect stall",
 * "Perish Song trapping". Expected values follow @pkmn/sim Gen 8 (probed
 * live: see .omc/plans/briefs/REPORT-W3-B.md), never our engine output.
 */
describe('volatiles (Taunt, Leech Seed, Perish Song, trapping)', () => {
  it('Taunt lasts 3 turns, 4 when the target had already acted this turn on the field since an earlier turn', () => {
    expect(TAUNT_TURNS).toBe(3);
    expect(tauntTurns(false, false)).toBe(3);
    expect(tauntTurns(true, false)).toBe(3); // the target entered this turn: no bump
    expect(tauntTurns(false, true)).toBe(3);
    expect(tauntTurns(true, true)).toBe(4); // the sim's duration++ case
  });

  it('Taunt blocks exactly the status moves', () => {
    expect(tauntBlocksMove(true)).toBe(true);
    expect(tauntBlocksMove(false)).toBe(false);
  });

  it('Leech Seed drains 1/8 of max HP, floored, at least 1', () => {
    expect(leechSeedDamage(461)).toBe(57); // floor(461/8), probed on a level-100 Snorlax
    expect(leechSeedDamage(400)).toBe(50);
    expect(leechSeedDamage(7)).toBe(1);
    expect(leechSeedDamage(0)).toBe(1);
  });

  it('Grass types are immune to Leech Seed, Ghost types to trapping (Gen 6+)', () => {
    expect(leechSeedImmune(['Grass'])).toBe(true);
    expect(leechSeedImmune(['Grass', 'Poison'])).toBe(true);
    expect(leechSeedImmune(['Fire'])).toBe(false);
    expect(trapImmune(['Ghost'])).toBe(true);
    expect(trapImmune(['Ghost', 'Flying'])).toBe(true);
    expect(trapImmune(['Normal'])).toBe(false);
  });

  it('Mean Look and Block trap; the Perish Song counter starts at 3', () => {
    expect(isTrapMove({ showdownId: 'meanlook' })).toBe(true);
    expect(isTrapMove({ showdownId: 'block' })).toBe(true);
    expect(isTrapMove({ showdownId: 'leechseed' })).toBe(false);
    expect(PERISH_TURNS).toBe(3);
    expect(perishCountOf(3)).toBe(3);
    expect(perishCountOf(1)).toBe(1);
    expect(perishCountOf(0)).toBe(0);
  });
});
