import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { freshBoosts } from '../../../models/pokemon.model';
import { Slot } from '../../battle-format';
import { Scenario, ScenarioBuilder, useMove } from '../testing';

/**
 * S1 - Setup sweeper (docs/battle-logic-check.md §4): boost, then sweep.
 * Stage multipliers, the +6 cap, Life Orb's exact 5324/4096 multiplier and its
 * 1/10 recoil (only after a damaging hit), the defined result when a Life Orb
 * holder KOs the last foe and dies to its own recoil, and White Herb. Expected
 * values follow the reference (@pkmn/sim Gen 8, verified live in
 * damage-calc.reference.spec.ts) and the doc's fractions - never the engine's
 * own output.
 *
 * rng draw order: one tie roll per action at turn start, then per damaging
 * hit accuracy, crit, damage roll; a miss draws accuracy only; an immune hit
 * draws accuracy plus the damage-roll artifact (no crit roll).
 */

const calc = new DamageCalcService();
const P0: Slot = { side: 'player', pos: 0 };

/** Turn-order tie rolls, one per action (singles: 2, doubles: 4). */
const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
/** A connecting damaging hit: accuracy (any value hits a 100% move), no crit (0.99 x 24 >= 1), the 0.93 damage roll. */
const hit = (): number[] => [0.5, 0.99, 0.5];

/** The damage the engine must deal for one scripted hit (roll value 0.5 -> 0.93). */
const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
  mods: Parameters<DamageCalcService['calculateDamage']>[3] = {},
): number => calc.calculateDamage(attacker, defender, used, mods, damageRoll(() => 0.5));

const LIFE_ORB = 5324 / 4096; // @pkmn/sim's exact multiplier, not the rounded 1.3

