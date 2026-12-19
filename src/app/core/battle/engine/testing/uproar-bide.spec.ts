import { ScenarioBuilder } from './scenario-builder';

describe('Uproar', () => {
  it('wakes a sleeping foe and locks the user in without confusion', async () => {
    const sc = new ScenarioBuilder()
      .seed('uproar')
      .player({ mons: [{ dexId: 143, moves: ['uproar', 'splash'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], boosts: { def: 6, spd: 6 }, status: { major: 'slp', sleepTurns: 5 } }] })
      .build();
    await sc.run();
    expect(sc.logKeys).toContain('battle.log.status.wokeUp');
    expect(sc.logKeys).not.toContain('battle.log.status.inflict.confusion');
    expect(sc.logKeys.filter((k) => k === 'battle.log.usesMove').length).toBeGreaterThan(sc.sides.player.requests.length);
  });
});

describe('Bide', () => {
  it('stores for two turns and then hits back', async () => {
    const sc = new ScenarioBuilder()
      .seed('bide')
      .player({ mons: [{ dexId: 143, moves: ['bide'] }] })
      .opponent({ mons: [{ dexId: 113, moves: ['tackle'] }] })
      .build();
    await sc.run();
    const keys = sc.logKeys;
    expect(keys).toContain('battle.log.bide.start');
    expect(keys).toContain('battle.log.bide.storing');
    const unleash = keys.indexOf('battle.log.bide.unleash');
    expect(unleash).toBeGreaterThan(-1);
    expect(keys.slice(unleash)).toContain('battle.log.hit');
  });

  it('fails when nothing was stored', async () => {
    const sc = new ScenarioBuilder()
      .seed('bide-empty')
      .player({ mons: [{ dexId: 143, moves: ['bide'] }] })
      .opponent({ mons: [{ dexId: 113, moves: ['splash'] }] })
      .build();
    await sc.run();
    const keys = sc.logKeys;
    expect(keys.slice(keys.indexOf('battle.log.bide.unleash'))).toContain('battle.log.failed');
  });
});

describe('Final Gambit', () => {
  it('deals the user\'s HP and faints the user', async () => {
    const sc = new ScenarioBuilder()
      .seed('gambit')
      .player({ mons: [{ dexId: 143, moves: ['finalgambit'], currentHp: 200 }] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .build();
    const outcome = await sc.run();
    expect(outcome).toBe('loss');
    expect(sc.logKeys).toContain('battle.log.finalGambit');
  });
});
