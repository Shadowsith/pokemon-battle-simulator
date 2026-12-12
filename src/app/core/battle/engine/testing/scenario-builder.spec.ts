import { defaultAbilityByDex } from '../../../models/ability.model';
import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { Slot } from '../../battle-format';
import { logKeysOf, Scenario, ScenarioBuilder, ScriptedRng, useMove } from './index';

/**
 * The scenario test helpers (L2, `docs/battle-logic-check.md` §3): a
 * `ScenarioBuilder`-scripted battle draws every rng value from the script,
 * so the test pins the exact rolls the engine consumes - an extra or missing
 * draw fails loudly instead of silently desyncing.
 */

const P0: Slot = { side: 'player', pos: 0 };
const O0: Slot = { side: 'opponent', pos: 0 };

/** One turn's draws for a singles exchange (both sides act): 2 turn-order tie
 * rolls, then per acting Pokémon accuracy, crit and damage roll. */
const turn = (): number[] => [0.4, 0.6, 0.9, 0.9, 0.5, 0.9, 0.9, 0.5];

/** One turn's draws for a doubles exchange (4 tie rolls, then 4 x acc/crit/dmg). */
const turn4 = (): number[] => [
  0.4, 0.6, 0.4, 0.6,
  0.9, 0.9, 0.5, 0.9, 0.9, 0.5, 0.9, 0.9, 0.5, 0.9, 0.9, 0.5,
];

/** Two Glurak (fast) vs two Bisasam (slow); the foes start at 50 HP so the battle is decided in turn 2. */
function tackleDoubles(rng: number[]): Scenario {
  const atTheOpposite = (req: { slot: Slot }): Slot => ({ side: 'opponent', pos: req.slot.pos });
  const atTheMirror = (req: { slot: Slot }): Slot => ({ side: 'player', pos: req.slot.pos });
  return new ScenarioBuilder()
    .doubles()
    .rng(...rng)
    .player({
      mons: [
        { dexId: 6, moves: ['tackle'] },
        { dexId: 6, moves: ['tackle'] },
      ],
      script: [useMove('tackle', atTheOpposite), useMove('tackle', atTheOpposite)],
    })
    .opponent({
      mons: [
        { dexId: 3, moves: ['tackle'] },
        { dexId: 3, moves: ['tackle'] },
      ],
      script: [useMove('tackle', atTheMirror), useMove('tackle', atTheMirror)],
    })
    .build();
}