describe('S1 setup sweeper (Gen 8 scenarios)', () => {
  it('Swords Dance +2 doubles Attack: the boosted Tackle KOs with the reference damage', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), ...hit()) // t1: ties + foe Tackle; t2: ties + player's KO
      .player({
        mons: [{ dexId: 68, moves: ['swordsdance', 'tackle'] }], // Machamp (55 Speed) > Snorlax (30)
        script: [useMove('swordsdance'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['tackle', 'splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const fromFoe = expected(foe, player, scenario.state.opponentMovesets()[0][0]);
    const boosted = { ...player, boosts: { ...freshBoosts(), atk: 2 } };
    const sweep = expected(boosted, foe, scenario.state.playerMovesets()[0][1]);
    scenario.state.patchParty('opponent', 0, { currentHp: sweep }); // turn 2's boosted Tackle KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    expect(scenario.state.turnCount).toBe(2);
    expect(scenario.state.playerTeam()[0].boosts.atk).toBe(2); // +2 from Swords Dance
    expect(scenario.state.playerTeam()[0].currentHp).toBe(player.maxHp - fromFoe); // hit once, unboosted
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('at +6 a further Swords Dance fails with the cap message; at +5 it raises only to +6', async () => {
    const capped = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['swordsdance', 'tackle'], boosts: { atk: 6 } }],
        script: [useMove('swordsdance'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const cappedFoe = capped.state.opponentTeam()[0];
    const cappedDmg = expected(
      { ...capped.state.playerTeam()[0], boosts: { ...freshBoosts(), atk: 6 } },
      cappedFoe,
      capped.state.playerMovesets()[0][1],
    );
    capped.state.patchParty('opponent', 0, { currentHp: cappedDmg });
    await expectAsync(capped.run()).toBeResolvedTo('win');
    capped.assertRngExhausted();
    expect(capped.state.playerTeam()[0].boosts.atk).toBe(6); // unchanged
    expect(capped.logKeys).toContain('battle.log.stat.cappedUp');

    const near = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['swordsdance', 'tackle'], boosts: { atk: 5 } }],
        script: [useMove('swordsdance'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const nearFoe = near.state.opponentTeam()[0];
    const nearDmg = expected(
      { ...near.state.playerTeam()[0], boosts: { ...freshBoosts(), atk: 6 } },
      nearFoe,
      near.state.playerMovesets()[0][1],
    );
    near.state.patchParty('opponent', 0, { currentHp: nearDmg });
    await expectAsync(near.run()).toBeResolvedTo('win');
    near.assertRngExhausted();
    // +5 +2 clamps to +6 (one effective stage gained, no cap message)
    expect(near.state.playerTeam()[0].boosts.atk).toBe(6);
    expect(near.logKeys).not.toContain('battle.log.stat.cappedUp');
  });

  it('Dragon Dance raises Attack and Speed by one stage each at once', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 149, moves: ['dragondance', 'tackle'] }],
        script: [useMove('dragondance'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const dd = expected(
      { ...player, boosts: { ...freshBoosts(), atk: 1 } },
      foe,
      scenario.state.playerMovesets()[0][1],
    );
    scenario.state.patchParty('opponent', 0, { currentHp: dd });
    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    const boosted = scenario.state.playerTeam()[0];
    expect(boosted.boosts.atk).toBe(1);
    expect(boosted.boosts.spe).toBe(1); // both stats rose in one turn
  });

  it('Life Orb boosts its holder by 5324/4096 and recoils 1/10 of max HP after a damaging hit', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['tackle'], item: 'lifeorb' }],
        script: [useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const withOrb = expected(player, foe, scenario.state.playerMovesets()[0][0], { finalMult: LIFE_ORB });
    scenario.state.patchParty('opponent', 0, { currentHp: withOrb });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    // recoil: floor(maxHp / 10), the reference value for Life Orb
    expect(scenario.state.playerTeam()[0].currentHp).toBe(player.maxHp - Math.floor(player.maxHp / 10));
    expect(scenario.logKeys).toContain('battle.log.lifeOrb');
  });

  it('a Life Orb holder that KOs the last foe and dies to its own recoil: the result is a win (reference)', async () => {
    // @pkmn/sim Gen 8: the recoil faints the attacker too, but the side whose
    // opponent fainted first wins (verified: `|win| P1` in the reference run).
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['tackle'], item: 'lifeorb' }],
        script: [useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const withOrb = expected(player, foe, scenario.state.playerMovesets()[0][0], { finalMult: LIFE_ORB });
    const recoil = Math.floor(player.maxHp / 10);
    scenario.state.patchParty('opponent', 0, { currentHp: withOrb });
    scenario.state.patchParty('player', 0, { currentHp: recoil }); // exactly the recoil: the KO kills it too

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(scenario.state.playerTeam()[0].currentHp).toBe(0); // fainted to its own recoil
    expect(scenario.state.outcome()).toBe('win'); // still defined: the sweeper's side won
  });

  it('Life Orb never recoils after a status move, a miss or an immune hit', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: splash / splash
        ...ties(), 0.95, // t2: Rock Slide (90 %) misses
        ...ties(), 0.5, 0.5, // t3: Tackle on the Ghost: immune (accuracy + damage-roll artifact, no crit)
        ...ties(), ...hit(), // t4: Rock Slide connects and KOs
      )
      .player({
        mons: [{ dexId: 68, moves: ['splash', 'rockslide', 'tackle'], item: 'lifeorb' }],
        script: [
          useMove('splash'),
          useMove('rockslide'),
          useMove('tackle'),
          useMove('rockslide'),
        ],
      })
      .opponent({ mons: [{ dexId: 94, moves: ['splash'] }] }) // Gengar: Normal is immune, Rock is neutral
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const rock = expected(player, foe, scenario.state.playerMovesets()[0][1], { finalMult: LIFE_ORB });
    scenario.state.patchParty('opponent', 0, { currentHp: rock });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.missed'); // t2's Rock Slide missed
    expect(scenario.logKeys).toContain('battle.log.noEffect'); // t3's Tackle hit the Ghost immunity
    // exactly one recoil, after the only damaging hit (t4); none after splash / miss / immunity
    expect(scenario.logKeys.filter((k) => k === 'battle.log.lifeOrb').length).toBe(1);
    expect(scenario.state.playerTeam()[0].currentHp).toBe(
      player.maxHp - Math.floor(player.maxHp / 10), // the single recoil of the KO hit
    );
  });

  it('White Herb resets the stages Shell Smash lowered and is consumed', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['shellsmash', 'tackle'], item: 'whiteherb' }],
        script: [useMove('shellsmash'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const smashed = expected(
      { ...player, boosts: { ...freshBoosts(), atk: 2, spa: 2 } },
      foe,
      scenario.state.playerMovesets()[0][1],
    );
    scenario.state.patchParty('opponent', 0, { currentHp: smashed });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    const mon = scenario.state.playerTeam()[0];
    // +2 Atk / +2 SpA / +2 Spe stay (Gen 8 values); the -1 Def / -1 SpD were reset by the herb
    expect(mon.boosts).toEqual({ ...freshBoosts(), atk: 2, spa: 2, spe: 2 });
    expect(mon.item).toBeNull(); // consumed
    expect(scenario.logKeys).toContain('battle.log.item.whiteHerb');
  });

  it('an opponent-side Life Orb final KO + recoil: the player faints first, so the player loses', async () => {
    // The opponent-side mirror of the Life Orb final KO above: an opponent
    // attacker left with just its recoil KOs the player's last Pokémon and
    // faints to its own Life Orb recoil. @pkmn/sim Gen 8 (verified live):
    // when both sides lose their last Pokémon in the same exchange, the
    // side of the Pokémon that fainted LAST wins - here the attacker - so
    // the engine must end 'loss', not 'win' (`checkWin` passes the last
    // faint's side to `win`; there is no tie in Gen 5+).
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit()) // t1: ties, then Machamp's Tackle connects
      .player({ mons: [{ dexId: 143, moves: ['splash'] }], script: [useMove('splash')] })
      .opponent({ mons: [{ dexId: 68, moves: ['tackle'], item: 'lifeorb' }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    scenario.state.patchParty('player', 0, { currentHp: 1 }); // any hit KOs
    scenario.state.patchParty('opponent', 0, { currentHp: Math.floor(foe.maxHp / 10) }); // exactly its recoil

    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();
    expect(scenario.state.playerTeam()[0].currentHp).toBe(0); // KO'd by the hit (fainted first)
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0); // then fainted to its own recoil
    expect(scenario.logKeys).toContain('battle.log.lifeOrb');
    expect(scenario.state.faintOrder).toEqual(['p0', 'o0']); // the knock-out order decides
  });
});
