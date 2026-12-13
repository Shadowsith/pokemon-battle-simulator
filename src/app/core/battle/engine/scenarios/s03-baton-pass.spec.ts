import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { freshBoosts } from '../../../models/pokemon.model';
import { Slot } from '../../battle-format';
import { Scenario, ScenarioBuilder, useMove } from '../testing';

/**
 * S3 - Baton Pass chain (docs/battle-logic-check.md §4): Substitute -> boost
 * -> Baton Pass, what travels and what stays, the receiver behind the doll,
 * Whirlwind / Dragon Tail against the receiver and a three-Pokemon chain.
 * Expected values follow @pkmn/sim Gen 8 (Baton Pass passes boosts, the
 * doll's remaining HP, confusion, Focus Energy and the Ghost-curse volatile;
 * never major status, Choice lock or Encore; Whirlwind drags through a
 * Substitute - `bypasssub` in the reference data) - never the engine's output.
 *
 * rng: Substitute / Swords Dance / Baton Pass / splash draw nothing; a
 * connecting damaging hit draws accuracy, crit, damage roll; a connecting
 * status move draws accuracy plus the damage-roll artifact; Whirlwind's
 * random reserve draws one roll.
 */

const calc = new DamageCalcService();
const P0: Slot = { side: 'player', pos: 0 };

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const hit = (): number[] => [0.5, 0.99, 0.5];
/** A status move that connects: accuracy + the damage-roll artifact. */
const statusHit = (): number[] => [0.5, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
): number => calc.calculateDamage(attacker, defender, used, {}, damageRoll(() => 0.5));

const machamp = (moves: string[], item?: string | null) => ({ dexId: 68, moves, item: item ?? null });

