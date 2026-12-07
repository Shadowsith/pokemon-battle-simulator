import { CHALLENGE_RUN_RULES } from './run-recovery-rules.model';
import {
  applyRunOptions,
  DEFAULT_RUN_OPTIONS,
  inventoryForRules,
  sanitizeRunOptions,
} from './run-options.model';

describe('run-options.model', () => {
  it('defaults: HP and PP refresh on, NPC items and market on', () => {
    expect(DEFAULT_RUN_OPTIONS).toEqual({
      refreshHp: true,
      refreshPp: true,
      npcItems: true,
      shop: true,
    });
  });

  it('sanitizer fills missing fields with the defaults', () => {
    expect(sanitizeRunOptions(undefined)).toEqual(DEFAULT_RUN_OPTIONS);
    expect(sanitizeRunOptions({ shop: false })).toEqual({ ...DEFAULT_RUN_OPTIONS, shop: false });
    expect(sanitizeRunOptions({ refreshHp: 'yes' }).refreshHp).toBe(true);
  });

  it('applyRunOptions maps the toggles onto the recovery rules', () => {
    const off = applyRunOptions(CHALLENGE_RUN_RULES, {
      refreshHp: false,
      refreshPp: false,
      npcItems: true,
      shop: false,
    });
    expect(off.hp).toBe('carry');
    expect(off.pp).toBe('carry');
    expect(off.shop).toBe(false);
    // Untouched fields stay as the preset says.
    expect(off.status).toBe(CHALLENGE_RUN_RULES.status);
    const on = applyRunOptions(CHALLENGE_RUN_RULES, DEFAULT_RUN_OPTIONS);
    expect(on.hp).toBe('full');
    expect(on.pp).toBe('reset');
    expect(on.shop).toBe(true);
  });

  it('inventoryForRules takes start money and the standard bag from the rules', () => {
    expect(inventoryForRules(CHALLENGE_RUN_RULES).money).toBe(CHALLENGE_RUN_RULES.startMoney);
    expect(inventoryForRules({ ...CHALLENGE_RUN_RULES, bag: 'refill' }).bag).toEqual({
      hyperpotion: 3,
      fullheal: 2,
      revive: 1,
    });
  });
});
