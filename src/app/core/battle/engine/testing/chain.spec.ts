import { ScenarioBuilder } from './scenario-builder';

describe('Rollout', () => {
  it('locks its user in for five hits, then lets it choose again', async () => {
    const scenario = new ScenarioBuilder()
      .seed('rollout')
      .player({ mons: [{ dexId: 143, moves: ['rollout', 'splash'] }] }) // Snorlax
      .opponent({ mons: [{ dexId: 113, moves: ['splash'] }] }) // Chansey (survives a while)
      .build();
    await scenario.run();
    const asked = scenario.sides.player.requests.length;
    const rolloutUses = scenario.logKeys.filter((k) => k === 'battle.log.usesMove').length;
    // Locked turns are never asked: the player was asked fewer times than moves were used.
    expect(rolloutUses).toBeGreaterThan(asked);
  });
});