describe('S3 Baton Pass chain (Gen 8 scenarios)', () => {
  it('passes stat stages, the doll with its remaining HP, confusion, Focus Energy and the curse', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        0.5, 0.5, 0.99, // t1: ties + the confused passer's self-hit roll (fails)
        0.5, 0.5, 0.99, // t2: same
        0.5, 0.5, 0.99, // t3: same, then the pass
        0.5, 0.5, 0.99, 0.5, 0.99, 0.5, // t4: ties + the confused taker's roll + the KO Tackle
      )
      .player({
        mons: [
          machamp(['substitute', 'swordsdance', 'batonpass', 'tackle']),
          machamp(['swordsdance', 'batonpass', 'tackle']),
          machamp(['tackle']),
        ],
        script: [useMove('substitute'), useMove('swordsdance'), useMove('batonpass'), useMove('tackle')],
        pick: (options) => options[0],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const receiver = scenario.state.playerTeam()[1];
    const passed = expected(
      { ...receiver, boosts: { ...freshBoosts(), atk: 2 } },
      foe,
      scenario.state.playerMovesets()[1][2],
    );
    scenario.state.patchParty('opponent', 0, { currentHp: passed }); // turn 4's boosted Tackle KOs
    // volatiles the passer carries into the pass: a burn that must NOT travel
    // (with 5 confusion turns left, so some confusion survives the two setup
    // turns and travels), Focus Energy and a received Ghost curse.
    scenario.state.patchParty('player', 0, {
      status: { major: 'brn', toxicTurns: 0, sleepTurns: 0, confusionTurns: 5 },
    });
    scenario.state.focusEnergy.add('p0');
    scenario.state.cursed.add('p0');

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    expect(scenario.state.activePlayer()[0]).toBe(1); // the receiver took the passer's position
    const taker = scenario.state.playerTeam()[1];
    expect(taker.boosts.atk).toBe(2); // Swords Dance's stages travelled
    expect(taker.status.confusionTurns).toBe(1); // 2 turns travelled, one ticked in turn 4
    expect(taker.status.major).toBeNull(); // the passer's burn did not travel
    expect(scenario.state.playerTeam()[0].status.major).toBe('brn'); // it stayed with the passer
    expect(scenario.state.focusEnergy.has('p0')).toBeTrue(); // Focus Energy travelled
    expect(scenario.state.cursed.has('p0')).toBeTrue(); // the Ghost curse travelled
    // the doll with its remaining HP (the foe never attacked it): floor(maxHp/4)
    expect(scenario.state.substituteOf(P0)).toBe(Math.floor(taker.maxHp / 4));
    expect(scenario.logKeys).toContain('battle.log.batonPass');
  });

  it('never locks the receiver: the pass leaves every move of the taker selectable', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [
          machamp(['batonpass', 'tackle'], 'choiceband'), // the Choice item locks the passer only
          machamp(['tackle', 'splash']),
          machamp(['tackle']),
        ],
        script: [useMove('batonpass'), useMove('tackle')],
        pick: (options) => options[0],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    scenario.state.patchParty('opponent', 0, {
      currentHp: expected(scenario.state.playerTeam()[1], foe, scenario.state.playerMovesets()[1][0]),
    });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    // the passer locked itself into Baton Pass, but leaving the field ended
    // the lock; the turn-2 request belongs to the receiver and offers
    // everything unlocked.
    expect(scenario.sides.player.requests[1][0].moves.map((o) => o.locked)).toEqual([null, null]);
    expect(scenario.state.choiceLocks()).toEqual({}); // neither the passer nor the receiver is locked
  });

  it('the receiver behind the doll: status moves fail, sound moves go through', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: substitute
        ...ties(), // t2: Baton Pass -> the receiver enters with the doll
        ...ties(), // t3: Thunder Wave hits the doll: fails (no accuracy roll)
        ...ties(), ...hit(), // t4: Hyper Voice (sound) goes through the doll
        ...ties(), ...hit(), // t5: the receiver's Tackle KOs the 10 HP foe
      )
      .player({
        mons: [
          machamp(['substitute', 'batonpass', 'tackle']),
          machamp(['substitute', 'batonpass', 'tackle']),
          machamp(['tackle']),
        ],
        script: [
          useMove('substitute'),
          useMove('batonpass'),
          useMove('substitute'), // a 0-draw filler while the foe tries status moves
          useMove('substitute'),
          useMove('tackle'),
        ],
        pick: (options) => options[0],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['thunderwave', 'hypervoice', 'splash'], maxHp: 10 }],
        script: [useMove('splash'), useMove('splash'), useMove('thunderwave'), useMove('hypervoice'), useMove('splash')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    const taker = scenario.state.playerTeam()[1];
    // t3: Thunder Wave never reached the receiver (status moves fail against the doll)
    expect(taker.status.major).toBeNull();
    expect(scenario.logKeys).toContain('battle.log.failed');
    // t4: Hyper Voice is a sound move (`bypasssub` in the reference data): it bypassed the doll
    const sound = scenario.state.opponentMovesets()[0][1];
    expect(taker.currentHp).toBe(taker.maxHp - expected(scenario.state.opponentTeam()[0], taker, sound));
    // the doll itself was untouched by the sound move and the status move
    expect(scenario.state.substituteOf(P0)).toBe(Math.floor(taker.maxHp / 4));
  });

  it('Whirlwind drags the receiver out and drops its stages; Dragon Tail cannot drag through the doll', async () => {
    const dragged = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: Swords Dance on the passer
        ...ties(), // t2: Baton Pass -> the receiver (+2 Atk, behind nothing)
        ...ties(), ...statusHit(), 0.5, // t3: Whirlwind connects (2 draws) + the random reserve pick
        ...ties(), ...hit(), // t4: the dragged-in reserve's Tackle KOs
      )
      .player({
        mons: [machamp(['swordsdance', 'batonpass', 'tackle']), machamp(['swordsdance', 'batonpass', 'tackle']), machamp(['tackle'])],
        script: [
          useMove('swordsdance'),
          useMove('batonpass'),
          useMove('swordsdance'), // the receiver boosts while the foe winds up Whirlwind
          useMove('tackle'),
        ],
        pick: (options) => options[0],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['whirlwind', 'roar', 'splash'] }],
        script: [useMove('splash'), useMove('splash'), useMove('whirlwind'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const dragFoe = dragged.state.opponentTeam()[0];
    dragged.state.patchParty('opponent', 0, {
      currentHp: expected(dragged.state.playerTeam()[2], dragFoe, dragged.state.playerMovesets()[2][0]),
    });

    await expectAsync(dragged.run()).toBeResolvedTo('win');
    dragged.assertRngExhausted();
    // the receiver was dragged out for a random reserve: bench [0, 2], roll 0.5 -> party 2
    expect(dragged.state.activePlayer()[0]).toBe(2);
    // Whirlwind threw the boosted receiver off the field: its +4 stages are gone,
    // and the dragged-in reserve enters unboosted.
    expect(dragged.state.playerTeam()[1].boosts).toEqual(freshBoosts());
    expect(dragged.state.playerTeam()[2].boosts).toEqual(freshBoosts());
    expect(dragged.logKeys).toContain('battle.log.whirlwind');
    expect(dragged.logKeys).toContain('battle.log.draggedIn');

    const tailed = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: substitute
        ...ties(), // t2: Baton Pass -> the receiver behind the doll
        ...ties(), ...hit(), // t3: Dragon Tail into the doll (no drag, reference Gen 8)
        ...ties(), ...hit(), // t4: the receiver's Tackle KOs the 10 HP foe
      )
      .player({
        mons: [
          machamp(['substitute', 'batonpass', 'tackle']),
          machamp(['substitute', 'batonpass', 'tackle']),
          machamp(['tackle']),
        ],
        script: [useMove('substitute'), useMove('batonpass'), useMove('substitute'), useMove('tackle')],
        pick: (options) => options[0],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['dragontail', 'splash'], maxHp: 10 }],
        script: [useMove('splash'), useMove('splash'), useMove('dragontail'), useMove('splash')],
      })
      .calc(calc)
      .build();

    await expectAsync(tailed.run()).toBeResolvedTo('win');
    tailed.assertRngExhausted();
    // the doll took the Dragon Tail: the receiver stays in, with less doll left
    expect(tailed.state.activePlayer()[0]).toBe(1);
    const doll = Math.floor(tailed.state.playerTeam()[1].maxHp / 4);
    const raw = expected(tailed.state.opponentTeam()[0], tailed.state.playerTeam()[1], tailed.state.opponentMovesets()[0][0]);
    expect(raw).toBeLessThan(doll); // the doll survives this hit (precondition of the case)
    expect(tailed.state.substituteOf(P0)).toBe(doll - raw);
    expect(tailed.logKeys).not.toContain('battle.log.forcedOut');
    expect(tailed.logKeys).toContain('battle.log.subTakes');
  });

  it('a chain over three Pokemon accumulates stages, capped at +6', async () => {
    let picks = 0;
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          machamp(['swordsdance', 'batonpass', 'tackle']),
          machamp(['swordsdance', 'batonpass', 'tackle']),
          machamp(['swordsdance', 'batonpass', 'tackle']),
        ],
        script: [
          useMove('swordsdance'),
          useMove('batonpass'), // A -> B
          useMove('swordsdance'), // B at +4
          useMove('batonpass'), // B -> C
          useMove('swordsdance'), // C at +6
          useMove('tackle'),
        ],
        pick: (options) => options[picks++ === 0 ? 0 : options.length - 1],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    scenario.state.patchParty('opponent', 0, {
      currentHp: expected(
        { ...scenario.state.playerTeam()[2], boosts: { ...freshBoosts(), atk: 6 } },
        foe,
        scenario.state.playerMovesets()[2][2],
      ),
    });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.state.activePlayer()[0]).toBe(2); // C received the baton
    expect(scenario.state.playerTeam()[2].boosts.atk).toBe(6); // 2 + 2 + 2, capped at +6
  });

  it('Baton Pass without a healthy reserve fails', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [machamp(['batonpass', 'tackle'])], // alone: nobody to take the baton
        script: [useMove('batonpass'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    scenario.state.patchParty('opponent', 0, {
      currentHp: expected(scenario.state.playerTeam()[0], foe, scenario.state.playerMovesets()[0][1]),
    });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.state.activePlayer()[0]).toBe(0); // nobody switched in
    expect(scenario.logKeys).toContain('battle.log.failed');
  });
  it('the baton carries a Leech Seed and a Perish Song count, never a Taunt or a trap', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [
          machamp(['batonpass', 'tackle']),
          machamp(['tackle']),
        ],
        script: [useMove('batonpass'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], currentHp: 1 }] })
      .calc(calc)
      .build();
    const s = scenario.state;
    // The passer is seeded, counts to its Perish Song and is trapped by the
    // foe - the seed and the count travel through the pass, the trap does
    // not. (A taunted passer could not Baton Pass at all: the use-time gate
    // blocks it, which S12 covers.)
    s.leechSeed({ side: 'player', pos: 0 }, { side: 'opponent', pos: 0 });
    s.startPerish({ side: 'player', pos: 0 });
    s.trap({ side: 'player', pos: 0 }, { side: 'opponent', pos: 0 });

    await scenario.run();
    scenario.assertRngExhausted();

    expect(s.activePlayer()[0]).toBe(1); // the taker received the baton
    expect(s.seededBy({ side: 'player', pos: 0 })).toBe('o0'); // the seed travels
    expect(s.perishOf({ side: 'player', pos: 0 })).toBe(2); // 3 set, ticked once
    expect(s.isTrapped({ side: 'player', pos: 0 })).toBe(false); // the trap ends with the passer
  });
});
