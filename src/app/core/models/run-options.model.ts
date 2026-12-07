import { STANDARD_START_BAG, type RunRecoveryRules } from './run-recovery-rules.model';
import type { RunInventory } from './run-inventory.model';

/**
 * The per-run toggles the player sets on the options card when a challenge or
 * cup starts (phase B). They override the mode's recovery preset; stored with
 * the run so a reload keeps them. All default to the classic behavior.
 */
export interface RunOptions {
  /** Refresh HP after each fight (true) or carry damage over (false). */
  refreshHp: boolean;
  /** Refresh PP after each fight (true) or carry spent PP over (false). */
  refreshPp: boolean;
  /** NPC trainers may use their bag items in battle. */
  npcItems: boolean;
  /** A market ("Markt") is open between fights. */
  shop: boolean;
}

/** The options card's defaults: refresh HP and AP, NPC items and market on. */
export const DEFAULT_RUN_OPTIONS: RunOptions = {
  refreshHp: true,
  refreshPp: true,
  npcItems: true,
  shop: true,
};

/** Reads options from untrusted (stored) data; missing fields get the defaults. */
export function sanitizeRunOptions(v: unknown): RunOptions {
  if (!v || typeof v !== 'object') return { ...DEFAULT_RUN_OPTIONS };
  const o = v as Record<string, unknown>;
  return {
    refreshHp: typeof o['refreshHp'] === 'boolean' ? o['refreshHp'] : DEFAULT_RUN_OPTIONS.refreshHp,
    refreshPp: typeof o['refreshPp'] === 'boolean' ? o['refreshPp'] : DEFAULT_RUN_OPTIONS.refreshPp,
    npcItems: typeof o['npcItems'] === 'boolean' ? o['npcItems'] : DEFAULT_RUN_OPTIONS.npcItems,
    shop: typeof o['shop'] === 'boolean' ? o['shop'] : DEFAULT_RUN_OPTIONS.shop,
  };
}

/**
 * The mode's recovery rules with the run's options applied: HP / PP refresh
 * switches between restore and carry, the market follows the shop toggle.
 * Status carry and the rest stay as the mode's preset says.
 */
export function applyRunOptions(base: RunRecoveryRules, o: RunOptions): RunRecoveryRules {
  return {
    ...base,
    hp: o.refreshHp ? 'full' : 'carry',
    pp: o.refreshPp ? 'reset' : 'carry',
    shop: o.shop,
  };
}

/** The inventory a fresh run starts with under the given rules. */
export function inventoryForRules(rules: RunRecoveryRules): RunInventory {
  return {
    money: rules.startMoney,
    bag: rules.bag === 'refill' ? { ...STANDARD_START_BAG } : {},
  };
}
