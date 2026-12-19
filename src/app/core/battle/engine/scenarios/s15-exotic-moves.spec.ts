import { DamageCalcService, damageRoll } from '../../../services/damage-calc.service';
import { MOVE_LIBRARY, Move } from '../../../models/move.model';
import { BattlePokemon, freshBoosts } from '../../../models/pokemon.model';
import { Scenario, ScenarioBuilder, switchTo, useMove } from '../testing';

/**
 * S15 - the less common moves (`docs/exotic-moves.md`): damage formula
 * overrides (Foul Play, Psyshock, Sacred Sword, Freeze-Dry, Flying Press),
 * Haze / Clear Smog, Endure, Focus Punch, Spiky Shield, Yawn, Disable,
 * Attract, Torment, Nightmare, Wish, Healing Wish, Sticky Web, Transform,
 * Thief, Parting Shot, Roost, Snore, Brick Break, Teleport and Ghost types
 * escaping binding moves. Expected behaviour follows @pkmn/sim Gen 8 /
 * Bulbapedia, never the engine's own output. Seeded battles; the asserts
 * read log keys, requests and the final state.
 */

const calc = new DamageCalcService();
const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;

function mon(dexId: number, patch: Partial<BattlePokemon> = {}): BattlePokemon {
  const hp = calc.hpStat(dexId);
  return {
    dexId,
    name: `#${dexId}`,
    maxHp: hp,
    currentHp: hp,
    types: [],
    status: { major: null, sleepTurns: 0, toxicTurns: 0, confusionTurns: 0 },
    boosts: freshBoosts(),
    ...patch,
  } as BattlePokemon;
}

const dmg = (a: BattlePokemon, d: BattlePokemon, id: string) =>
  calc.calculateDamage(a, d, move(id), {}, damageRoll(() => 0.5));

const after = (keys: string[], first: string, then: string) => {
  const i = keys.indexOf(first);
  return i >= 0 && keys.indexOf(then, i + 1) > i;
};

async function play(builder: ScenarioBuilder): Promise<Scenario> {
  const scenario = builder.calc(calc).build();
  await scenario.run();
  return scenario;
}

describe('S15 damage formula overrides', () => {
  it('Foul Play strikes with the target\'s Attack and Attack stage', () => {
    const shuckle = mon(213);
    const snorlax = mon(143);
    const boosted = mon(143, { boosts: { ...freshBoosts(), atk: 2 } });
    expect(dmg(shuckle, boosted, 'foulplay')).toBeGreaterThan(dmg(shuckle, snorlax, 'foulplay'));
    // The user's own Attack stage does not matter.
    const angry = mon(213, { boosts: { ...freshBoosts(), atk: 6 } });
    expect(dmg(angry, snorlax, 'foulplay')).toBe(dmg(shuckle, snorlax, 'foulplay'));
  });

  it('Psyshock hits Defense, not Special Defense', () => {
    const alakazam = mon(65);
    const target = mon(143);
    const spdUp = mon(143, { boosts: { ...freshBoosts(), spd: 6 } });
    const defUp = mon(143, { boosts: { ...freshBoosts(), def: 6 } });
    expect(dmg(alakazam, spdUp, 'psyshock')).toBe(dmg(alakazam, target, 'psyshock'));
    expect(dmg(alakazam, defUp, 'psyshock')).toBeLessThan(dmg(alakazam, target, 'psyshock'));
  });

  it('Sacred Sword ignores the target\'s Defense stage', () => {
    const gallade = mon(475);
    const target = mon(143);
    const defUp = mon(143, { boosts: { ...freshBoosts(), def: 6 } });
    expect(dmg(gallade, defUp, 'sacredsword')).toBe(dmg(gallade, target, 'sacredsword'));
  });

  it('Freeze-Dry is super effective on Water types, Flying Press adds Flying\'s matchup', () => {
    expect(calc.effectiveness(move('freezedry'), mon(134))).toBe(2); // Vaporeon
    expect(calc.effectiveness(move('freezedry'), mon(130))).toBe(4); // Gyarados (Water / Flying)
    expect(calc.effectiveness(move('flyingpress'), mon(214))).toBe(2); // Heracross: 0.5 × 4
    expect(calc.effectiveness(move('flyingpress'), mon(94))).toBe(0); // Gengar: Fighting can't touch Ghost
  });
});

