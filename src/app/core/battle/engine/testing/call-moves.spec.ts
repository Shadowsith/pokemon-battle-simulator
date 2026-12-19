import { metronomePool, pickSleepTalk, canMimic } from '../../call-moves';
import { MOVE_LIBRARY } from '../../../models/move.model';
import { ScenarioBuilder } from './scenario-builder';

describe('call moves', () => {
  it('the Metronome pool excludes banned moves', () => {
    const ids = metronomePool().map((m) => m.showdownId);
    expect(ids.length).toBeGreaterThan(200);
    expect(ids).not.toContain('metronome');
    expect(ids).not.toContain('protect');
  });

  it('Sleep Talk never picks a call or charge move; Mimic refuses Metronome', () => {
    const get = (id: string) => MOVE_LIBRARY.find((m) => m.showdownId === id)!;
    const pick = pickSleepTalk([get('metronome'), get('solarbeam'), get('tackle')], 0.9);
    expect(pick?.showdownId).toBe('tackle');
    expect(canMimic('metronome')).toBeFalse();
    expect(canMimic('tackle')).toBeTrue();
  });

  it('Metronome uses a second move', async () => {
    const scenario = new ScenarioBuilder()
      .seed('metronome')
      .player({ mons: [{ dexId: 143, moves: ['metronome'] }] })
      .opponent({ mons: [{ dexId: 113, moves: ['splash'] }] })
      .build();
    await scenario.run();
    const uses = scenario.logKeys.filter((k) => k === 'battle.log.usesMove').length;
    expect(uses).toBeGreaterThan(scenario.sides.player.requests.length);
  });

  it('Sleep Talk fails while awake but works asleep', async () => {
    const awake = new ScenarioBuilder()
      .seed('sleeptalk-awake')
      .player({ mons: [{ dexId: 143, moves: ['sleeptalk', 'tackle'] }] })
      .opponent({ mons: [{ dexId: 113, moves: ['splash'] }] })
      .build();
    await awake.run();
    expect(awake.logKeys).toContain('battle.log.failed');

    const asleep = new ScenarioBuilder()
      .seed('sleeptalk-asleep')
      .player({ mons: [{ dexId: 143, moves: ['sleeptalk', 'tackle'], status: { major: 'slp', sleepTurns: 3 } }] })
      .opponent({ mons: [{ dexId: 113, moves: ['splash'] }] })
      .build();
    await asleep.run();
    expect(asleep.logKeys.filter((k) => k === 'battle.log.usesMove').length).toBeGreaterThan(2);
  });

  it('Mimic copies the foe\'s last move', async () => {
    const scenario = new ScenarioBuilder()
      .seed('mimic')
      .player({ mons: [{ dexId: 143, moves: ['mimic'] }] })
      .opponent({ mons: [{ dexId: 113, moves: ['softboiled'] }] })
      .build();
    await scenario.run();
    expect(scenario.logKeys).toContain('battle.log.mimic');
  });
});
