import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { ScenarioBuilder, useMove } from '../testing';

/**
 * S7 - trading moves (docs/battle-logic-check.md §4): Destiny Bond only
 * takes down the attacker that fainted its user DIRECTLY (never a residual
 * death), Pain Split halves the sum (floored) capped at each side's own max
 * HP, and Curse trades: half of max HP for a 1/4-of-max-HP chip (Ghost) or
 * Attack and Defense up, Speed down (everyone else). Expected values follow
 * Bulbapedia / @pkmn/sim Gen 8, never the engine's own output:
 * - Destiny Bond (Gen 8): works for one turn; if the user faints indirectly
 *   (burn, weather, recoil), nothing happens (Bulbapedia, Destiny Bond);
 * - Pain Split: both keep floor(sum/2), capped at their own max HP
 *   (@pkmn/sim painsplit / Bulbapedia, Gen 6+ mechanics);
 * - Curse: Ghost pays floor(maxHp/2); the target loses floor(maxHp/4) per
 *   turn; non-Ghost users get +1 Attack, +1 Defense, -1 Speed.
 *
 * rng: one speed-tie draw per action and turn; a connecting Tackle draws
 * accuracy, crit, damage roll; Will-O-Wisp connects as a status move
 * (accuracy, one damage-roll artifact, one infliction roll); Pain Split
 * draws only accuracy (its effect replaces the damage pipeline); Destiny
 * Bond and Curse draw nothing.
 */

const calc = new DamageCalcService();

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const hit = (): number[] => [0.5, 0.99, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
  mods: Parameters<DamageCalcService['calculateDamage']>[3] = {},
): number => calc.calculateDamage(attacker, defender, used, mods, damageRoll(() => 0.5));

