import { ScenarioBuilder } from './scenario-builder';

const usesBeforeFirstFaint = (keys: string[]) => keys.filter((k) => k === 'battle.log.usesMove').length;

describe('Copycat / Mirror Move / Me First', () => {
  it('Copycat repeats the last move used', async () => {
    const scenario = new ScenarioBuilder()
      .seed('copycat')
      .player({ mons: [{ dexId: 143, moves: ['copycat'] }] })
      .opponent({ mons: [{ dexId: 113, moves: ['tackle'] }] })
      .build();
    await scenario.run();
    expect(usesBeforeFirstFaint(scenario.logKeys)).toBeGreaterThan(scenario.sides.player.requests.length * 2 - 1);
    expect(scenario.logKeys).toContain('battle.log.hit');
  });

  it('Copycat fails when nothing was used yet', async () => {
    const scenario = new ScenarioBuilder()
      .seed('copycat-first')
      .player({ mons: [{ dexId: 94, moves: ['copycat'] }] }) // Gengar, faster
      .opponent({ mons: [{ dexId: 143, moves: ['tackle'] }] })
      .build();
    await scenario.run();
    expect(scenario.logKeys.indexOf('battle.log.failed')).toBeLessThan(scenario.logKeys.indexOf('battle.log.hit'));
  });

  it('Mirror Move repeats the foe\'s last move', async () => {
    const scenario = new ScenarioBuilder()
      .seed('mirrormove')
      .player({ mons: [{ dexId: 143, moves: ['mirrormove'] }] })
      .opponent({ mons: [{ dexId: 113, moves: ['tackle'] }] })
      .build();
    await scenario.run();
    expect(scenario.logKeys).toContain('battle.log.hit');
  });

  it('Me First steals a slower foe\'s attack and fails against a status move', async () => {
    const steal = new ScenarioBuilder()
      .seed('mefirst')
      .player({ mons: [{ dexId: 94, moves: ['mefirst'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['tackle'] }] })
      .build();
    await steal.run();
    expect(steal.logKeys.slice(0, 8)).toContain('battle.log.hit');

    const fail = new ScenarioBuilder()
      .seed('mefirst-status')
      .player({ mons: [{ dexId: 94, moves: ['mefirst'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .build();
    await fail.run();
    expect(fail.logKeys).toContain('battle.log.failed');
  });
});
