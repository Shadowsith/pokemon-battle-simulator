import { ScenarioBuilder } from './scenario-builder';

describe('Outrage', () => {
  it('locks the user in for 2-3 turns and then confuses it', async () => {
    const scenario = new ScenarioBuilder()
      .seed('outrage')
      .player({ mons: [{ dexId: 149, moves: ['outrage', 'splash'] }] }) // Dragonite
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], boosts: { def: 6 } }] }) // Snorlax, bulky
      .build();
    await scenario.run();
    const keys = scenario.logKeys;
    expect(keys).toContain('battle.log.status.inflict.confusion');
    // Locked turns are never asked, so the player is asked fewer times than moves are used.
    expect(keys.filter((k) => k === 'battle.log.usesMove').length).toBeGreaterThan(scenario.sides.player.requests.length);
  });
});
