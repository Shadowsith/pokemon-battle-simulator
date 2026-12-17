import {
  clampConfig,
  rulesToNpcOptions,
  defaultCustomBattleConfig,
  defaultOpponentRules,
  sanitizeConfig
} from './custom-battle.model';

describe('custom-battle.model', () => {
  it('defaults to a 3-Pokémon random fight with no constraints', () => {
    const c = defaultCustomBattleConfig();
    expect(c.opponentCount).toBe(3);
    expect(c.mode).toBe('random');
    expect(c.background).toBe('random');
    expect(rulesToNpcOptions(c)).toEqual({});
  });

  it('clamps opponentCount to 1..6 and trims team / distinctTypes to it', () => {
    const c = clampConfig({
      ...defaultCustomBattleConfig(),
      opponentCount: 9,
      forceDistinctTypes: true,
      distinctTypes: ['Fire', 'Water', 'Grass', 'Ice', 'Rock', 'Ghost', 'Dark'],
      team: Array.from({ length: 8 }, (_, i) => ({
        speciesNum: i + 1,
        speciesId: `s${i}`,
        name: `S${i}`,
        types: ['Normal'],
        moves: ['tackle']
      }))
    });
    expect(c.opponentCount).toBe(6);
    expect(c.team.length).toBe(6);
    expect(c.distinctTypes.length).toBe(6);

    const low = clampConfig({ ...defaultCustomBattleConfig(), opponentCount: 0 });
    expect(low.opponentCount).toBe(1);
  });

  it('makes the two type modes mutually exclusive (single type wins)', () => {
    const c = clampConfig({
      ...defaultCustomBattleConfig(),
      forceDistinctTypes: true,
      distinctTypes: ['Fire'],
      forceSingleType: true,
      singleType: 'Water'
    });
    expect(c.forceSingleType).toBe(true);
    expect(c.forceDistinctTypes).toBe(false);
    expect(c.distinctTypes).toEqual([]);
    expect(rulesToNpcOptions(c)).toEqual({ singleType: 'Water' });
  });

  it('maps distinct-type config to guaranteed types', () => {
    const c = clampConfig({
      ...defaultCustomBattleConfig(),
      opponentCount: 4,
      forceDistinctTypes: true,
      distinctTypes: ['Fire', 'Electric']
    });
    expect(rulesToNpcOptions(c)).toEqual({
      distinctPrimaryTypes: true,
      guaranteedTypes: ['Fire', 'Electric']
    });
  });

  it('defaults to singles and needs at least two opponents for doubles', () => {
    expect(defaultCustomBattleConfig().format).toBe('singles');
    const d = clampConfig({ ...defaultCustomBattleConfig(), format: 'doubles', opponentCount: 1 });
    expect(d.format).toBe('doubles');
    expect(d.opponentCount).toBe(2);
    const bogus = clampConfig({ ...defaultCustomBattleConfig(), format: 'triples' as never });
    expect(bogus.format).toBe('singles');
  });

  it('defaults randomNatures to false and keeps it through clampConfig', () => {
    expect(defaultCustomBattleConfig().randomNatures).toBe(false);
    const on = clampConfig({ ...defaultCustomBattleConfig(), randomNatures: true });
    expect(on.randomNatures).toBe(true);
    // The shared opponent rules don't carry it (the tournament stays neutral).
    expect('randomNatures' in defaultOpponentRules()).toBe(false);
  });

  it('reads stored configs back: junk falls back to defaults, a broken team entry is dropped', () => {
    const back = sanitizeConfig({
      format: 'doubles',
      opponentCount: 2,
      mode: 'team',
      team: [
        { speciesNum: 9, speciesId: 'blastoise', name: 'Turtok', types: ['Water'], moves: ['surf'] },
        { speciesId: 'no-number' }
      ],
      randomNatures: 'yes',
      unknownField: 1
    });
    expect(back.mode).toBe('team');
    expect(back.format).toBe('doubles');
    expect(back.team.map((m) => m.speciesId)).toEqual(['blastoise']);
    expect(back.randomNatures).toBe(false);
    expect(back.items.player.enabled).toBe(false);

    const fallback = sanitizeConfig(undefined);
    expect(fallback).toEqual(defaultCustomBattleConfig());
  });

  it('new configs have items disabled; a saved config without items loads as disabled (migration)', () => {
    expect(defaultCustomBattleConfig().items).toEqual({
      player: { enabled: false, bag: {} },
      opponent: { mode: 'none' },
      maxUsesPerBattle: 0,
    });
    // Old save without the field: clampConfig fills in the default.
    const old = { ...defaultCustomBattleConfig() } as Record<string, unknown>;
    delete old['items'];
    expect(clampConfig(old as never).items.player.enabled).toBe(false);
    // A saved custom bag survives clamping with junk dropped.
    const kept = clampConfig({
      ...defaultCustomBattleConfig(),
      items: {
        player: { enabled: true, bag: { hyperpotion: 3, junk: 9 } },
        opponent: { mode: 'custom', bag: { revive: 1 } },
        maxUsesPerBattle: 2,
      },
    });
    expect(kept.items).toEqual({
      player: { enabled: true, bag: { hyperpotion: 3 } },
      opponent: { mode: 'custom', bag: { revive: 1 } },
      maxUsesPerBattle: 2,
    });
  });
});
