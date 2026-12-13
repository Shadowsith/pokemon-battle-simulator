import { DamageCalcService, damageRoll } from '../../../services/damage-calc.service';
import { Bag } from '../../bag';
import { STRUGGLE_MOVE } from '../controller';
import { Scenario, ScenarioBuilder, useMove } from '../testing';

/**
 * S12 - Taunt vs setup / Trick Room and Sucker Punch mind games
 * (docs/battle-logic-check.md §4 "Missing tactics" rows). Expected values
 * follow @pkmn/sim Gen 8 (probed live: a Taunt lasts 3 turns - 4 against a
 * target that had already acted that turn and has been on the field since an
 * earlier turn -, blocks status moves at validation and at use time, and a
 * faster Taunt stops a chosen Trick Room; Sucker Punch has power 70, +1
 * priority and fails unless the target committed to a damaging move it has
 * not used yet) - never the engine's own output.
 *
 * rng: one tie draw per action at the start of each round; a connecting
 * status move draws accuracy plus the damage-roll artifact; a connecting
 * damaging move draws accuracy, crit and damage roll; self moves and moves
 * failing their own gate (Sucker Punch, the Taunt use-time block) draw
 * nothing. The seed-based tests read the request locks instead.
 */

const calc = new DamageCalcService();

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const statusHit = (): number[] => [0.5, 0.5];
const hit = (): number[] => [0.5, 0.99, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
): number => calc.calculateDamage(attacker, defender, used, {}, damageRoll(() => 0.5));

const zapdos = (moves: string[], currentHp?: number) => ({
  dexId: 145,
  moves,
  ...(currentHp !== undefined ? { currentHp } : {}),
});

