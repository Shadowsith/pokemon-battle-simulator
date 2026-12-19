import { fixedDamage, variablePower, type PowerContext } from './variable-power';

const base: PowerContext = {
  userWeightKg: 30, targetWeightKg: 300, userSpeed: 100, targetSpeed: 100,
  userHp: 100, userMaxHp: 100, targetHp: 100, targetMaxHp: 100, targetPositiveBoosts: 0,
};

describe('variablePower', () => {
  it('Grass Knot is 120 against a 300 kg target (Golem)', () => {
    expect(variablePower('grassknot', base)).toBe(120);
  });
  it('Grass Knot is weaker against light targets', () => {
    expect(variablePower('grassknot', { ...base, targetWeightKg: 5 })).toBe(20);
  });
  it('Heavy Slam scales with the weight ratio', () => {
    expect(variablePower('heavyslam', { ...base, userWeightKg: 600, targetWeightKg: 100 })).toBe(120);
  });
  it('is null for fixed-power moves', () => {
    expect(variablePower('tackle', base)).toBeNull();
  });
  it('Punishment grows with the target boosts', () => {
    expect(variablePower('punishment', { ...base, targetPositiveBoosts: 2 })).toBe(100);
  });
  it('Super Fang halves the current HP, Seismic Toss deals 100', () => {
    expect(fixedDamage('superfang', { ...base, targetHp: 81 }, 0.5)).toBe(40);
    expect(fixedDamage('seismictoss', base, 0.5)).toBe(100);
    expect(fixedDamage('tackle', base, 0.5)).toBeNull();
  });
  it('Endeavor never heals the target', () => {
    expect(fixedDamage('endeavor', { ...base, userHp: 150, targetHp: 100 }, 0)).toBe(0);
  });
});
