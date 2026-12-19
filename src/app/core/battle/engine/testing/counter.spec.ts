import { ScenarioBuilder } from './scenario-builder';

/** Counter / Mirror Coat / Metal Burst answer the foe's hit of this turn. */
describe('reactive moves', () => {
  it('Counter returns double a physical hit and wins the duel in one turn', async () => {
    const scenario = new ScenarioBuilder()
      .seed('counter')
      .player({ mons: [{ dexId: 143, moves: ['counter'] }] }) // Snorlax
      .opponent({ mons: [{ dexId: 68, moves: ['brickbreak'] }] }) // Machamp
      .build();
    const outcome = await scenario.run();
    expect(outcome).toBe('win');
    expect(scenario.sides.player.requests.length).toBe(1);
  });

  it('Counter fails against a special hit', async () => {
    const scenario = new ScenarioBuilder()
      .seed('counter-special')
      .player({ mons: [{ dexId: 143, moves: ['counter'] }] })
      .opponent({ mons: [{ dexId: 65, moves: ['psychic'] }] }) // Alakazam
      .build();
    await scenario.run();
    expect(scenario.logKeys).toContain('battle.log.failed');
  });

  it('Mirror Coat answers a special hit', async () => {
    const scenario = new ScenarioBuilder()
      .seed('mirrorcoat')
      .player({ mons: [{ dexId: 143, moves: ['mirrorcoat'] }] })
      .opponent({ mons: [{ dexId: 63, moves: ['psychic'] }] }) // Abra
      .build();
    const outcome = await scenario.run();
    expect(outcome).toBe('win');
    expect(scenario.sides.player.requests.length).toBe(1);
  });
});

describe('Dream Eater', () => {
  it('has no effect on a target that is awake', async () => {
    const scenario = new ScenarioBuilder()
      .seed('dream-eater')
      .player({ mons: [{ dexId: 94, moves: ['dreameater'] }] }) // Gengar
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .build();
    await scenario.run();
    expect(scenario.logKeys.slice(0, 6)).toContain('battle.log.noEffect');
  });
});
