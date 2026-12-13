import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { ScenarioBuilder, switchTo, useMove } from '../testing';

/**
 * S10 - Future Sight (docs/battle-logic-check.md §4): used on turn N, it
 * lands at the END of turn N+2 on the position it was aimed at - whoever
 * stands there by then - with the user's stats AT THAT MOMENT; a second
 * attack on the same position fails; it hits through Protect; a Substitute
 * absorbs it. Expected values follow Bulbapedia / @pkmn/sim Gen 8, never
 * the engine's own output:
 * - Future Sight strikes two turns later, hits whoever occupies the
 *   targeted position, and is not blocked by Protect (Bulbapedia);
 * - damage is calculated on landing, from the user's current stats
 *   (a Special boost in between raises it);
 * - only one delayed attack per position (@pkmn/sim `slot.addSlotCondition`
 *   fails on a second one);
 * - a Substitute in the position takes the hit (verified live against the
 *   reference for this wave).
 *
 * rng: one speed-tie draw per action and turn; the Future Sight use draws
 * nothing, a second one on the same position draws nothing (it fails);
 * the landing draws one crit roll and one damage roll; Substitute, splash,
 * Calm Mind and switching draw nothing.
 */

const calc = new DamageCalcService();

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const hit = (): number[] => [0.5, 0.99, 0.5];
/** The landing of a delayed attack: crit roll (fails), damage roll. */
const landing = (): number[] => [0.99, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
  mods: Parameters<DamageCalcService['calculateDamage']>[3] = {},
): number => calc.calculateDamage(attacker, defender, used, mods, damageRoll(() => 0.5));

describe('S10 Future Sight (Gen 8 scenarios)', () => {
  it('lands two turns later on the position: the replacement takes the hit', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...landing(), ...ties(), ...hit(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 103, moves: ['futuresight', 'splash', 'tackle'] }],
        script: [useMove('futuresight'), useMove('splash'), useMove('splash'), useMove('tackle'), useMove('tackle')],
      })
      .opponent({
        mons: [
          { dexId: 68, moves: ['splash'] }, // the lead: aimed at, but switched out before the landing
          { dexId: 143, moves: ['splash'] }, // the switch-in: takes the hit on the lead's position
        ],
        script: [useMove('splash'), switchTo(1), useMove('splash'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const lead = scenario.state.opponentTeam()[0];
    const foe = scenario.state.opponentTeam()[1];
    const sight = expected(player, foe, scenario.state.playerMovesets()[0][0]);
    const tackleFoe = expected(player, foe, scenario.state.playerMovesets()[0][2]);
    const tackleLead = expected(player, lead, scenario.state.playerMovesets()[0][2]);
    scenario.state.patchParty('opponent', 1, { currentHp: sight + 1 }); // the landing leaves the switch-in at 1 HP
    scenario.state.patchParty('opponent', 0, { currentHp: tackleLead }); // the lead falls to the t5 Tackle only
    expect(tackleFoe).toBeGreaterThanOrEqual(1);

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // the landing found the switch-in on the aimed position (1 HP left, then
    // the t4 Tackle); the lead only ever took the t5 Tackle
    expect(scenario.state.opponentTeam()[1].currentHp).toBe(0);
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('its damage comes from the user\'s stats at the moment it lands', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...landing())
      .player({
        mons: [{ dexId: 103, moves: ['futuresight', 'calmmind', 'splash'] }],
        script: [useMove('futuresight'), useMove('calmmind'), useMove('splash')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const plain = expected(player, foe, scenario.state.playerMovesets()[0][0]);
    const boosted = expected(player, foe, scenario.state.playerMovesets()[0][0], { atkStatMult: 1.5 });
    expect(boosted).toBeGreaterThan(plain); // precondition: the Calm Mind matters
    scenario.state.patchParty('opponent', 0, { currentHp: boosted }); // only the boosted landing KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('a second Future Sight on the same position fails', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...landing())
      .player({
        mons: [{ dexId: 103, moves: ['futuresight', 'splash'] }],
        script: [useMove('futuresight'), useMove('futuresight'), useMove('splash')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const sight = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: sight }); // the first one lands and KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys.filter((k) => k === 'battle.log.failed').length).toBe(1); // the t2 repeat
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('strikes through Protect', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), 0.5, ...landing()) // t3: the +4-priority Protect rolls first
      .player({
        mons: [{ dexId: 103, moves: ['futuresight', 'splash'] }],
        script: [useMove('futuresight'), useMove('splash'), useMove('splash')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['protect', 'splash'] }],
        script: [useMove('splash'), useMove('splash'), useMove('protect')],
      })
      .calc(calc)
      .build();
    const sight = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: sight }); // the landing KOs through Protect

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.protectSelf'); // the foe DID protect on the landing turn
    expect(scenario.logKeys).not.toContain('battle.log.protectUser'); // and it did not matter
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('a Substitute in the position absorbs the landing', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...landing(), ...ties(), ...hit(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 103, moves: ['futuresight', 'splash', 'tackle'] }],
        script: [
          useMove('futuresight'),
          useMove('splash'),
          useMove('splash'),
          useMove('tackle'),
          useMove('tackle'),
        ],
      })
      .opponent({
        // 110 HP: the doll costs 27, and two plain Tackles (43 each) finish
        // what is left - so the landing never reached the Pokemon itself
        mons: [{ dexId: 143, moves: ['substitute', 'splash'], maxHp: 110 }],
        script: [
          useMove('substitute'),
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
        ],
      })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const sight = expected(scenario.state.playerTeam()[0], foe, scenario.state.playerMovesets()[0][0]);
    const tackle = expected(scenario.state.playerTeam()[0], foe, scenario.state.playerMovesets()[0][2]);
    expect(sight).toBeGreaterThan(27); // precondition: the landing breaks the 27-HP doll
    expect(2 * tackle).toBeGreaterThanOrEqual(83); // precondition: two Tackles finish the 83 HP
    expect(tackle).toBeLessThan(83); // ... one alone does not

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.subTakes'); // the doll took the landing
    expect(scenario.logKeys).toContain('battle.log.subGone');
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0); // and only the Tackles hurt it
  });
});
