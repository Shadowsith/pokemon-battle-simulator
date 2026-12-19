import { ScenarioBuilder } from './scenario-builder';

describe('partial trapping moves', () => {
  it('Fire Spin traps and hurts for 4-5 turns, then frees the target', async () => {
    const scenario = new ScenarioBuilder()
      .seed('firespin')
      .player({ mons: [{ dexId: 143, moves: ['splash'] }] }) // Snorlax
      .opponent({ mons: [{ dexId: 6, moves: ['firespin'] }] }) // Charizard
      .build();
    await scenario.run();
    const keys = scenario.logKeys;
    const start = keys.indexOf('battle.log.bind.start');
    const free = keys.indexOf('battle.log.bind.free');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(free).toBeGreaterThan(start);
    const ticks = keys.slice(start, free).filter((k) => k === 'battle.log.bind.hurt').length;
    expect(ticks).toBeGreaterThanOrEqual(4);
    expect(ticks).toBeLessThanOrEqual(5);
  });
});
