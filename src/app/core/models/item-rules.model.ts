import { BAG_POCKETS, BagPocket, knownBagItemId } from './bag-item.model';

/**
 * Who may use which consumable bag items in a battle (Custom Battle config,
 * multiplayer lobby — see docs/consumable-items-concept.md §7). Phase B reuses
 * the same shape for run challenges.
 */
export interface ItemRules {
  player: { enabled: boolean; bag: Record<string, number> };
  opponent:
    | { mode: 'none' }
    | { mode: 'random'; count: number; pockets: BagPocket[] }
    | { mode: 'custom'; bag: Record<string, number> };
  /** Max items one trainer may use in one battle (0 = unlimited). */
  maxUsesPerBattle: number;
}

/** Player bag presets offered on the Custom Battle screen. */
export type ItemPreset = 'none' | 'standard' | 'lots' | 'custom';

export const ITEM_PRESETS: readonly ItemPreset[] = ['none', 'standard', 'lots', 'custom'];

/** The "Standard" preset bag: a sensible handful of the usual suspects. */
export const STANDARD_BAG: Record<string, number> = {
  potion: 2,
  hyperpotion: 3,
  maxpotion: 1,
  fullrestore: 1,
  fullheal: 2,
  revive: 1,
  maxrevive: 1,
  ether: 2,
  elixir: 1,
  xattack: 2,
  xspeed: 2,
};

/** The "Viel" preset bag. */
export const LOTS_BAG: Record<string, number> = {
  potion: 5,
  superpotion: 4,
  hyperpotion: 4,
  maxpotion: 2,
  fullrestore: 2,
  antidote: 2,
  burnheal: 2,
  iceheal: 2,
  awakening: 2,
  paralyzeheal: 2,
  fullheal: 3,
  revive: 2,
  maxrevive: 2,
  ether: 3,
  maxether: 2,
  elixir: 2,
  maxelixir: 1,
  xattack: 3,
  xdefense: 3,
  xspatk: 3,
  xspdef: 3,
  xspeed: 3,
  xaccuracy: 3,
};

/** The preset's fixed bag, or null for "none" / "custom". */
export function presetBag(preset: ItemPreset): Record<string, number> | null {
  if (preset === 'standard') return { ...STANDARD_BAG };
  if (preset === 'lots') return { ...LOTS_BAG };
  return null;
}

/** Which preset `bag` matches (custom when it matches none of the fixed ones). */
export function presetForBag(enabled: boolean, bag: Record<string, number>): ItemPreset {
  if (!enabled) return 'none';
  const same = (fixed: Record<string, number>) =>
    JSON.stringify({ ...bag }) === JSON.stringify({ ...fixed });
  if (same(STANDARD_BAG)) return 'standard';
  if (same(LOTS_BAG)) return 'lots';
  return 'custom';
}

/** Default: no items anywhere (old saved configs load as this). */
export function defaultItemRules(): ItemRules {
  return {
    player: { enabled: false, bag: {} },
    opponent: { mode: 'none' },
    maxUsesPerBattle: 0,
  };
}

function sanitizeBag(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(raw as Record<string, unknown>)) {
    if (!knownBagItemId(id) || typeof n !== 'number' || !Number.isFinite(n)) continue;
    const count = Math.max(0, Math.min(99, Math.floor(n)));
    if (count > 0) out[id] = count;
  }
  return out;
}

/**
 * Reads item rules from untrusted (stored / wire) data. Missing or malformed
 * input becomes the default: player disabled, opponent none, unlimited uses —
 * so saves from before the feature load as if items were off.
 */
export function sanitizeItemRules(raw: unknown): ItemRules {
  const d = defaultItemRules();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const player = (r['player'] ?? {}) as Record<string, unknown>;
  const opp = (r['opponent'] ?? {}) as Record<string, unknown>;
  let opponent: ItemRules['opponent'] = { mode: 'none' };
  if (opp['mode'] === 'random') {
    const count = typeof opp['count'] === 'number' ? Math.max(0, Math.min(99, Math.floor(opp['count']))) : 0;
    const pockets = Array.isArray(opp['pockets'])
      ? (opp['pockets'] as unknown[]).filter((p): p is BagPocket => (BAG_POCKETS as readonly string[]).includes(p as string))
      : [...BAG_POCKETS];
    opponent = { mode: 'random', count, pockets: pockets.length ? pockets : [...BAG_POCKETS] };
  } else if (opp['mode'] === 'custom') {
    opponent = { mode: 'custom', bag: sanitizeBag(opp['bag']) };
  }
  const maxUses =
    typeof r['maxUsesPerBattle'] === 'number' && Number.isFinite(r['maxUsesPerBattle'])
      ? Math.max(0, Math.floor(r['maxUsesPerBattle']))
      : 0;
  return {
    player: { enabled: player['enabled'] === true, bag: sanitizeBag(player['bag']) },
    opponent,
    maxUsesPerBattle: maxUses,
  };
}
