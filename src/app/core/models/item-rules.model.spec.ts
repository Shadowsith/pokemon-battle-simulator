import {
  ITEM_PRESETS,
  LOTS_BAG,
  STANDARD_BAG,
  defaultItemRules,
  presetBag,
  presetForBag,
  sanitizeItemRules,
} from './item-rules.model';

describe('sanitizeItemRules', () => {
  it('missing input becomes the default: player disabled, opponent none, unlimited uses', () => {
    expect(sanitizeItemRules(undefined)).toEqual(defaultItemRules());
    expect(sanitizeItemRules(null)).toEqual(defaultItemRules());
    expect(sanitizeItemRules('potion')).toEqual(defaultItemRules());
  });

  it('drops unknown item ids and clamps counts, keeps valid custom bags', () => {
    const r = sanitizeItemRules({
      player: { enabled: true, bag: { potion: 3, hyperpotion: 250, leftovers: 2, ether: -1 } },
      opponent: { mode: 'custom', bag: { revive: 2, masterball: 1 } },
      maxUsesPerBattle: 4,
    });
    expect(r.player).toEqual({ enabled: true, bag: { potion: 3, hyperpotion: 99 } });
    expect(r.opponent).toEqual({ mode: 'custom', bag: { revive: 2 } });
    expect(r.maxUsesPerBattle).toBe(4);
  });

  it('keeps a random opponent spec but repairs its pockets and count', () => {
    const r = sanitizeItemRules({
      opponent: { mode: 'random', count: 500, pockets: ['hp', 'nonsense'] },
    });
    expect(r.opponent).toEqual({ mode: 'random', count: 99, pockets: ['hp'] });
    // Empty pockets fall back to all pockets.
    expect(sanitizeItemRules({ opponent: { mode: 'random', count: 3, pockets: [] } }).opponent)
      .toEqual({ mode: 'random', count: 3, pockets: ['hp', 'status', 'revive', 'pp', 'battle'] });
  });

  it('unknown opponent modes become none; junk maxUses becomes 0', () => {
    const r = sanitizeItemRules({ opponent: { mode: 'everything' }, maxUsesPerBattle: 'lots' });
    expect(r.opponent).toEqual({ mode: 'none' });
    expect(r.maxUsesPerBattle).toBe(0);
  });
});

describe('item presets', () => {
  it('standard and lots have fixed bags, none and custom do not', () => {
    expect(presetBag('standard')).toEqual(STANDARD_BAG);
    expect(presetBag('lots')).toEqual(LOTS_BAG);
    expect(presetBag('none')).toBeNull();
    expect(presetBag('custom')).toBeNull();
    expect(ITEM_PRESETS).toEqual(['none', 'standard', 'lots', 'custom']);
  });

  it('presetForBag recognises the fixed bags and falls back to custom', () => {
    expect(presetForBag(false, {})).toBe('none');
    expect(presetForBag(true, { ...STANDARD_BAG })).toBe('standard');
    expect(presetForBag(true, { ...LOTS_BAG })).toBe('lots');
    expect(presetForBag(true, { potion: 1 })).toBe('custom');
  });
});
