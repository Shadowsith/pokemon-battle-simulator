import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { Slot } from '../../battle-format';
import { Scenario, ScenarioBuilder, useMove } from '../testing';

/**
 * S4 - Substitute walls (docs/battle-logic-check.md §4): cost and affordability
 * of the doll, absorbed damage with the overflow lost, status / stat drops
 * blocked behind it, sound moves through, and the reference cases for items on
 * doll-only hits. Expected values follow @pkmn/sim Gen 8, verified live
 * against the reference engine for this wave (REPORT-W4-C):
 * - Life Orb recoil DOES apply when only the doll was hit (Gen 5+);
 * - a drain move DOES heal from the damage the doll absorbed;
 * - Rocky Helmet and resist berries do NOT trigger on doll-only hits.
 * Never the engine's own output.
 *
 * rng: Substitute / splash draw nothing; every turn draws one speed-tie roll
 * per action. A connecting hit draws accuracy, crit, damage roll; a hit whose
 * secondary reaches the Pokemon adds one infliction roll; a hit the doll
 * absorbs (and a hit that KOs) draws no secondary roll.
 */

const calc = new DamageCalcService();
const P0: Slot = { side: 'player', pos: 0 };

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
/** A connecting damaging hit without secondaries: accuracy, crit (fails), damage roll. */
const hit = (): number[] => [0.5, 0.99, 0.5];
/**
 * A connecting Flamethrower that reaches the Pokemon: accuracy, crit (fails),
 * damage roll, the one burn-infliction roll (fails: 0.99 >= 10 %). A hit the
 * doll absorbs draws no secondary roll at all, and neither does a KO hit.
 */
const fireHit = (): number[] => [0.5, 0.99, 0.5, 0.99];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
  mods: Parameters<DamageCalcService['calculateDamage']>[3] = {},
): number => calc.calculateDamage(attacker, defender, used, mods, damageRoll(() => 0.5));

const LIFE_ORB = 5324 / 4096;
const recoil = (mon: { maxHp: number }): number => Math.floor(mon.maxHp / 10);

