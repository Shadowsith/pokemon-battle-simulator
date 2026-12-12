import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { ScenarioBuilder, switchTo, useMove } from '../testing';

/**
 * S8 - Focus Sash (docs/battle-logic-check.md §4): it holds a one-hit KO
 * only at full HP and is consumed by that save; a multi-hit move's second
 * hit and any residual chip finish the job; Stealth Rock damage on the way
 * in leaves the Sash useless. Expected values follow Bulbapedia /
 * @pkmn/sim Gen 8, never the engine's own output:
 * - Focus Sash: leaves the holder at 1 HP from a one-hit KO only at full
 *   HP, and is consumed afterwards (Bulbapedia, Focus Sash);
 * - a multi-hit move saves once, the next hit KOs (the sash is gone);
 * - burn chips 1/16 of max HP (Gen 7+) and KOs through the 1 HP;
 * - Stealth Rock chips 12.5 % (x type effectiveness) on the switch-in,
 *   so the arriving holder is not at full HP and the Sash never fires.
 *
 * rng: one speed-tie draw per action and turn; a connecting hit draws
 * accuracy, crit, damage roll; Flamethrower adds one burn-infliction roll
 * when the target survives; Bullet Seed draws the hit-count roll (0.0 ->
 * 2 hits) between accuracy and the per-hit crit/damage pairs; Stealth Rock
 * connects as a status move (accuracy plus one damage-roll artifact);
 * splash and switching draw nothing.
 */

const calc = new DamageCalcService();

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const hit = (): number[] => [0.5, 0.99, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
): number => calc.calculateDamage(attacker, defender, used, {}, damageRoll(() => 0.5));

describe('S8 Focus Sash (Gen 8 scenarios)', () => {
  it('holds a one-hit KO at full HP at 1 HP and is consumed', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'] }],
        script: [useMove('tackle'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], maxHp: 50, item: 'focussash' }] })
      .calc(calc)
      .build();
    const tackle = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    expect(tackle).toBeGreaterThanOrEqual(50); // precondition: the Tackle would KO the 50-HP holder

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.focusSash');
    expect(scenario.state.opponentTeam()[0].item).toBeNull(); // consumed by the save
    // the second hit found 1 HP and no Sash: the foe fainted to it
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('a chipped holder gets no save and keeps the Sash', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit())
      .player({ mons: [{ dexId: 68, moves: ['tackle'] }], script: [useMove('tackle')] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], maxHp: 50, currentHp: 49, item: 'focussash' }] })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).not.toContain('battle.log.focusSash');
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
    expect(scenario.state.opponentTeam()[0].item).toBe('focussash'); // never spent
  });

  it('a multi-hit move burns the Sash on its first hit; the second KOs', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), 0.5, 0.0, 0.99, 0.5, 0.99, 0.5) // ties, accuracy, 2-hit roll, two crit/damage pairs
      .player({ mons: [{ dexId: 68, moves: ['bulletseed'] }], script: [useMove('bulletseed')] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], maxHp: 25, item: 'focussash' }] })
      .calc(calc)
      .build();
    const bulletSeed = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    expect(bulletSeed).toBeGreaterThanOrEqual(25); // precondition: even ONE hit would KO the 25-HP holder

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys.filter((k) => k === 'battle.log.focusSash').length).toBe(1); // saved exactly once
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0); // the second hit finished it
  });

  it('a residual burn chips through the 1 HP the Sash left', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), 0.05) // the burn roll: 0.05 * 100 < 10 connects
      .player({ mons: [{ dexId: 6, moves: ['flamethrower'] }], script: [useMove('flamethrower')] })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'], maxHp: 50, item: 'focussash' }] })
      .calc(calc)
      .build();
    const fire = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    expect(fire).toBeGreaterThanOrEqual(50); // precondition: the hit would KO the 50-HP holder

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.focusSash');
    expect(scenario.logKeys).toContain('battle.log.status.inflict.brn');
    // 1 HP left by the Sash, then floor(50 / 16) = 3 burn chip -> fainted
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0);
  });

  it('Stealth Rock chip on the way in leaves the Sash useless', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...hit(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['stealthrock', 'splash', 'tackle'] }],
        script: [useMove('stealthrock'), useMove('splash'), useMove('tackle'), useMove('tackle')],
      })
      .opponent({
        mons: [
          // lead: keeps the Sash mon off the field while SR lands; comes back
          // as the replacement after the Sash mon faints and falls too
          { dexId: 101, moves: ['splash'], maxHp: 50, currentHp: 44 },
          { dexId: 143, moves: ['splash'], maxHp: 50, item: 'focussash' },
        ],
        script: [useMove('splash'), switchTo(1), useMove('splash')],
      })
      .calc(calc)
      .build();
    const tackle = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[1], scenario.state.playerMovesets()[0][2]);
    expect(tackle).toBeGreaterThanOrEqual(44); // precondition: the Tackle beats the 44 HP left after the chip

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.hazard.set.stealthrock');
    expect(scenario.logKeys).toContain('battle.log.hazard.stealthRock'); // the chip on the switch-in
    expect(scenario.logKeys).not.toContain('battle.log.focusSash'); // not at full HP: no save
    expect(scenario.state.opponentTeam()[1].currentHp).toBe(0);
    expect(scenario.state.opponentTeam()[1].item).toBe('focussash'); // unconsumed
    expect(scenario.state.opponentTeam()[0].currentHp).toBe(0); // the recalled lead fell too
  });
});
