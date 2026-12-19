import { DamageCalcService, damageRoll } from '../../../services/damage-calc.service';
import { MOVE_LIBRARY, Move } from '../../../models/move.model';
import { BattlePokemon, freshBoosts } from '../../../models/pokemon.model';
import { Slot } from '../../battle-format';
import { PowerPlan } from '../resolver/power-moves';
import { HitContext } from '../resolver/resolver-base';
import { Scenario, ScenarioBuilder, useMove } from '../testing';

/**
 * S16 - the rest of the less common moves (`docs/exotic-moves.md`): stat
 * moves (Growth, Acupressure, Power Trick, Psych Up, Heart Swap, Power
 * Split, Topsy-Turvy, Refresh, Minimize), side and field timers (Mist,
 * Safeguard, Lucky Chant, Gravity, Wonder Room, Magic Room), per-Pokémon
 * volatiles (Aqua Ring, Ingrain, Magnet Rise, Telekinesis, Heal Block,
 * Embargo, Magic Coat, Rage), type and item moves (Soak, Trick-or-Treat,
 * Reflect Type, Bestow, Spite, Recycle, Pluck, Belch, Incinerate) and
 * attacks with their own rules (Feint, False Swipe, Fell Stinger, Smack
 * Down, Thousand Arrows, Sky Drop, Last Resort, Brine, Triple Kick, Echoed
 * Voice, Fusion Flare / Bolt). Expected behaviour follows @pkmn/sim Gen 8 /
 * Bulbapedia. Seeded battles; the asserts read log keys, requests and state.
 */

const calc = new DamageCalcService();
const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;
const P0: Slot = { side: 'player', pos: 0 };
const O0: Slot = { side: 'opponent', pos: 0 };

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

const after = (keys: string[], first: string, then: string) => {
  const i = keys.indexOf(first);
  return i >= 0 && keys.indexOf(then, i + 1) > i;
};

/** Keys logged between the first `from` and the next `to` (or the end). */
const between = (keys: string[], from: string, to: string) => {
  const i = keys.indexOf(from);
  if (i < 0) return [];
  const j = keys.indexOf(to, i + 1);
  return keys.slice(i + 1, j < 0 ? undefined : j);
};

async function play(builder: ScenarioBuilder): Promise<Scenario> {
  const scenario = builder.calc(calc).build();
  await scenario.run();
  return scenario;
}

/** The resolver's power hooks, reached for direct checks. */
interface PowerHooks {
  planPower(move: Move, user: Slot): Promise<PowerPlan | null>;
  targetPowerMult(move: Move, user: Slot, t: Slot): number;
  performExoticMove(move: Move, user: Slot): Promise<boolean>;
}
const hooks = (s: Scenario) => s.engine.resolver as unknown as PowerHooks;

describe('S16 damage rules of the field moves', () => {
  it('Wonder Room makes a physical hit use the target\'s Sp. Def', () => {
    const cloyster = mon(91); // Defense 180, Sp. Def 45
    const attacker = mon(143);
    const plain = calc.calculateDamage(attacker, cloyster, move('bodyslam'), {}, damageRoll(() => 0.5));
    const room = calc.calculateDamage(attacker, cloyster, move('bodyslam'), { wonderRoom: true }, damageRoll(() => 0.5));
    expect(room).toBeGreaterThan(plain * 2);
  });

  it('a grounded Flying type is hit by Ground moves', () => {
    expect(calc.effectiveness(move('earthquake'), mon(6))).toBe(0);
    expect(calc.effectiveness(move('earthquake'), mon(6), undefined, true)).toBe(2);
  });

  it('Gravity raises accuracy by 5/3', () => {
    const user = mon(143);
    const target = mon(143);
    expect(calc.hitChance(move('focusblast'), user, target, null, true)).toBe(1);
    expect(calc.hitChance(move('focusblast'), user, target)).toBeCloseTo(0.7);
  });

  it('Autotomize\'s weight loss never drops below 0.1 kg', () => {
    expect(calc.weightKg(mon(208))).toBe(400); // Steelix
    expect(calc.weightKg(mon(208, { weightLossKg: 100 }))).toBe(300);
    expect(calc.weightKg(mon(25, { weightLossKg: 100 }))).toBe(0.1);
  });
});

