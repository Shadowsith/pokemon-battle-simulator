import { bindDamage, bindTurns } from '../../binding';
import { flingOf, naturalGiftOf } from '../../item-moves';
import { beatUpPower, magnitudeRoll, presentRoll, trumpCardPower } from '../../variable-power';
import { ScenarioBuilder } from './scenario-builder';

describe('rolled and resource powers', () => {
  it('Magnitude spans levels 4-10 (power 10-150)', () => {
    expect(magnitudeRoll(0)).toEqual({ level: 4, power: 10 });
    expect(magnitudeRoll(0.5)).toEqual({ level: 7, power: 70 });
    expect(magnitudeRoll(0.999)).toEqual({ level: 10, power: 150 });
  });

  it('Present rolls 40 / 80 / 120 power or a heal', () => {
    expect([presentRoll(0), presentRoll(0.5), presentRoll(0.75), presentRoll(0.9)]).toEqual([40, 80, 120, null]);
  });

  it('Trump Card grows as PP run out', () => {
    expect([5, 3, 2, 1, 0].map(trumpCardPower)).toEqual([40, 50, 60, 80, 200]);
  });

  it('Beat Up power is 5 + base Attack / 10', () => {
    expect(beatUpPower(130)).toBe(18);
  });

  it('Binding Band and Grip Claw change a bind', () => {
    expect(bindTurns(0.1, true)).toBe(7);
    expect(bindDamage(240)).toBe(30);
    expect(bindDamage(240, true)).toBe(40);
  });

  it('knows item data for Natural Gift and Fling', () => {
    expect(naturalGiftOf('liechiberry')?.type).toBe('Grass');
    expect(naturalGiftOf('leftovers')).toBeNull();
    expect(flingOf('poisonbarb')).toEqual({ power: 70, status: 'psn' });
    expect(flingOf('leftovers')).toEqual({ power: 10 });
    expect(flingOf(null)).toBeNull();
  });
});

describe('item and roll moves in battle', () => {
  const snorlax = { dexId: 143, boosts: { def: 6, spd: 6 } as const };

  it('Natural Gift eats the berry and hits', async () => {
    const sc = new ScenarioBuilder()
      .seed('gift')
      .player({ mons: [{ dexId: 143, moves: ['naturalgift'], item: 'occaberry' }] })
      .opponent({ mons: [{ ...snorlax, moves: ['splash'] }] })
      .build();
    await sc.run();
    expect(sc.logKeys).toContain('battle.log.hit');
    expect(sc.state.teamOf('player')[0].item).toBeNull();
  });

  it('Natural Gift fails without a berry', async () => {
    const sc = new ScenarioBuilder()
      .seed('gift-none')
      .player({ mons: [{ dexId: 143, moves: ['naturalgift'], item: 'leftovers' }] })
      .opponent({ mons: [{ ...snorlax, moves: ['splash'] }] })
      .build();
    await sc.run();
    const failed = sc.logKeys.indexOf('battle.log.failed');
    const hit = sc.logKeys.indexOf('battle.log.hit'); // only Struggle, once the PP are gone
    expect(failed).toBeGreaterThanOrEqual(0);
    expect(hit === -1 || failed < hit).toBeTrue();
  });

  it('Fling throws the item and poisons with a Poison Barb', async () => {
    const sc = new ScenarioBuilder()
      .seed('fling')
      .player({ mons: [{ dexId: 143, moves: ['fling'], item: 'poisonbarb' }] })
      // Thick Fat, not Immunity (which would keep the poison off).
      .opponent({ mons: [{ ...snorlax, moves: ['splash'], ability: 'thickfat' }] })
      .build();
    await sc.run();
    expect(sc.logKeys).toContain('battle.log.status.inflict.psn');
    expect(sc.state.teamOf('player')[0].item).toBeNull();
  });

  it('Magnitude announces its level', async () => {
    const sc = new ScenarioBuilder()
      .seed('magnitude')
      .player({ mons: [{ dexId: 143, moves: ['magnitude'] }] })
      .opponent({ mons: [{ ...snorlax, moves: ['splash'] }] })
      .build();
    await sc.run();
    expect(sc.logKeys).toContain('battle.log.magnitude');
  });

  it('Trump Card and Present resolve', async () => {
    for (const move of ['trumpcard', 'present']) {
      const sc = new ScenarioBuilder()
        .seed(move)
        .player({ mons: [{ dexId: 143, moves: [move] }] })
        .opponent({ mons: [{ ...snorlax, moves: ['splash'], currentHp: 300 }] })
        .build();
      await sc.run();
      expect(sc.logKeys.some((k) => k === 'battle.log.hit' || k === 'battle.log.present.heal')).toBeTrue();
    }
  });

  it('Beat Up hits once per healthy party member', async () => {
    const sc = new ScenarioBuilder()
      .seed('beatup')
      .player({
        mons: [
          { dexId: 143, moves: ['beatup'] },
          { dexId: 6, moves: ['splash'] },
          { dexId: 9, moves: ['splash'], status: { major: 'brn' } },
        ],
      })
      .opponent({ mons: [{ ...snorlax, moves: ['splash'] }] })
      .build();
    await sc.run();
    const first = sc.logKeys.indexOf('battle.log.usesMove');
    const firstTurn = sc.logKeys.slice(first, sc.logKeys.indexOf('battle.log.usesMove', first + 1));
    expect(firstTurn.filter((k) => k === 'battle.log.hit').length).toBe(2);
  });

  it('Grip Claw holds a target for 7 ticks', async () => {
    const sc = new ScenarioBuilder()
      .seed('gripclaw')
      .player({ mons: [{ dexId: 143, moves: ['splash'], maxHp: 9000 }] })
      .opponent({ mons: [{ dexId: 6, moves: ['firespin'], item: 'gripclaw' }] })
      .build();
    await sc.run();
    const keys = sc.logKeys;
    const start = keys.indexOf('battle.log.bind.start');
    const ticks = keys.slice(start, keys.indexOf('battle.log.bind.free')).filter((k) => k === 'battle.log.bind.hurt').length;
    expect(ticks).toBe(7);
  });
});
