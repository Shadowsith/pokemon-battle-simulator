import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { ScenarioBuilder, useMove } from '../testing';

/**
 * S9 - two-turn moves (docs/battle-logic-check.md §4): Fly's charge turn is
 * semi-invulnerable, the release hits; Hyper Beam forces its recharge turn
 * even when it misses; Power Herb skips the charge; Phantom Force strikes
 * through Protect. Expected values follow Bulbapedia / @pkmn/sim Gen 8,
 * never the engine's own output:
 * - Fly / Dig / Phantom Force: the charging user is semi-invulnerable, so
 *   the foe's attack draws no roll and logs "not visible" (Bulbapedia, Fly);
 * - Hyper Beam: the user must recharge next turn even after a miss
 *   (Gen 4+, Bulbapedia, Hyper Beam);
 * - Power Herb: consumed to skip the charge turn entirely;
 * - Phantom Force hits through Protect (no protect interaction; the dex
 *   data carries no protect flag).
 *
 * rng: one speed-tie draw per action and turn; the charge turn draws
 * nothing; a blocked attack on a semi-invulnerable target draws nothing;
 * the release and Hyper Beam draw accuracy, crit, damage roll; a missed
 * Hyper Beam draws accuracy only; Protect draws its one streak roll.
 */

const calc = new DamageCalcService();

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const hit = (): number[] => [0.5, 0.99, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
): number => calc.calculateDamage(attacker, defender, used, {}, damageRoll(() => 0.5));

describe('S9 two-turn moves (Gen 8 scenarios)', () => {
  it('Fly charges semi-invulnerable and hits on release', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 6, moves: ['fly', 'splash'] }],
        script: [useMove('fly')], // the release comes as a locked action, no request
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['tackle', 'splash'] }],
        script: [useMove('tackle'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const fly = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: fly }); // the release KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.notVisible'); // the t1 Tackle found nobody
    // the semi-invulnerable charge cost nothing: Charizard is untouched
    expect(scenario.state.playerTeam()[0].currentHp).toBe(scenario.state.playerTeam()[0].maxHp);
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('Hyper Beam recharges even after it misses', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), 0.95, ...ties(), ...ties(), ...hit()) // t1 accuracy 0.95 >= 0.90 misses
      .player({
        mons: [{ dexId: 6, moves: ['hyperbeam', 'splash'] }],
        script: [useMove('hyperbeam'), useMove('hyperbeam')], // t2 is the recharge, no request
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const beam = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: beam }); // the t3 hit KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.missed'); // the t1 miss
    expect(scenario.logKeys).toContain('battle.log.recharge'); // ... still forced the t2 recharge
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('Power Herb skips the charge turn', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit())
      .player({
        mons: [{ dexId: 6, moves: ['fly', 'splash'], item: 'powerherb' }],
        script: [useMove('fly')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const fly = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: fly }); // the one-turn Fly KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.powerHerb');
    expect(scenario.state.playerTeam()[0].item).toBeNull(); // consumed
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('Phantom Force strikes through Protect', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      // t2: Protect's +4 priority draws its streak roll before the release hits
      .rng(...ties(), ...ties(), 0.5, ...hit())
      .player({
        mons: [{ dexId: 94, moves: ['phantomforce', 'splash'] }], // Gengar: Ghost-type, faster than Machamp
        script: [useMove('phantomforce')],
      })
      .opponent({
        // Machamp (Fighting): Phantom Force is not immune to it - a Normal
        // target like Snorlax would turn the release into "no effect"
        mons: [{ dexId: 68, moves: ['protect', 'splash'] }],
        script: [useMove('splash'), useMove('protect')],
      })
      .calc(calc)
      .build();
    const phantom = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: phantom }); // the release KOs through Protect

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.protectSelf'); // the foe DID protect
    expect(scenario.logKeys).not.toContain('battle.log.protectUser'); // ...and it still didn't matter
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });
});