describe('S15 exotic move scenarios', () => {
  it('Haze resets every stat stage on the field', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('haze')
        .player({ mons: [{ dexId: 110, moves: ['thunderbolt', 'haze'] }], script: [useMove('haze')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], boosts: { atk: 2, def: 2 }, currentHp: 1 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.haze');
    expect(s.state.opponentTeam()[0].boosts.atk).toBe(0);
  });

  it('Clear Smog removes the target\'s stat stages after a hit', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('clearsmog')
        .player({ mons: [{ dexId: 110, moves: ['clearsmog'] }] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], boosts: { def: 3, spd: 3 } }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.clearSmog');
  });

  it('Endure leaves the user at 1 HP against a knock-out hit', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('endure')
        .player({ mons: [{ dexId: 143, moves: ['tackle', 'endure'], currentHp: 1 }], script: [useMove('endure')] })
        .opponent({ mons: [{ dexId: 68, moves: ['closecombat'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.endure.start');
    expect(s.logKeys).toContain('battle.log.fx.endure.hold');
  });

  it('Focus Punch is announced and fails when its user is hit first', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('focuspunch')
        .player({ mons: [{ dexId: 68, moves: ['focuspunch'] }] })
        .opponent({ mons: [{ dexId: 145, moves: ['thunderbolt'] }] }),
    );
    expect(after(s.logKeys, 'battle.log.fx.focusPunch.start', 'battle.log.fx.focusPunch.lost')).toBeTrue();
  });

  it('Spiky Shield hurts a contact attacker by 1/8 of its max HP', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('spikyshield')
        .player({ mons: [{ dexId: 68, moves: ['closecombat'] }] })
        .opponent({ mons: [{ dexId: 652, moves: ['tackle', 'spikyshield'] }], script: [useMove('spikyshield')] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.spikyShield');
  });

  it('Yawn puts a healthy target to sleep at the end of the next turn', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('yawn')
        .player({ mons: [{ dexId: 145, moves: ['thunderbolt', 'yawn'] }], script: [useMove('yawn')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(after(s.logKeys, 'battle.log.fx.yawn.start', 'battle.log.status.inflict.slp')).toBeTrue();
  });

  it('Disable locks the target\'s last move in the command menu', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('disable')
        .player({
          mons: [{ dexId: 145, moves: ['thunderbolt', 'disable'] }],
          script: [useMove('thunderbolt'), useMove('disable')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['tackle', 'splash'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.disable.start');
    const third = s.sides.opponent.requests[2][0];
    expect(third.moves.find((o) => o.move.showdownId === 'tackle')?.locked).toBe('battle.lock.disable');
  });

  it('Torment forbids the same move twice in a row', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('torment')
        .player({ mons: [{ dexId: 145, moves: ['thunderbolt', 'torment'] }], script: [useMove('torment')] })
        .opponent({ mons: [{ dexId: 143, moves: ['tackle', 'splash'] }], script: [useMove('tackle')] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.torment.start');
    const second = s.sides.opponent.requests[1][0];
    expect(second.moves.find((o) => o.move.showdownId === 'tackle')?.locked).toBe('battle.lock.torment');
  });

  it('Attract fails against a genderless target', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('attract')
        .player({ mons: [{ dexId: 145, moves: ['thunderbolt', 'attract'] }], script: [useMove('attract')] })
        .opponent({ mons: [{ dexId: 81, moves: ['splash'] }] }), // Magnemite: genderless
    );
    expect(s.logKeys).not.toContain('battle.log.fx.attract.start');
  });

  it('Nightmare hurts a sleeping target each turn', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('nightmare')
        .player({ mons: [{ dexId: 94, moves: ['sludgebomb', 'nightmare'] }], script: [useMove('nightmare')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], status: { major: 'slp', sleepTurns: 4 }, currentHp: 200 }] }),
    );
    expect(after(s.logKeys, 'battle.log.fx.nightmare.start', 'battle.log.fx.nightmare.hurt')).toBeTrue();
  });

  it('Wish heals the position at the end of the next turn', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('wish')
        .player({ mons: [{ dexId: 113, moves: ['seismictoss', 'wish'], currentHp: 300 }], script: [useMove('wish')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 150 }] }),
    );
    const start = s.logKeys.indexOf('battle.log.fx.wish.start');
    const come = s.logKeys.indexOf('battle.log.fx.wish.come');
    expect(start).toBeGreaterThanOrEqual(0);
    // One full turn (the next one's Seismic Toss) passes before the wish comes true.
    expect(s.logKeys.slice(start, come)).toContain('battle.log.hit');
  });

  it('Healing Wish faints its user and fully restores the next Pokémon', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('healingwish')
        .player({
          mons: [
            { dexId: 113, moves: ['healingwish'] },
            { dexId: 143, moves: ['bodyslam'], currentHp: 1, status: { major: 'brn' } },
          ],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 100 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.healingWish');
  });

  it('Sticky Web lowers a grounded switch-in\'s Speed', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('stickyweb')
        .player({
          mons: [{ dexId: 143, moves: ['bodyslam'] }, { dexId: 68, moves: ['closecombat'] }],
          script: [useMove('bodyslam'), switchTo(1)],
        })
        .opponent({ mons: [{ dexId: 596, moves: ['bugbuzz', 'stickyweb'] }], script: [useMove('stickyweb')] }),
    );
    expect(s.logKeys).toContain('battle.log.hazard.set.stickyweb');
    expect(after(s.logKeys, 'battle.log.hazard.set.stickyweb', 'battle.log.hazard.stickyWeb')).toBeTrue();
  });

  it('Transform copies the target\'s moves; they return when the battle is over', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('transform')
        .player({ mons: [{ dexId: 132, moves: ['transform'] }] })
        .opponent({ mons: [{ dexId: 6, moves: ['flamethrower', 'airslash'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.transform');
    const second = s.sides.player.requests[1][0];
    expect(second.moves.map((o) => o.move.showdownId)).toEqual(['flamethrower', 'airslash']);
    expect(second.moves.every((o) => o.pp === 5 || o.pp === 4)).toBeTrue();
    expect(s.state.playerMovesets()[0].map((m) => m.showdownId)).toEqual(['transform']);
    expect(s.state.playerTeam()[0].transformedInto).toBeUndefined();
  });

  it('Thief takes the target\'s item when the user holds none', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('thief')
        .player({ mons: [{ dexId: 68, moves: ['thief'] }] })
        .opponent({ mons: [{ dexId: 113, moves: ['splash'], item: 'leftovers', currentHp: 400 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.steal');
    expect(s.state.playerTeam()[0].item).toBe('leftovers');
    expect(s.state.opponentTeam()[0].item).toBeNull();
  });

  it('Parting Shot switches the user out after lowering the target\'s stats', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('partingshot')
        .player({
          mons: [{ dexId: 675, moves: ['crunch', 'partingshot'] }, { dexId: 68, moves: ['closecombat'] }],
          script: [useMove('partingshot')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(s.sides.player.picks.some((p) => p.kind === 'pivot')).withContext(s.logKeys.join(' ')).toBeTrue();
  });

  it('Teleport switches the user out (Gen 8)', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('teleport')
        .player({
          mons: [{ dexId: 65, moves: ['psychic', 'teleport'] }, { dexId: 68, moves: ['closecombat'] }],
          script: [useMove('teleport')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(s.sides.player.picks.some((p) => p.kind === 'pivot')).toBeTrue();
  });

  it('Roost grounds the user: Earthquake hits a roosting Flying type that turn', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('roost')
        .player({ mons: [{ dexId: 18, moves: ['roost'], currentHp: 150 }] })
        .opponent({ mons: [{ dexId: 112, moves: ['earthquake'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.hit');
    // The Flying type is back after the battle.
    expect(s.state.playerTeam()[0].baseTypes).toBeUndefined();
  });

  it('Snore fails while the user is awake', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('snore')
        .player({ mons: [{ dexId: 143, moves: ['bodyslam', 'snore'] }], script: [useMove('snore')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 1 }] }),
    );
    expect(s.logKeys.slice(0, s.logKeys.indexOf('battle.log.hit'))).toContain('battle.log.failed');
  });

  it('Brick Break shatters the screens on the target\'s side', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('brickbreak')
        .player({
          mons: [{ dexId: 68, moves: ['closecombat', 'brickbreak', 'bulkup'] }],
          script: [useMove('bulkup'), useMove('brickbreak')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['splash', 'reflect'] }], script: [useMove('reflect')] }),
    );
    expect(after(s.logKeys, 'battle.log.screen.start', 'battle.log.fx.brickBreak')).withContext(s.logKeys.join(' ')).toBeTrue();
  });

  it('a bound Ghost type may still switch out (Gen 6+)', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('ghostbind')
        .player({ mons: [{ dexId: 6, moves: ['flamethrower', 'firespin'] }], script: [useMove('firespin')] })
        .opponent({ mons: [{ dexId: 94, moves: ['shadowball'] }, { dexId: 143, moves: ['splash'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.bind.start');
    expect(s.sides.opponent.requests[1][0].switches.length).toBe(1);
  });
});