describe('S7 trading moves (Gen 8 scenarios)', () => {
  it('Destiny Bond takes down the attacker of a direct KO', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit())
      .player({ mons: [{ dexId: 68, moves: ['tackle', 'splash'] }], script: [useMove('tackle')] })
      .opponent({
        // Whimsicott (268 Speed) bonds BEFORE the slower Machamp strikes
        mons: [{ dexId: 547, moves: ['destinybond', 'splash'] }],
        script: [useMove('destinybond')],
      })
      .calc(calc)
      .build();
    scenario.state.patchParty('opponent', 0, { currentHp: 1 }); // the Tackle KOs outright

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.takesWith'); // the bond fired
    expect(scenario.state.playerTeam()[0].currentHp).toBe(0); // and took the attacker down
  });

  it('Destiny Bond does not trigger when its user dies to a residual burn', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), 0.5, 0.5, 0.5) // Will-O-Wisp: accuracy, artifact, the 100 % burn roll
      .player({ mons: [{ dexId: 68, moves: ['willowisp', 'tackle'] }], script: [useMove('willowisp')] })
      .opponent({
        // 1 HP: the end-of-turn burn chip (1/16 of 16 HP = 1) is lethal
        mons: [{ dexId: 143, moves: ['destinybond', 'splash'], maxHp: 16, currentHp: 1 }],
        script: [useMove('destinybond')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.status.inflict.brn');
    expect(scenario.logKeys).not.toContain('battle.log.takesWith'); // the residual death fired nothing
    expect(scenario.state.playerTeam()[0].currentHp).toBeGreaterThan(0); // the attacker is untouched
  });

  it('Pain Split gives both floor(sum/2), capped at each one\'s own max HP', async () => {
    // the cap: sum 60 -> 30 for everyone, but the 20-HP Machamp keeps only 20
    const cap = new ScenarioBuilder()
      .singles()
      .rng(...ties(), 0.5, ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['painsplit', 'tackle'], maxHp: 20, currentHp: 10 }],
        script: [useMove('painsplit'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], maxHp: 60, currentHp: 50 }] })
      .calc(calc)
      .build();
    const capFoe = cap.state.opponentTeam()[0];
    const capTackle = expected(cap.state.playerTeam()[0], capFoe, cap.state.playerMovesets()[0][1]);
    expect(capTackle).toBeGreaterThanOrEqual(30); // precondition: the t2 Tackle finishes the split-off 30 HP

    await expectAsync(cap.run()).toBeResolvedTo('win');
    cap.assertRngExhausted();
    expect(cap.logKeys).toContain('battle.log.painSplit');
    expect(cap.state.playerTeam()[0].currentHp).toBe(20); // floored 30, capped at its own 20

    // the floor: sum 61 -> 30 for both, read directly off the surviving winner
    const floor = new ScenarioBuilder()
      .singles()
      .rng(...ties(), 0.5, ...hit())
      .player({ mons: [{ dexId: 68, moves: ['painsplit'], maxHp: 100, currentHp: 10 }] })
      .opponent({ mons: [{ dexId: 143, moves: ['tackle'], maxHp: 100, currentHp: 51 }] })
      .calc(calc)
      .build();
    const floorFoe = floor.state.opponentTeam()[0];
    const floorTackle = expected(floorFoe, floor.state.playerTeam()[0], floor.state.opponentMovesets()[0][0]);
    expect(floorTackle).toBeGreaterThanOrEqual(30); // precondition: the foe's Tackle finishes the split-off 30 HP

    await expectAsync(floor.run()).toBeResolvedTo('loss');
    floor.assertRngExhausted();
    expect(floor.state.opponentTeam()[0].currentHp).toBe(30); // floor(61 / 2), not 30.5
  });

  it('a Ghost Curse costs half of max HP and chips a quarter of the target\'s', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...ties())
      .player({
        mons: [{ dexId: 94, moves: ['curse', 'splash'], maxHp: 100 }],
        script: [useMove('curse'), useMove('splash'), useMove('splash'), useMove('splash')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], maxHp: 60 }] })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.state.playerTeam()[0].currentHp).toBe(50); // floor(100 / 2) paid
    expect(scenario.logKeys.filter((k) => k === 'battle.log.cursed').length).toBe(4); // 15 chip, four times
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(scenario.logKeys).toContain('battle.log.curse');
  });

  it('a non-Ghost Curse raises Attack and Defense and lowers Speed', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['curse', 'tackle'] }],
        script: [useMove('curse'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const boosted = expected(
      scenario.state.playerTeam()[0],
      foe,
      scenario.state.playerMovesets()[0][1],
      { atkStatMult: 1.5 }, // Curse's +1 Attack stage
    );
    scenario.state.patchParty('opponent', 0, { currentHp: boosted });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    const boosts = scenario.state.playerTeam()[0].boosts;
    expect(boosts.atk).toBe(1);
    expect(boosts.def).toBe(1);
    expect(boosts.spe).toBe(-1);
  });
  it('a double KO from the player\'s Destiny Bond is a loss: the player\'s Pokémon faints first', async () => {
    // @pkmn/sim Gen 8 (verified live): when both sides lose their last
    // Pokémon in the same exchange, the side of the Pokémon that fainted
    // LAST wins. The Destiny Bond user faints to the attack first and drags
    // the attacker down after it, so the ATTACKER wins - the player loses
    // (the reference run ends `|win| p2` for the attacker's side). The
    // mirror case (the FOE's Destiny Bond, the player attacking) also ends
    // in the attacker's - the player's - favour and is asserted above.
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit()) // t1: ties, then the foe's Tackle connects
      .player({
        mons: [{ dexId: 101, moves: ['destinybond', 'splash'] }], // Electrode (140 Speed) > Machamp (55)
        script: [useMove('destinybond')], // the bond only holds until its user's next move
      })
      .opponent({ mons: [{ dexId: 68, moves: ['tackle', 'splash'] }] })
      .calc(calc)
      .build();
    scenario.state.patchParty('player', 0, { currentHp: 1 }); // the Tackle KOs outright

    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.takesWith'); // the bond fired
    expect(scenario.state.playerTeam()[0].currentHp).toBe(0); // fainted first...
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0); // ...and took the attacker down after
    expect(scenario.state.faintOrder).toEqual(['p0', 'o0']); // the knock-out order decides
  });
});
