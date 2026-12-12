import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { freshBoosts } from '../../../models/pokemon.model';
import { Slot } from '../../battle-format';
import { Scenario, ScenarioBuilder, useMove } from '../testing';

/**
 * S2 - Belly Drum + Sitrus Berry (docs/battle-logic-check.md §4): half of max
 * HP for +6 Attack, the Sitrus Berry firing immediately (log order) and the
 * odd-max-HP rounding. Expected values follow the doc's fractions
 * (floor(maxHp/2) cost, floor(maxHp/4) Sitrus heal, <= 50 % trigger) and
 * @pkmn/sim Gen 8 - never the engine's own output.
 *
 * rng: Belly Drum, splash and Substitute-family moves draw nothing; a
 * connecting damaging hit draws accuracy, crit and damage roll.
 */

const calc = new DamageCalcService();
const P0: Slot = { side: 'player', pos: 0 };

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const hit = (): number[] => [0.5, 0.99, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
): number => calc.calculateDamage(attacker, defender, used, {}, damageRoll(() => 0.5));

describe('S2 Belly Drum + Sitrus Berry (Gen 8 scenarios)', () => {
  it('Belly Drum costs half the max HP for +6 Attack; the Sitrus Berry heals immediately, back to 75 %', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), ...hit()) // t1: ties + foe's Tackle; t2: ties + the +6 KO
      .player({
        mons: [{ dexId: 68, moves: ['bellydrum', 'tackle'], item: 'sitrusberry', maxHp: 300 }],
        script: [useMove('bellydrum'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['tackle'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const fromFoe = expected(foe, player, scenario.state.opponentMovesets()[0][0]);
    const drummed = expected(
      { ...player, boosts: { ...freshBoosts(), atk: 6 } },
      foe,
      scenario.state.playerMovesets()[0][1],
    );
    scenario.state.patchParty('opponent', 0, { currentHp: drummed }); // turn 2's boosted Tackle KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    const mon = scenario.state.playerTeam()[0];
    expect(mon.boosts.atk).toBe(6); // maximum Attack for half the HP
    expect(mon.item).toBeNull(); // the Sitrus Berry was consumed
    // 300 -> 150 (drum) -> 225 (Sitrus, floor(300/4) = 75) -> minus the foe's Tackle
    expect(mon.currentHp).toBe(225 - fromFoe);
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    // Immediacy: the berry heal line sits between the drum line and the foe's
    // same-turn hit line (the first hit of the battle).
    const drum = scenario.logKeys.indexOf('battle.log.bellyDrum');
    const berry = scenario.logKeys.indexOf('battle.log.item.berryHeal');
    const firstHit = scenario.logKeys.indexOf('battle.log.hit');
    expect(drum).toBeGreaterThan(-1);
    expect(berry).toBeGreaterThan(drum);
    expect(firstHit).toBeGreaterThan(berry);
  });

  it('an odd max HP leaves the drummer just above half: floor(maxHp/2) cost, no Sitrus (the 50 % threshold is not met)', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit()) // t1: drum + splash; t2: the KO Tackle
      .player({
        mons: [{ dexId: 68, moves: ['bellydrum', 'tackle'], item: 'sitrusberry', maxHp: 301 }],
        script: [useMove('bellydrum'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const drummed = expected(
      { ...player, boosts: { ...freshBoosts(), atk: 6 } },
      foe,
      scenario.state.playerMovesets()[0][1],
    );
    scenario.state.patchParty('opponent', 0, { currentHp: drummed });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    const mon = scenario.state.playerTeam()[0];
    expect(mon.currentHp).toBe(301 - Math.floor(301 / 2)); // exactly ceil(maxHp/2) = 151
    expect(mon.item).toBe('sitrusberry'); // 151 > 150.5: the threshold is not met, nothing eaten
    expect(scenario.logKeys).not.toContain('battle.log.item.berryHeal');
  });

  it('Belly Drum fails with at most half the HP left, or Attack already at +6', async () => {
    const tooHurt = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['bellydrum', 'tackle'], maxHp: 300, currentHp: 150 }],
        script: [useMove('bellydrum'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const tooHurtFoe = tooHurt.state.opponentTeam()[0];
    tooHurt.state.patchParty(
      'opponent',
      0,
      { currentHp: expected(tooHurt.state.playerTeam()[0], tooHurtFoe, tooHurt.state.playerMovesets()[0][1]) },
    );
    await expectAsync(tooHurt.run()).toBeResolvedTo('win');
    tooHurt.assertRngExhausted();
    expect(tooHurt.state.playerTeam()[0].currentHp).toBe(150); // no HP paid, no boost
    expect(tooHurt.state.playerTeam()[0].boosts.atk).toBe(0);
    expect(tooHurt.logKeys).toContain('battle.log.failed');

    const maxed = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['bellydrum', 'tackle'], boosts: { atk: 6 } }],
        script: [useMove('bellydrum'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const maxedFoe = maxed.state.opponentTeam()[0];
    maxed.state.patchParty(
      'opponent',
      0,
      { currentHp: expected(maxed.state.playerTeam()[0], maxedFoe, maxed.state.playerMovesets()[0][1]) },
    );
    await expectAsync(maxed.run()).toBeResolvedTo('win');
    maxed.assertRngExhausted();
    expect(maxed.state.playerTeam()[0].currentHp).toBe(maxed.state.playerTeam()[0].maxHp); // no HP paid
    expect(maxed.state.playerTeam()[0].boosts.atk).toBe(6);
    expect(maxed.logKeys).toContain('battle.log.failed');
  });

  it('from +5 Attack, Belly Drum still sets +6 and pays the HP cost', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['bellydrum', 'tackle'], boosts: { atk: 5 } }],
        script: [useMove('bellydrum'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    scenario.state.patchParty('opponent', 0, {
      currentHp: expected({ ...player, boosts: { ...freshBoosts(), atk: 6 } }, foe, scenario.state.playerMovesets()[0][1]),
    });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    const mon = scenario.state.playerTeam()[0];
    expect(mon.boosts.atk).toBe(6);
    expect(mon.currentHp).toBe(mon.maxHp - Math.floor(mon.maxHp / 2)); // the HP cost was paid
    expect(scenario.logKeys).toContain('battle.log.bellyDrum');
    expect(scenario.logKeys).not.toContain('battle.log.failed');
  });
});