describe('ScenarioBuilder (L2 test helpers)', () => {
  const calc = new DamageCalcService();
  const tackle = (scenario: Scenario) => scenario.state.playerMovesets()[0][0];

  it('scripts a two-turn singles battle: exact HP, log keys and an exhausted rng', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...turn(), ...turn().slice(0, 5)) // turn 2 ends at the KO: 5 draws, the foe never acts
      .player({
        mons: [{ dexId: 6, moves: ['tackle'] }],
        script: [useMove('tackle'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 3, moves: ['tackle'] }] })
      .build();

    const expectedToFoe = calc.calculateDamage(
      scenario.state.playerTeam()[0],
      scenario.state.opponentTeam()[0],
      tackle(scenario),
      {},
      damageRoll(() => 0.5),
    );
    const expectedToPlayer = calc.calculateDamage(
      scenario.state.opponentTeam()[0],
      scenario.state.playerTeam()[0],
      tackle(scenario),
      {},
      damageRoll(() => 0.5),
    );
    // Start the foe at 1.5 hits: turn 1 leaves it hurt, turn 2's Tackle KOs it
    // before it can act (Glurak is faster) - the battle is decided after two turns.
    scenario.state.patchParty('opponent', 0, { currentHp: Math.floor(expectedToFoe * 1.5) });
    const outcome = await scenario.run();

    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    expect(outcome).toBe('win');
    expect(scenario.state.turnCount).toBe(2);
    expect(foe.currentHp).toBe(0); // KO'd by the second Tackle
    expect(player.maxHp - player.currentHp).toBe(expectedToPlayer); // hit once, in turn 1
    expect(scenario.logKeys).toContain('battle.log.hit');
    expect(scenario.logKeys).toContain('battle.log.monFainted');
    expect(scenario.logKeys).toContain('battle.log.npcFainted');
    // Turn 1 logs 'hit' once per side; the turn-2 KO logs its 'hit' here and
    // 'monFainted' exactly once via settleFaints.
    expect(scenario.logKeys.filter((k) => k === 'battle.log.hit').length).toBe(3);
    expect(scenario.logKeys.filter((k) => k === 'battle.log.monFainted').length).toBe(1);
    expect(() => scenario.assertRngExhausted()).not.toThrow();
  });

  it('fails loudly when the battle asks for one more rng value than scripted', async () => {
    const bulky = { dexId: 3, moves: ['tackle'], maxHp: 4000, currentHp: 4000 };
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...turn()) // only turn 1's draws
      .player({
        mons: [{ dexId: 6, moves: ['tackle'] }],
        script: [useMove('tackle'), useMove('tackle')],
      })
      .opponent({ mons: [bulky] })
      .build();
    await expectAsync(scenario.run()).toBeRejectedWithError(/unscripted rng call #9/);
    expect(scenario.state.turnCount).toBe(2); // turn 2 began (its counter ticks first) and blew up
  });

  it('runs a doubles scenario with per-position targets', async () => {
    const scenario = tackleDoubles([...turn4(), ...turn4().slice(0, 10)]);
    const [p0] = scenario.state.playerTeam();
    const expectedToFoe = calc.calculateDamage(
      p0,
      scenario.state.opponentTeam()[0],
      tackle(scenario),
      {},
      damageRoll(() => 0.5),
    );
    const expectedToPlayer = calc.calculateDamage(
      scenario.state.opponentTeam()[0],
      p0,
      tackle(scenario),
      {},
      damageRoll(() => 0.5),
    );
    // Start both foes at 1.5 hits: all four act in turn 1 (16 draws), then the
    // two Glurak (faster) KO both foes in turn 2 (10 draws, then the battle is decided).
    for (const pos of [0, 1]) {
      scenario.state.patchParty('opponent', pos, { currentHp: Math.floor(expectedToFoe * 1.5) });
    }
    const outcome = await scenario.run();

    expect(outcome).toBe('win');
    expect(scenario.state.opponentTeam().every((mon) => mon.currentHp === 0)).toBeTrue();
    for (const mon of scenario.state.playerTeam()) {
      expect(mon.currentHp).toBe(mon.maxHp - expectedToPlayer); // hit once each, in turn 1
    }
    // Turn 1 logs 4 hit lines plus the 2 turn-2 KO hits; each turn-2 KO logs
    // 'monFainted' exactly once (the faint drop, not the move result).
    expect(scenario.logKeys.filter((k) => k === 'battle.log.hit').length).toBe(6);
    expect(scenario.logKeys.filter((k) => k === 'battle.log.monFainted').length).toBe(2);
    expect(() => scenario.assertRngExhausted()).not.toThrow();
  });

  it('builds the mons exactly as specified: species stats, item, nature, HP, boosts, status', () => {
    const scenario = new ScenarioBuilder()
      .seed('mon-spec')
      .player({
        mons: [
          {
            dexId: 6,
            moves: ['tackle'],
            item: 'leftovers',
            nature: 'adamant',
            maxHp: 500,
            currentHp: 123,
            boosts: { atk: 2, spe: -1 },
            status: { major: 'brn', toxicTurns: 3 },
          },
        ],
      })
      .opponent({ mons: [{ dexId: 3, moves: ['tackle'], name: 'Testbisasam', types: ['grass'] }] })
      .build();
    expect(scenario.rng).toBeNull(); // seeded, not scripted

    const mon = scenario.state.playerTeam()[0];
    expect(mon.maxHp).toBe(500);
    expect(mon.currentHp).toBe(123);
    expect(mon.item).toBe('leftovers');
    expect(mon.nature).toBe('adamant');
    expect(mon.boosts).toEqual(jasmine.objectContaining({ atk: 2, spe: -1, def: 0 }));
    expect(mon.status.major).toBe('brn');
    expect(mon.status.toxicTurns).toBe(3);
    expect(mon.ability).toBe(defaultAbilityByDex(6));

    const foe = scenario.state.opponentTeam()[0];
    expect(foe.name).toBe('Testbisasam');
    expect(foe.types).toEqual(['grass']); // explicit override
    expect(foe.maxHp).toBe(calc.hpStat(3)); // real level-100 HP from the dex data

    const valid = { mons: [{ dexId: 3, moves: ['tackle'] }] };
    expect(
      () => new ScenarioBuilder().player({ mons: [{ dexId: 6, moves: [] }] }).opponent(valid).build(),
    ).toThrowError(/at least one move/);
    expect(() => new ScenarioBuilder().player({ mons: [{ dexId: 6, moves: ['tackle'] }] }).build()).toThrowError(
      /both sides/,
    );
    expect(
      () => new ScenarioBuilder().doubles().player({ mons: [{ dexId: 6, moves: ['tackle'] }] })
        .opponent(valid).build(),
    ).toThrowError(/needs 2 Pokémon for doubles/);
    expect(
      () => new ScenarioBuilder().player({ mons: [{ dexId: 6, moves: ['nosuchmove'] }] }).opponent(valid).build(),
    ).toThrowError(/not in MOVE_LIBRARY/);
  });

  it('collects the log keys of a run, join lines flattened', () => {
    expect(logKeysOf(null)).toEqual([]);
    expect(logKeysOf({ key: 'battle.log.hit' })).toEqual(['battle.log.hit']);
    expect(logKeysOf({ join: [{ key: 'a' }, { join: [{ key: 'b' }, { key: 'c' }] }] })).toEqual([
      'a',
      'b',
      'c',
    ]);
  });
});

describe('ScriptedRng', () => {
  it('hands out its preset values in order and reports its usage', () => {
    const rng = new ScriptedRng([0.1, 0.9]);
    expect(rng.remaining).toBe(2);
    expect(rng.rng()).toBe(0.1);
    expect(rng.rng()).toBe(0.9);
    expect(rng.calls).toBe(2);
    expect(() => rng.assertExhausted()).not.toThrow();
  });

  it('throws on an unscripted extra call', () => {
    const rng = new ScriptedRng([0.5]);
    rng.rng();
    expect(() => rng.rng()).toThrowError(/unscripted rng call #2/);
  });

  it('assertExhausted throws while scripted values were never drawn', () => {
    const rng = new ScriptedRng([0.5, 0.6]);
    expect(() => rng.assertExhausted()).toThrowError(/2 scripted value/);
    rng.rng();
    expect(() => rng.assertExhausted()).toThrowError(/1 scripted value/);
    rng.rng();
    expect(() => rng.assertExhausted()).not.toThrow();
  });

  it('rejects values outside the rng contract in its constructor', () => {
    expect(() => new ScriptedRng([1])).toThrowError(/outside the rng contract/);
    expect(() => new ScriptedRng([-0.1])).toThrowError(/outside the rng contract/);
  });
});