describe('S12 Taunt and Sucker Punch (Gen 8 scenarios)', () => {
  it('a faster Taunt blocks the status move the target chose this turn, at use time', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...statusHit(), ...ties(), ...hit())
      .player({
        mons: [zapdos(['taunt', 'thunderbolt'])],
        script: [useMove('taunt'), useMove('thunderbolt')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['calmmind', 'bodyslam'], currentHp: 1 }],
        script: [useMove('calmmind')],
      })
      .calc(calc)
      .build();
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    const foe = scenario.state.opponentTeam()[0];
    expect(foe.boosts.spa).toBe(0); // the chosen Calm Mind never went through
    expect(foe.boosts.spd).toBe(0);
    expect(scenario.logKeys).toContain('battle.log.taunt.start');
    expect(scenario.logKeys).toContain('battle.log.taunt.blocked');
    // Turn 2's request still locks the status move: the Taunt is active.
    const turn2 = scenario.sides.opponent.requests[1][0];
    expect(turn2.moves.find((m) => m.move.showdownId === 'calmmind')?.locked).toBe('battle.lock.taunt');
    expect(outcome).toBe('win');
  });

  it('a Taunt lasts 3 turns: status moves stay locked, then free again', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .seed('s12-taunt-duration')
      .player({
        mons: [zapdos(['taunt', 'thunderbolt'])],
        script: [useMove('taunt'), useMove('thunderbolt'), useMove('thunderbolt'), useMove('thunderbolt')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['calmmind', 'bodyslam'] }] })
      .calc(calc)
      .build();
    await scenario.run();

    // One request per turn; the NPC side picks its own moves. The Taunt ends
    // at the end of turn 3, so turn 4's Calm Mind is offered again.
    const requests = scenario.sides.opponent.requests;
    expect(requests.length).toBeGreaterThanOrEqual(4);
    const locked = (turn: number) =>
      requests[turn][0].moves.find((m) => m.move.showdownId === 'calmmind')?.locked ?? null;
    expect(locked(1)).toBe('battle.lock.taunt'); // turn 2: taunted
    expect(locked(2)).toBe('battle.lock.taunt'); // turn 3: taunted
    expect(locked(3)).toBeNull(); // turn 4: the Taunt ended at the end of turn 3
    expect(scenario.logKeys).toContain('battle.log.taunt.end');
  });

  it('a fully taunted Pokémon with only status moves is offered Struggle', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .seed('s12-taunt-struggle')
      .player({ mons: [{ dexId: 143, moves: ['swordsdance'], maxHp: 40, currentHp: 1 }] })
      .opponent({
        mons: [zapdos(['taunt', 'splash'])],
        script: [useMove('taunt')],
      })
      .calc(calc)
      .build();
    const outcome = await scenario.run();

    // Turn 2's request for the taunted player side: every move is blocked,
    // so only Struggle is offered - and its recoil takes the last HP.
    const request = scenario.sides.player.requests[1][0];
    expect(request.moves).toEqual([{ move: STRUGGLE_MOVE, pp: null, locked: null }]);
    expect(scenario.logKeys).toContain('battle.log.taunt.blocked');
    expect(outcome).toBe('loss'); // the Struggle recoil knocked Snorlax out
  });

  it('a slower Taunt against a target that already acted lasts 4 turns', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...hit(), // t1: Machamp's Tackle, Splash
        ...ties(), ...hit(), ...statusHit(), // t2: Machamp acts first, then the Taunt (+1 duration)
        ...ties(), ...hit(), // t3: Tackle; the foe's Splash draws nothing
        ...ties(), ...hit(), // t4
        ...ties(), ...hit(), // t5
        ...ties(), ...hit(), // t6
        ...ties(), ...hit(), // t7
        ...ties(), ...hit(), // t8: the Tackle ends it
      )
      .player({
        mons: [{ dexId: 68, moves: ['calmmind', 'tackle'] }],
        script: Array.from({ length: 8 }, () => useMove('tackle')),
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['splash', 'taunt'], maxHp: 9999 }],
        script: [useMove('splash'), useMove('taunt')],
      })
      .calc(calc)
      .build();
    const tackle = scenario.state.playerMovesets()[0][1];
    const one = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], tackle);
    scenario.state.patchParty('opponent', 0, { currentHp: 7 * one + 1 });
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // Machamp led (on the field since turn 1) and had already acted on turn
    // 2 when the Taunt landed, so the sim's duration bump applies (4 instead
    // of 3): Machamp's Calm Mind stays locked through turn 5 - turn 5 would
    // already be free with the plain 3-turn Taunt, which loses the landing
    // turn to its own end-of-turn tick. Turn 2's choice predated the Taunt.
    const requests = scenario.sides.player.requests;
    expect(requests.length).toBe(8);
    const locked = (turn: number) =>
      requests[turn][0].moves.find((m) => m.move.showdownId === 'calmmind')?.locked ?? null;
    expect(locked(0)).toBeNull(); // turn 1: not taunted yet
    expect(locked(1)).toBeNull(); // turn 2: chosen before the Taunt landed
    expect(locked(2)).toBe('battle.lock.taunt'); // turn 3
    expect(locked(3)).toBe('battle.lock.taunt'); // turn 4
    expect(locked(4)).toBe('battle.lock.taunt'); // turn 5: STILL taunted (the +1)
    expect(locked(5)).toBeNull(); // turn 6: free again
    expect(scenario.logKeys).toContain('battle.log.taunt.end');
    expect(outcome).toBe('win');
  });

  it('a Taunt against a target that chose a bag item this turn gets the same +1 bump (4 turns)', async () => {
    // @pkmn/sim's duration bump fires when `target.activeTurns` is set and
    // the target has no queued move (`!this.queue.willMove(target)`), which
    // is true for a bag-item choice too, not only for a target that already
    // acted. The sim's custom game has no bag-item action (its choices are
    // move / switch / shift / team only), so this case is reasoned from the
    // source: `willMove` only returns true for a queued move - an item
    // choice is not one, so the bump applies. A switch choice also leaves
    // no queued move, but a switched target is gone when the move resolves;
    // its replacement has `activeTurns` 0, so only the item case lands.
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...hit(), // t1: ties, Snorlax's Tackle
        ...ties(), ...statusHit(), // t2: ties, the Taunt lands (the X-Attack draws nothing)
        ...ties(), ...hit(), // t3: ties, Tackle
        ...ties(), ...hit(), // t4
        ...ties(), ...hit(), // t5
        ...ties(), ...hit(), // t6: ties, Zapdos's Thunderbolt ends it
      )
      .player({
        mons: [{ ...zapdos(['splash', 'taunt', 'thunderbolt']), maxHp: 9999 }],
        script: [
          useMove('splash'),
          useMove('taunt'),
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
          useMove('thunderbolt'),
        ],
      })
      .opponent({
        // Snorlax led (on the field since turn 1); it chose the X-Attack in
        // the same turn the Taunt landed, so the sim's bump applies.
        mons: [{ dexId: 143, moves: ['calmmind', 'tackle'] }],
        script: [
          useMove('tackle'),
          (req) => ({ kind: 'item', itemId: 'xattack', target: req.slot.pos }),
          useMove('tackle'),
          useMove('tackle'),
          useMove('tackle'),
          useMove('calmmind'),
        ],
      })
      .calc(calc)
      .build();
    scenario.state.setBag('opponent', 0, Bag.from({ xattack: 1 }));
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const bolt = scenario.state.playerMovesets()[0][2];
    scenario.state.patchParty('opponent', 0, { currentHp: expected(player, foe, bolt) });

    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // The X-Attack was spent (+2 Attack, Gen 7+ X items)...
    expect(scenario.state.opponentTeam()[0].boosts.atk).toBe(2);
    expect(scenario.logKeys).toContain('battle.log.bag.useNpc');
    // ...and the Taunt that landed against its item turn lasted 4 turns:
    // Snorlax's Calm Mind stays locked through turn 5 - turn 5 would
    // already be free with the plain 3-turn Taunt (see the test above).
    const requests = scenario.sides.opponent.requests;
    expect(requests.length).toBe(6);
    const locked = (turn: number) =>
      requests[turn][0].moves.find((m) => m.move.showdownId === 'calmmind')?.locked ?? null;
    expect(locked(0)).toBeNull(); // turn 1: not taunted yet
    expect(locked(1)).toBeNull(); // turn 2: chosen before the Taunt landed
    expect(locked(2)).toBe('battle.lock.taunt'); // turn 3
    expect(locked(3)).toBe('battle.lock.taunt'); // turn 4
    expect(locked(4)).toBe('battle.lock.taunt'); // turn 5: STILL taunted (the +1)
    expect(locked(5)).toBeNull(); // turn 6: free again
    expect(outcome).toBe('win');
  });

  it('a faster Taunt stops a chosen Trick Room', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...statusHit(), ...ties(), ...hit())
      .player({
        mons: [zapdos(['taunt', 'thunderbolt'])],
        script: [useMove('taunt'), useMove('thunderbolt')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['trickroom', 'bodyslam'], currentHp: 1 }],
        script: [useMove('trickroom')],
      })
      .calc(calc)
      .build();
    await scenario.run();
    scenario.assertRngExhausted();

    expect(scenario.state.trickRoom()).toBeNull(); // never started
    expect(scenario.logKeys).toContain('battle.log.taunt.blocked');
  });

  it('Taunt fails against a Pokémon that is taunted already', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .seed('s12-taunt-vs-taunted')
      .player({
        mons: [zapdos(['taunt', 'thunderbolt'], 200)],
        script: [useMove('taunt'), useMove('taunt')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['bodyslam'] }] })
      .calc(calc)
      .build();
    await scenario.run();

    // Turn 2's Taunt failed, so the counter was never refreshed: exactly one
    // Taunt ever started, and the second one shows the generic fail.
    expect(scenario.logKeys.filter((k) => k === 'battle.log.taunt.start').length).toBe(1);
    expect(scenario.logKeys).toContain('battle.log.failed');
  });

  it('Sucker Punch fails against a status move choice, lands against a damaging one', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      // Turn 1: the tie draws only - Sucker Punch fails its gate and Calm
      // Mind is a self move, so neither draws. Turn 2: ties, then the strike.
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 571, moves: ['suckerpunch', 'tackle'] }],
        script: [useMove('suckerpunch'), useMove('suckerpunch')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['calmmind', 'bodyslam'] }],
        script: [useMove('calmmind'), useMove('bodyslam')],
      })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const zoroark = scenario.state.playerTeam()[0];
    // The foe stands at exactly the Sucker Punch damage, so turn 2's strike
    // (a damaging choice was made) knocks it out.
    scenario.state.patchParty('opponent', 0, {
      currentHp: expected(zoroark, foe, scenario.state.playerMovesets()[0][0]),
    });
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // Turn 1: the foe chose a status move, so Sucker Punch failed - no damage
    // (but Calm Mind went through). Turn 2: a damaging choice - it struck.
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(scenario.state.opponentTeam()[0].boosts.spa).toBe(1);
    expect(scenario.logKeys).toContain('battle.log.failed');
    expect(scenario.logKeys).toContain('battle.log.hit');
    expect(outcome).toBe('win');
  });

  it('Sucker Punch fails against a switching target', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), // t1: the ties only - the Sucker Punch gate fails, the switch draws nothing
        ...ties(), ...hit(), // t2: ties, then the strike takes the fresh Electrode
        ...ties(), ...hit(), // t3: the replacement comes out and falls too
      )
      .player({
        mons: [{ dexId: 571, moves: ['suckerpunch'] }],
        script: [useMove('suckerpunch'), useMove('suckerpunch'), useMove('suckerpunch')],
      })
      .opponent({
        mons: [
          { dexId: 101, moves: ['tackle'], currentHp: 1 },
          { dexId: 101, moves: ['tackle'], currentHp: 1 },
        ],
        script: [(req) => ({ kind: 'switch', to: req.switches[0] })],
      })
      .calc(calc)
      .build();
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    expect(scenario.logKeys).toContain('battle.log.recall'); // the switch went through
    expect(scenario.logKeys).toContain('battle.log.failed'); // the Sucker Punch had nobody to strike
    expect(outcome).toBe('win'); // turns 2 and 3 struck the Electrodes
  });

  it('Sucker Punch fails against a target that already acted (a faster priority move)', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), ...hit(), ...hit())
      .player({
        mons: [{ dexId: 571, moves: ['suckerpunch', 'tackle'] }],
        script: [useMove('suckerpunch'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 101, moves: ['quickattack'], currentHp: 1 }], script: [useMove('quickattack')] })
      .calc(calc)
      .build();
    const outcome = await scenario.run();
    scenario.assertRngExhausted();

    // Electrode's Quick Attack is faster within the same priority bracket, so
    // the target already acted when Sucker Punch would have come: it fails.
    const zoroark = scenario.state.playerTeam()[0];
    expect(zoroark.currentHp).toBeLessThan(zoroark.maxHp); // the Quick Attacks hit
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0); // Sucker Punch never landed
    expect(scenario.logKeys).toContain('battle.log.failed');
    expect(outcome).toBe('win');
  });
});
