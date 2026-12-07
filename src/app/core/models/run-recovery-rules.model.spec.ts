import {
  CHALLENGE_RUN_RULES,
  CLASSIC_RUN_RULES,
  DEFAULT_SHOP_STOCK,
  HARDCORE_RUN_RULES,
  RUN_RECOVERY_PRESETS,
  STANDARD_START_BAG,
  sanitizeRunRecoveryRules,
} from './run-recovery-rules.model';
import { BAG_ITEMS } from './bag-item.model';

describe('run-recovery-rules.model', () => {
  it('classic restores everything and has no items or shop', () => {
    expect(CLASSIC_RUN_RULES.hp).toBe('full');
    expect(CLASSIC_RUN_RULES.status).toBe('reset');
    expect(CLASSIC_RUN_RULES.itemsAllowed).toBe(false);
    expect(CLASSIC_RUN_RULES.shop).toBe(false);
  });

  it('challenge carries hp / status / pp, allows items and has a shop with start money', () => {
    expect(CHALLENGE_RUN_RULES.hp).toBe('carry');
    expect(CHALLENGE_RUN_RULES.fainted).toBe('stay');
    expect(CHALLENGE_RUN_RULES.itemsAllowed).toBe(true);
    expect(CHALLENGE_RUN_RULES.shop).toBe(true);
    expect(CHALLENGE_RUN_RULES.startMoney).toBeGreaterThan(0);
  });

  it('hardcore carries everything but has no shop', () => {
    expect(HARDCORE_RUN_RULES.hp).toBe('carry');
    expect(HARDCORE_RUN_RULES.shop).toBe(false);
  });

  it('the default shop stock is the whole catalogue', () => {
    expect(DEFAULT_SHOP_STOCK).toEqual(BAG_ITEMS.map((it) => it.id));
    expect(Object.keys(STANDARD_START_BAG).length).toBeGreaterThan(0);
  });

  it('sanitizer falls back to classic for broken data', () => {
    expect(sanitizeRunRecoveryRules(undefined)).toEqual(CLASSIC_RUN_RULES);
    expect(sanitizeRunRecoveryRules('x')).toEqual(CLASSIC_RUN_RULES);
    expect(sanitizeRunRecoveryRules({ hp: 'nonsense' }).hp).toBe('full');
    expect(sanitizeRunRecoveryRules({ hp: 'carry' }).hp).toBe('carry');
  });

  it('sanitizer reads a preset and keeps known shop stock ids only', () => {
    const r = sanitizeRunRecoveryRules({ preset: 'challenge', shopStock: ['potion', 'bogus'] });
    expect(r.hp).toBe('carry');
    expect(r.shop).toBe(true);
    expect(r.shopStock).toEqual(['potion']);
    expect(RUN_RECOVERY_PRESETS['hardcore']).toBe(HARDCORE_RUN_RULES);
  });
});