describe('S16 stat moves', () => {
  it('Growth raises Attack and Sp. Atk by two stages in the sun', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('growth')
        .player({ mons: [{ dexId: 3, moves: ['gigadrain', 'sunnyday', 'growth'] }], script: [useMove('sunnyday'), useMove('growth')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 300 }] }),
    );
    expect(s.logKeys).toContain('battle.log.stat.upStrong');
  });

  it('Power Trick, Refresh and Acupressure play their effect', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('selfstat')
        .player({
          mons: [{ dexId: 213, moves: ['seismictoss', 'powertrick', 'refresh', 'acupressure'], status: { major: 'brn' } }],
          script: [useMove('powertrick'), useMove('refresh'), useMove('acupressure')],
        })
        .opponent({ mons: [{ dexId: 113, moves: ['splash'], currentHp: 300 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.powerTrick');
    expect(s.logKeys).toContain('battle.log.fx.refresh');
    expect(after(s.logKeys, 'battle.log.fx.refresh', 'battle.log.stat.upStrong')).toBeTrue();
  });

  it('Psych Up, Heart Swap and Power Split work on the target', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('swaps')
        .player({
          mons: [{ dexId: 65, moves: ['psychic', 'psychup', 'heartswap', 'powersplit'] }],
          script: [useMove('psychup'), useMove('heartswap'), useMove('powersplit')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], boosts: { def: 2 } }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.psychUp');
    expect(s.logKeys).toContain('battle.log.fx.heartSwap');
    expect(s.logKeys).toContain('battle.log.fx.powerSplit');
  });

  it('Topsy-Turvy fails on a target without stat changes', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('topsy')
        .player({ mons: [{ dexId: 65, moves: ['psychic', 'topsyturvy'] }], script: [useMove('topsyturvy')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(s.logKeys).not.toContain('battle.log.fx.topsyTurvy');
    expect(s.logKeys).toContain('battle.log.failed');
  });

  it('Minimize: Stomp never misses the minimized Pokémon', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('minimize')
        .player({ mons: [{ dexId: 113, moves: ['seismictoss', 'minimize'] }], script: [useMove('minimize'), useMove('minimize'), useMove('minimize')] })
        .opponent({ mons: [{ dexId: 143, moves: ['stomp'] }] }),
    );
    expect(s.logKeys).not.toContain('battle.log.missed');
  });
});

describe('S16 side and field timers', () => {
  it('Mist keeps a foe\'s stat drops off the side', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('mist')
        .player({ mons: [{ dexId: 143, moves: ['bodyslam', 'mist'] }], script: [useMove('mist')] })
        .opponent({ mons: [{ dexId: 113, moves: ['growl'], currentHp: 300 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.mist.start');
    expect(s.logKeys).toContain('battle.log.fx.mist.block');
    expect(between(s.logKeys, 'battle.log.fx.mist.start', 'battle.log.fx.mist.end')).not.toContain('battle.log.stat.down');
  });

  it('Safeguard keeps a foe\'s status off the side', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('safeguard')
        .player({ mons: [{ dexId: 143, moves: ['bodyslam', 'safeguard'] }], script: [useMove('safeguard')] })
        .opponent({ mons: [{ dexId: 113, moves: ['thunderwave'], currentHp: 300 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.safeguard.block');
    expect(between(s.logKeys, 'battle.log.fx.safeguard.start', 'battle.log.fx.safeguard.end')).not.toContain(
      'battle.log.status.inflict.par',
    );
  });

  it('Lucky Chant stops critical hits on the side', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('luckychant')
        .player({ mons: [{ dexId: 143, moves: ['bodyslam', 'luckychant'] }], script: [useMove('luckychant')] })
        .opponent({ mons: [{ dexId: 131, moves: ['frostbreath'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.luckychant.start');
    expect(between(s.logKeys, 'battle.log.fx.luckychant.start', 'battle.log.fx.luckychant.end')).not.toContain('battle.log.crit');
  });

  it('Gravity grounds Flying types and bans Fly', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('gravity')
        .player({ mons: [{ dexId: 76, moves: ['earthquake', 'gravity'] }], script: [useMove('gravity')] })
        .opponent({ mons: [{ dexId: 6, moves: ['flamethrower', 'fly'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.gravity.start');
    expect(s.state.outcome()).toBe('win');
    const second = s.sides.opponent.requests[1][0];
    expect(second.moves.find((o) => o.move.showdownId === 'fly')?.locked).toBe('battle.lock.gravity');
  });

  it('Magic Room silences Leftovers until it ends', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('magicroom')
        .player({ mons: [{ dexId: 113, moves: ['seismictoss', 'magicroom'] }], script: [useMove('magicroom')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], item: 'leftovers', currentHp: 450 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.magicRoom.start');
    expect(between(s.logKeys, 'battle.log.fx.magicRoom.start', 'battle.log.fx.magicRoom.end')).not.toContain('battle.log.item.leftovers');
  });

  it('Wonder Room is set up and ends after five turns', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('wonderroom')
        .player({ mons: [{ dexId: 113, moves: ['seismictoss', 'wonderroom'] }], script: [useMove('wonderroom')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(after(s.logKeys, 'battle.log.fx.wonderRoom.start', 'battle.log.fx.wonderRoom.end')).toBeTrue();
  });
});

describe('S16 per-Pokémon volatiles', () => {
  it('Aqua Ring heals at the end of each turn', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('aquaring')
        .player({ mons: [{ dexId: 131, moves: ['surf', 'aquaring'], currentHp: 200 }], script: [useMove('aquaring')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(after(s.logKeys, 'battle.log.fx.aquaRing.start', 'battle.log.fx.aquaRing.heal')).toBeTrue();
  });

  it('Ingrain heals and keeps the Pokémon from switching out', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('ingrain')
        .player({
          mons: [{ dexId: 3, moves: ['gigadrain', 'ingrain'], currentHp: 200 }, { dexId: 143, moves: ['bodyslam'] }],
          script: [useMove('ingrain')],
        })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.ingrain.heal');
    expect(s.sides.player.requests[0][0].switches.length).toBe(1);
    expect(s.sides.player.requests[1][0].switches).toEqual([]);
  });

  it('Magnet Rise lets Ground attacks miss', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('magnetrise')
        .player({ mons: [{ dexId: 462, moves: ['thunderbolt', 'magnetrise'] }], script: [useMove('magnetrise')] })
        .opponent({ mons: [{ dexId: 76, moves: ['earthquake'], currentHp: 100 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.magnetRise.start');
    expect(s.logKeys).toContain('battle.log.fx.levitating');
  });

  it('Telekinesis lifts the target for three turns', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('telekinesis')
        .player({ mons: [{ dexId: 113, moves: ['seismictoss', 'telekinesis'] }], script: [useMove('telekinesis')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] }),
    );
    expect(after(s.logKeys, 'battle.log.fx.telekinesis.start', 'battle.log.fx.telekinesis.end')).toBeTrue();
  });

  it('Heal Block locks the target\'s healing moves', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('healblock')
        .player({ mons: [{ dexId: 65, moves: ['psychic', 'healblock'] }], script: [useMove('healblock')] })
        .opponent({ mons: [{ dexId: 143, moves: ['bodyslam', 'recover'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.healBlock.start');
    const second = s.sides.opponent.requests[1][0];
    expect(second.moves.find((o) => o.move.showdownId === 'recover')?.locked).toBe('battle.lock.healBlock');
  });

  it('Embargo is put on the target', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('embargo')
        .player({ mons: [{ dexId: 197, moves: ['foulplay', 'embargo'] }], script: [useMove('embargo')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], item: 'leftovers', currentHp: 450 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.embargo.start');
    expect(between(s.logKeys, 'battle.log.fx.embargo.start', 'battle.log.fx.embargo.end')).not.toContain('battle.log.item.leftovers');
  });

  it('Magic Coat bounces Thunder Wave back to its user', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('magiccoat')
        .player({ mons: [{ dexId: 143, moves: ['bodyslam', 'magiccoat'] }], script: [useMove('magiccoat')] })
        .opponent({ mons: [{ dexId: 143, moves: ['thunderwave', 'bodyslam'] }], script: [useMove('thunderwave')] }),
    );
    expect(after(s.logKeys, 'battle.log.fx.magicCoat.bounce', 'battle.log.status.inflict.par')).toBeTrue();
  });

  it('Rage raises the user\'s Attack when it is hit', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('rage')
        .player({ mons: [{ dexId: 143, moves: ['rage'] }] })
        .opponent({ mons: [{ dexId: 143, moves: ['bodyslam'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.rage');
  });
});

describe('S16 type and item moves', () => {
  it('Soak, Trick-or-Treat and Reflect Type change types', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('types')
        .player({
          mons: [{ dexId: 143, moves: ['bodyslam', 'soak', 'trickortreat', 'reflecttype'] }],
          script: [useMove('soak'), useMove('trickortreat'), useMove('reflecttype')],
        })
        .opponent({ mons: [{ dexId: 68, moves: ['tackle'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.soak');
    expect(s.logKeys).toContain('battle.log.fx.addType');
    expect(s.logKeys).toContain('battle.log.fx.reflectType');
    // Types are back to the species' own after the battle.
    expect(s.state.opponentTeam()[0].types).toEqual(['fighting']);
  });

  it('Bestow hands the user\'s item to the target', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('bestow')
        .player({ mons: [{ dexId: 143, moves: ['bodyslam', 'bestow'], item: 'leftovers' }], script: [useMove('bestow')] })
        .opponent({ mons: [{ dexId: 113, moves: ['splash'], currentHp: 300 }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.bestow');
    expect(s.state.opponentTeam()[0].item).toBe('leftovers');
  });

  it('Spite takes 4 PP from the target\'s last move', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('spite')
        .player({ mons: [{ dexId: 113, moves: ['seismictoss'] }] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash', 'spite'], currentHp: 700 }], script: [useMove('splash'), useMove('spite')] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.spite');
    const pp = (turn: number) => s.sides.player.requests[turn][0].moves[0].pp!;
    expect(pp(1) - pp(2)).toBe(5); // one use + Spite's 4
  });

  it('Recycle brings back the berry the user ate', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('recycle')
        .player({
          mons: [{ dexId: 143, moves: ['bodyslam', 'recycle'], item: 'sitrusberry', currentHp: 280 }],
          script: [useMove('bodyslam'), useMove('recycle')],
        })
        .opponent({ mons: [{ dexId: 113, moves: ['seismictoss'] }] }),
    );
    expect(after(s.logKeys, 'battle.log.item.berryHeal', 'battle.log.fx.recycle')).toBeTrue();
  });

  it('Belch fails until the user ate a berry - Pluck eats the target\'s', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('belch')
        .player({ mons: [{ dexId: 143, moves: ['belch', 'pluck'] }], script: [useMove('belch'), useMove('pluck')] })
        .opponent({ mons: [{ dexId: 113, moves: ['splash'], item: 'sitrusberry' }] }),
    );
    expect(s.logKeys.indexOf('battle.log.failed')).toBeLessThan(s.logKeys.indexOf('battle.log.fx.pluck'));
    expect(after(s.logKeys, 'battle.log.fx.pluck', 'battle.log.hit')).toBeTrue();
    expect(s.state.outcome()).toBe('win');
  });

  it('Incinerate burns the target\'s berry', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('incinerate')
        .player({ mons: [{ dexId: 6, moves: ['incinerate'] }] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], item: 'sitrusberry' }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.incinerate');
  });
});

describe('S16 attacks with their own rules', () => {
  it('Feint lifts the target\'s Protect', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('feint')
        .player({ mons: [{ dexId: 143, moves: ['bodyslam', 'protect'] }], script: [useMove('protect')] })
        .opponent({ mons: [{ dexId: 68, moves: ['feint', 'closecombat'] }], script: [useMove('feint')] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.feint');
  });

  it('False Swipe leaves the target at 1 HP', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('falseswipe')
        .player({ mons: [{ dexId: 123, moves: ['falseswipe'] }] })
        .opponent({ mons: [{ dexId: 68, moves: ['closecombat'], currentHp: 20 }] }),
    );
    expect(s.state.outcome()).toBe('loss');
    expect(s.state.opponentTeam()[0].currentHp).toBe(1);
  });

  it('Fell Stinger raises Attack by three when it knocks out', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('fellstinger')
        .player({ mons: [{ dexId: 123, moves: ['fellstinger'] }] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 1 }] }),
    );
    expect(s.logKeys).toContain('battle.log.stat.upExtreme');
  });

  it('Smack Down grounds a Flying type, Thousand Arrows hits one', async () => {
    const smack = await play(
      new ScenarioBuilder()
        .seed('smackdown')
        .player({ mons: [{ dexId: 76, moves: ['smackdown', 'earthquake'] }], script: [useMove('smackdown'), useMove('earthquake')] })
        .opponent({ mons: [{ dexId: 6, moves: ['flamethrower'], maxHp: 2000, currentHp: 2000 }] }),
    );
    expect(smack.logKeys).toContain('battle.log.fx.smackDown');
    const arrows = await play(
      new ScenarioBuilder()
        .seed('thousandarrows')
        .player({ mons: [{ dexId: 718, moves: ['thousandarrows'] }] })
        .opponent({ mons: [{ dexId: 6, moves: ['flamethrower'] }] }),
    );
    expect(arrows.state.outcome()).toBe('win');
  });

  it('Sky Drop holds its target for a turn and fails on a heavy one', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('skydrop')
        .player({ mons: [{ dexId: 6, moves: ['skydrop', 'flamethrower'] }], script: [useMove('skydrop')] })
        .opponent({ mons: [{ dexId: 68, moves: ['closecombat'] }] }),
    );
    expect(s.logKeys).toContain('battle.log.fx.skyDrop.held');
    const heavy = await play(
      new ScenarioBuilder()
        .seed('skydrop-heavy')
        .player({ mons: [{ dexId: 6, moves: ['flamethrower', 'skydrop'] }], script: [useMove('skydrop')] })
        .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 100 }] }),
    );
    expect(heavy.logKeys).toContain('battle.log.failed');
    expect(heavy.logKeys).not.toContain('battle.log.fx.skyDrop.held');
  });

  it('Last Resort fails until every other move was used', async () => {
    const s = await play(
      new ScenarioBuilder()
        .seed('lastresort')
        .player({
          mons: [{ dexId: 133, moves: ['tackle', 'lastresort'] }],
          script: [useMove('lastresort'), useMove('tackle'), useMove('lastresort')],
        })
        .opponent({ mons: [{ dexId: 113, moves: ['splash'], currentHp: 400 }] }),
    );
    const keys = s.logKeys;
    expect(keys.indexOf('battle.log.failed')).toBeGreaterThanOrEqual(0);
    expect(keys.filter((k) => k === 'battle.log.failed').length).toBe(1);
  });

  it('Brine doubles against a target at half HP or less, Rollout after Defense Curl', async () => {
    const s = new ScenarioBuilder()
      .player({ mons: [{ dexId: 131, moves: ['brine'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const r = hooks(s);
    expect(r.targetPowerMult(move('brine'), P0, O0)).toBe(1);
    s.state.patchSlot(O0, { currentHp: Math.floor(s.state.monAt(O0)!.maxHp / 2) });
    expect(r.targetPowerMult(move('brine'), P0, O0)).toBe(2);
    expect(r.targetPowerMult(move('rollout'), P0, O0)).toBe(1);
    s.state.fx.curled.add('p0');
    expect(r.targetPowerMult(move('rollout'), P0, O0)).toBe(2);
  });

  it('Triple Kick, Echoed Voice and Fusion Bolt decide their power at use time', async () => {
    const s = new ScenarioBuilder()
      .player({ mons: [{ dexId: 237, moves: ['triplekick', 'echoedvoice', 'fusionbolt'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['fusionflare'] }] })
      .calc(calc)
      .build();
    const r = hooks(s);
    expect((await r.planPower(move('triplekick'), P0))!.hitPowers).toEqual([10, 20, 30]);
    s.state.turnCount = 1;
    expect((await r.planPower(move('echoedvoice'), P0))!.basePower).toBe(40);
    s.state.turnCount = 2;
    expect((await r.planPower(move('echoedvoice'), P0))!.basePower).toBe(80);
    s.state.turnCount = 4;
    expect((await r.planPower(move('echoedvoice'), P0))!.basePower).toBe(40);
    await r.performExoticMove(move('fusionflare'), O0);
    await r.performExoticMove(move('fusionbolt'), P0);
    expect((await r.planPower(move('fusionbolt'), P0))!.basePower).toBe(200);
  });

  it('Tri Attack\'s 20 % roll paralyses, burns or freezes', () => {
    const s = new ScenarioBuilder()
      .player({ mons: [{ dexId: 137, moves: ['triattack'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const r = s.engine.resolver as unknown as {
      afterHitEffects(move: Move, user: Slot, t: Slot, dealt: number, ctx: HitContext): void;
    };
    const ctx: HitContext = { spread: false, helped: false, powerMult: 1, statLogs: [], itemLogs: [], userChangesDone: false };
    s.state.rng = () => 0.1; // the 20 % roll lands, the pick is the first of the three: paralysis
    r.afterHitEffects(move('triattack'), P0, O0, 10, ctx);
    expect(s.state.monAt(O0)!.status.major).toBe('par');
    expect(ctx.itemLogs.length).toBe(1);
  });

  it('Charge doubles the next Electric move', async () => {
    const s = new ScenarioBuilder()
      .player({ mons: [{ dexId: 135, moves: ['thunderbolt', 'charge'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const r = hooks(s);
    s.state.fx.charged['p0'] = s.state.turnCount + 1;
    expect((await r.planPower(move('thunderbolt'), P0))!.basePower).toBe(180);
    expect((await r.planPower(move('thunderbolt'), P0))!.basePower).toBeUndefined();
  });
});