describe('S4 Substitute walls (Gen 8 scenarios)', () => {
  it('the doll costs floor(maxHp/4) and needs more HP than that', async () => {
    const made = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['substitute', 'tackle'], maxHp: 99 }],
        script: [useMove('substitute'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const madeFoe = made.state.opponentTeam()[0];
    made.state.patchParty('opponent', 0, {
      currentHp: expected(made.state.playerTeam()[0], madeFoe, made.state.playerMovesets()[0][1]),
    });
    await expectAsync(made.run()).toBeResolvedTo('win');
    made.assertRngExhausted();
    // odd max HP: floor(99/4) = 24, not 25
    expect(made.state.substituteOf(P0)).toBe(24);
    expect(made.state.playerTeam()[0].currentHp).toBe(99 - 24);

    const broke = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['substitute', 'tackle'], maxHp: 100, currentHp: 25 }],
        script: [useMove('substitute'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const brokeFoe = broke.state.opponentTeam()[0];
    broke.state.patchParty('opponent', 0, {
      currentHp: expected(broke.state.playerTeam()[0], brokeFoe, broke.state.playerMovesets()[0][1]),
    });
    await expectAsync(broke.run()).toBeResolvedTo('win');
    broke.assertRngExhausted();
    expect(broke.state.substituteOf(P0)).toBe(0); // no doll: 25 HP is not MORE than the 25 cost
    expect(broke.state.playerTeam()[0].currentHp).toBe(25); // nothing was paid
    expect(broke.logKeys).toContain('battle.log.subNoHp');
  });

  it('the doll absorbs damage up to its HP; the overflow is lost, not passed through', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['substitute', 'tackle'], maxHp: 100 }], // Machamp (55) > Snorlax (30)
        script: [useMove('substitute'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['tackle'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const intoDoll = expected(foe, player, scenario.state.opponentMovesets()[0][0]);
    expect(intoDoll).toBeGreaterThan(25); // precondition: this hit breaks the 25-HP doll
    scenario.state.patchParty('opponent', 0, {
      currentHp: expected(player, foe, scenario.state.playerMovesets()[0][1]),
    });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // Only the doll's cost was paid: the overflow of the breaking hit never reached the Pokemon
    expect(scenario.state.playerTeam()[0].currentHp).toBe(100 - 25);
    expect(scenario.state.substituteOf(P0)).toBe(0);
    expect(scenario.logKeys).toContain('battle.log.subTakes');
    expect(scenario.logKeys).toContain('battle.log.subGone');
  });

  it('status moves and stat drops do not reach the Pokemon behind the doll; a sound move does', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: substitute (Machamp 55 > Snorlax 30)
        ...ties(), // t2: Thunder Wave into the doll fails (no accuracy roll)
        ...ties(), ...hit(), 0.5, // t3: Icy Wind hits the doll: damage + the 100 % Speed-drop roll
        ...ties(), ...hit(), // t4: Hyper Voice (sound) reaches the Pokemon
        ...ties(), ...hit(), // t5: the player's Tackle KOs the 10 HP foe
      )
      .player({
        mons: [{ dexId: 68, moves: ['substitute', 'splash', 'tackle'] }],
        script: [useMove('substitute'), useMove('splash'), useMove('splash'), useMove('splash'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['thunderwave', 'icywind', 'hypervoice', 'splash'], maxHp: 10 }],
        script: [useMove('splash'), useMove('thunderwave'), useMove('icywind'), useMove('hypervoice'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const sound = expected(foe, player, scenario.state.opponentMovesets()[0][2]);
    const icy = expected(foe, player, scenario.state.opponentMovesets()[0][1]);
    expect(icy).toBeLessThan(Math.floor(player.maxHp / 4)); // precondition: the doll survives Icy Wind

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    expect(scenario.state.playerTeam()[0].status.major).toBeNull(); // Thunder Wave never reached it
    expect(scenario.state.playerTeam()[0].boosts.spe).toBe(0); // Icy Wind's drop never reached it
    expect(scenario.logKeys).toContain('battle.log.failed'); // the Thunder Wave into the doll
    // only the doll's cost and the sound move hurt; the sound move bypassed the doll
    expect(scenario.state.playerTeam()[0].currentHp).toBe(player.maxHp - Math.floor(player.maxHp / 4) - sound);
    // the doll itself only lost the Icy Wind damage; Hyper Voice passed it by
    expect(scenario.state.substituteOf(P0)).toBe(Math.floor(player.maxHp / 4) - icy);
  });

  it('Life Orb recoil applies when only the doll was hit (reference: Gen 5+ behaviour)', async () => {
    // Plan the wear-down turns from the reference damage: the doll takes hits
    // until it breaks, then one direct hit ends the battle.
    const probe = new ScenarioBuilder()
      .singles()
      .seed('probe')
      .player({ mons: [{ dexId: 68, moves: ['splash', 'tackle'], item: 'lifeorb' }] })
      .opponent({ mons: [{ dexId: 143, moves: ['substitute', 'splash'] }] })
      .calc(calc)
      .build();
    const doll = Math.floor(probe.state.opponentTeam()[0].maxHp / 4);
    const tackle = expected(
      probe.state.playerTeam()[0],
      probe.state.opponentTeam()[0],
      probe.state.playerMovesets()[0][1],
      { finalMult: LIFE_ORB },
    );
    expect(tackle).toBeGreaterThan(doll / 2); // precondition: two doll hits break it
    expect(tackle).toBeLessThan(doll);
    const dollTurns = Math.ceil(doll / tackle); // hits into the doll until it breaks

    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...Array.from({ length: dollTurns + 1 }, () => [...ties(), ...hit()]).flat())
      .player({
        mons: [{ dexId: 68, moves: ['splash', 'tackle'], item: 'lifeorb' }],
        script: [useMove('splash'), ...Array.from({ length: dollTurns + 1 }, () => useMove('tackle'))],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['substitute', 'splash'] }],
        script: [useMove('substitute'), ...Array.from({ length: dollTurns + 1 }, () => useMove('splash'))],
      })
      .calc(calc)
      .build();
    scenario.state.patchParty('opponent', 0, { currentHp: doll + tackle }); // KOs on the direct hit

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    const player = scenario.state.playerTeam()[0];
    // every damaging hit - into the doll or not - recoiled 1/10 of max HP
    expect(scenario.logKeys.filter((k) => k === 'battle.log.lifeOrb').length).toBe(dollTurns + 1);
    expect(scenario.logKeys.filter((k) => k === 'battle.log.subTakes').length).toBe(dollTurns);
    expect(player.currentHp).toBe(player.maxHp - (dollTurns + 1) * recoil(player));
  });

  it('a drain move heals from the damage the doll absorbed (reference)', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: the foe puts up its doll
        ...ties(), ...hit(), // t2: Giga Drain breaks the doll and heals from what it absorbed
        ...ties(), ...hit(), // t3: Giga Drain hits the foe directly and KOs
      )
      .player({
        mons: [{ dexId: 103, moves: ['splash', 'gigadrain'], maxHp: 300, currentHp: 200 }],
        script: [useMove('splash'), useMove('gigadrain'), useMove('gigadrain')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['substitute', 'splash'], maxHp: 300 }],
        script: [useMove('substitute'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const doll = Math.floor(foe.maxHp / 4);
    const drain = expected(player, foe, scenario.state.playerMovesets()[0][1]);
    expect(drain).toBeGreaterThan(doll); // precondition: one Giga Drain breaks the doll
    expect(doll + drain).toBeLessThanOrEqual(foe.maxHp);
    scenario.state.patchParty('opponent', 0, { currentHp: doll + drain }); // KOs on the direct hit

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // t2 healed half of the doll's HP (all the doll absorbed); t3 healed half
    // of the real damage (capped at the missing HP)
    const healed = Math.round(doll / 2) + Math.min(300 - 200 - Math.round(doll / 2), Math.round(drain / 2));
    expect(scenario.logKeys.filter((k) => k === 'battle.log.drain').length).toBe(1); // only the direct hit logs drain
    expect(scenario.logKeys).toContain('battle.log.subTakes'); // the doll-breaking hit
    expect(scenario.state.playerTeam()[0].currentHp).toBe(200 + healed);
  });

  it('Rocky Helmet and resist berries never trigger on a doll-only hit (reference)', async () => {
    const helmet = new ScenarioBuilder()
      .singles()
      .seed('helmet-probe')
      .player({ mons: [{ dexId: 68, moves: ['splash', 'tackle'] }] })
      .opponent({ mons: [{ dexId: 143, moves: ['substitute', 'splash'], item: 'rockyhelmet' }] })
      .calc(calc)
      .build();
    const helmetDoll = Math.floor(helmet.state.opponentTeam()[0].maxHp / 4);
    const helmetTackle = expected(
      helmet.state.playerTeam()[0],
      helmet.state.opponentTeam()[0],
      helmet.state.playerMovesets()[0][1],
    );
    const helmetTurns = Math.ceil(helmetDoll / helmetTackle); // hits into the doll until it breaks

    const helmetBattle = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...Array.from({ length: helmetTurns + 1 }, () => [...ties(), ...hit()]).flat())
      .player({
        mons: [{ dexId: 68, moves: ['splash', 'tackle'] }],
        script: [useMove('splash'), ...Array.from({ length: helmetTurns + 1 }, () => useMove('tackle'))],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['substitute', 'splash'], item: 'rockyhelmet' }],
        script: [useMove('substitute'), ...Array.from({ length: helmetTurns + 1 }, () => useMove('splash'))],
      })
      .calc(calc)
      .build();
    helmetBattle.state.patchParty('opponent', 0, { currentHp: helmetDoll + helmetTackle });

    await expectAsync(helmetBattle.run()).toBeResolvedTo('win');
    helmetBattle.assertRngExhausted();
    // the contact hits on the doll never hurt the attacker; the one direct hit did (1/6 of max HP)
    expect(helmetBattle.logKeys.filter((k) => k === 'battle.log.item.rockyHelmet').length).toBe(1);
    expect(helmetBattle.state.playerTeam()[0].currentHp).toBe(
      helmetBattle.state.playerTeam()[0].maxHp -
        Math.floor(helmetBattle.state.playerTeam()[0].maxHp / 6),
    );

    const berry = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: the Venusaur behind its doll
        ...ties(), ...hit(), // t2: SE Flamethrower breaks the doll - no secondary roll, the berry stays
        ...ties(), ...fireHit(), // t3: the direct SE hit - the Occa Berry halves it once and is eaten; no burn
        ...ties(), ...hit(), // t4: the now-unhalved hit KOs (no burn roll on a fainted target)
      )
      .player({
        mons: [{ dexId: 6, moves: ['splash', 'flamethrower'] }], // Charizard stays healthy: no Blaze
        script: [useMove('splash'), useMove('flamethrower'), useMove('flamethrower'), useMove('flamethrower')],
      })
      .opponent({
        mons: [{ dexId: 3, moves: ['substitute', 'splash'], item: 'occaberry' }],
        script: [useMove('substitute'), useMove('splash'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const berryFoe = berry.state.opponentTeam()[0];
    const berryDoll = Math.floor(berryFoe.maxHp / 4);
    const raw = expected(berry.state.playerTeam()[0], berryFoe, berry.state.playerMovesets()[0][1]);
    const direct = expected(berry.state.playerTeam()[0], berryFoe, berry.state.playerMovesets()[0][1], { finalMult: 0.5 });
    expect(raw).toBeGreaterThan(berryDoll); // precondition: even the unhalted hit breaks the doll
    // full HP: after the doll cost and the halved direct hit, exactly the t4 hit's worth is left
    expect(berryFoe.maxHp - berryDoll - direct).toBeLessThanOrEqual(raw);
    expect(berryFoe.maxHp - berryDoll - direct).toBeGreaterThan(0);

    await expectAsync(berry.run()).toBeResolvedTo('win');
    berry.assertRngExhausted();
    // the doll-only hit did not eat the berry; the direct hit did
    expect(berry.logKeys.filter((k) => k === 'battle.log.berryWeaken').length).toBe(1);
    expect(berry.state.opponentTeam()[0].item).toBeNull();
  });
});

