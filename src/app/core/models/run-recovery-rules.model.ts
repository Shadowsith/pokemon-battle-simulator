import { BAG_ITEMS, knownBagItemId } from './bag-item.model';

/**
 * Per-challenge rules for what survives between the fights of a run and what
 * the run offers besides fighting (phase B, concept 8.4). Every run mode
 * picks a preset (or authors its own); balance settings, not game data.
 */
export interface RunRecoveryRules {
  /** HP between fights: restored, or carried (see `fainted`). */
  hp: 'full' | 'carry';
  /** Major status between fights: cleared, or carried. */
  status: 'reset' | 'carry';
  /** Spent PP between fights: restored, or carried. */
  pp: 'reset' | 'carry';
  /** Fainted Pokémon (only with hp 'carry'): revived to full HP, or stay fainted. */
  fainted: 'revive' | 'stay';
  /** The bag: a standard set every fight ('refill'), or the run inventory ('keep'). */
  bag: 'refill' | 'keep';
  /** May the player use bag items in this run's battles at all. */
  itemsAllowed: boolean;
  /** Is there a shop between fights. */
  shop: boolean;
  /** Pokédollars a fresh run starts with. */
  startMoney: number;
  /** Flat prize per won fight; null = the service's base × stage factor formula. */
  prizePerWin: number | null;
  /** Item ids the shop sells; null = the whole catalogue. */
  shopStock: string[] | null;
}

/** The whole catalogue, in shop order. */
export const DEFAULT_SHOP_STOCK: readonly string[] = BAG_ITEMS.map((it) => it.id);

/** The standard bag every fight starts with when `bag` is 'refill'. */
export const STANDARD_START_BAG: Record<string, number> = {
  hyperpotion: 3,
  fullheal: 2,
  revive: 1,
};

/** "Klassisch": everything restored between fights, no items, no shop. */
export const CLASSIC_RUN_RULES: RunRecoveryRules = {
  hp: 'full',
  status: 'reset',
  pp: 'reset',
  fainted: 'revive',
  bag: 'keep',
  itemsAllowed: false,
  shop: false,
  startMoney: 0,
  prizePerWin: null,
  shopStock: null,
};

/** "Herausforderung": HP / status / PP carried, items allowed, shop on. */
export const CHALLENGE_RUN_RULES: RunRecoveryRules = {
  hp: 'carry',
  status: 'carry',
  pp: 'carry',
  fainted: 'stay',
  bag: 'keep',
  itemsAllowed: true,
  shop: true,
  startMoney: 1000,
  prizePerWin: null,
  shopStock: null,
};

/** "Hardcore": nothing restored, no shop (prize money still flows). */
export const HARDCORE_RUN_RULES: RunRecoveryRules = {
  hp: 'carry',
  status: 'carry',
  pp: 'carry',
  fainted: 'stay',
  bag: 'keep',
  itemsAllowed: true,
  shop: false,
  startMoney: 0,
  prizePerWin: null,
  shopStock: null,
};

export const RUN_RECOVERY_PRESETS: Record<string, RunRecoveryRules> = {
  classic: CLASSIC_RUN_RULES,
  challenge: CHALLENGE_RUN_RULES,
  hardcore: HARDCORE_RUN_RULES,
};

/**
 * Reads rules from untrusted data. An optional `preset` supplies the defaults
 * ("classic" when absent); each explicitly valid field overrides its default.
 */
export function sanitizeRunRecoveryRules(v: unknown): RunRecoveryRules {
  if (!v || typeof v !== 'object') return CLASSIC_RUN_RULES;
  const o = v as Record<string, unknown>;
  const base =
    typeof o['preset'] === 'string' ? (RUN_RECOVERY_PRESETS[o['preset']] ?? CLASSIC_RUN_RULES) : CLASSIC_RUN_RULES;
  const stock = Array.isArray(o['shopStock'])
    ? (o['shopStock'] as unknown[]).filter(knownBagItemId)
    : base.shopStock;
  return {
    hp: o['hp'] === 'carry' || o['hp'] === 'full' ? o['hp'] : base.hp,
    status: o['status'] === 'carry' || o['status'] === 'reset' ? o['status'] : base.status,
    pp: o['pp'] === 'carry' || o['pp'] === 'reset' ? o['pp'] : base.pp,
    fainted: o['fainted'] === 'stay' || o['fainted'] === 'revive' ? o['fainted'] : base.fainted,
    bag: o['bag'] === 'refill' || o['bag'] === 'keep' ? o['bag'] : base.bag,
    itemsAllowed: typeof o['itemsAllowed'] === 'boolean' ? o['itemsAllowed'] : base.itemsAllowed,
    shop: typeof o['shop'] === 'boolean' ? o['shop'] : base.shop,
    startMoney:
      typeof o['startMoney'] === 'number' && Number.isFinite(o['startMoney'])
        ? Math.max(0, Math.floor(o['startMoney']))
        : base.startMoney,
    prizePerWin:
      typeof o['prizePerWin'] === 'number' && Number.isFinite(o['prizePerWin'])
        ? Math.max(0, Math.floor(o['prizePerWin']))
        : base.prizePerWin,
    shopStock: stock === null ? null : [...stock],
  };
}
