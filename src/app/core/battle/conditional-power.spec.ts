import { conditionalPowerMult, curedByHit, type ConditionFacts } from './conditional-power';

const none: ConditionFacts = {
  userHasItem: true, allyFaintedLastTurn: false, targetMoved: false, userHitByTarget: false, targetDamagedThisTurn: false,
  targetStatus: null, userPositiveBoosts: 0,
};

describe('conditionalPowerMult', () => {
  it('doubles Acrobatics only without an item', () => {
    expect(conditionalPowerMult('acrobatics', none)).toBe(1);
    expect(conditionalPowerMult('acrobatics', { ...none, userHasItem: false })).toBe(2);
  });
  it('doubles Hex on any status, Venoshock only on poison', () => {
    expect(conditionalPowerMult('hex', { ...none, targetStatus: 'brn' })).toBe(2);
    expect(conditionalPowerMult('venoshock', { ...none, targetStatus: 'brn' })).toBe(1);
    expect(conditionalPowerMult('venoshock', { ...none, targetStatus: 'tox' })).toBe(2);
  });
  it('doubles Retaliate after an ally fainted', () => {
    expect(conditionalPowerMult('retaliate', { ...none, allyFaintedLastTurn: true })).toBe(2);
  });
  it('scales Stored Power with boosts (20 + 20 per stage)', () => {
    expect(conditionalPowerMult('storedpower', { ...none, userPositiveBoosts: 3 })).toBe(4);
  });
  it('is 1 for other moves; Smelling Salts cures paralysis', () => {
    expect(conditionalPowerMult('tackle', none)).toBe(1);
    expect(curedByHit('smellingsalts')).toBe('par');
  });
});