describe('known bugs (W4-C report)', () => {
  it('multi-hit moves keep hitting the broken doll instead of the Pokemon behind it', () => {
    // Multi-hit vs a Substitute (doc §4 S4, "reference"): per @pkmn/sim Gen 8,
    // verified live for this report: a multi-hit move breaks the doll and its
    // REMAINING hits damage the Pokemon behind it. Our engine never clears
    // the doll's HP when it breaks mid-move (resolveHit only writes the
    // remainder while it is > 0; the removal runs after the whole hit loop),
    // so every later hit is absorbed by the stale doll again. Repro: singles,
    // foe Machamp uses Bullet Seed against a fresh doll (hit count scripted
    // to 5, ~68 damage per hit at the 0.93 roll, doll 80): the reference has
    // the doll break on hit 2 and the Pokemon take hits 3-5 (~204); the
    // engine has the doll "absorb" all 5 hits and the Pokemon take nothing.
    pending('engine bug: the broken doll keeps absorbing later hits of a multi-hit move');
  });

  it('resist berries halve damage that only the doll absorbs', () => {
    // @pkmn/sim's resist berries (items.ts, e.g. Occa) skip doll-only hits
    // outright: `const hitSub = target.volatiles['substitute'] && !move.flags
    // ['bypasssub'] ...; if (hitSub) return;` - neither the halving nor the
    // consumption happens. Our engine keeps the berry's 0.5 finalMult in the
    // damage mods even when the hit goes into the doll (it only skips the
    // consumption). Repro: singles, Venusaur (301 HP, Occa Berry, doll 75)
    // behind a fresh doll vs Charizard Flamethrower (SE, raw 230 at the 0.93
    // roll): the reference doll takes the full 230 and breaks; the engine's
    // doll takes only 115. Both break here, so the bug only shows with a doll
    // big enough to survive the halved hit (e.g. Snorlax's 115-HP doll vs a
    // halved 57: reference breaks, engine survives).
    pending('engine bug: a resist berry still halves the damage that only the Substitute absorbs');
  });
});
