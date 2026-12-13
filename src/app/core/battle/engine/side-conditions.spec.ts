import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { BattlePokemon } from '../../models/pokemon.model';
import { DamageCalcService, damageRoll } from '../../services/damage-calc.service';
import { Slot } from '../battle-format';
import { freshSideConditions } from '../side-conditions';
import { L } from '../log-line';
import { BattleState } from './battle-state';
import { applyView, viewOf, ViewTracker } from './battle-view';
import { Perspective } from './perspective';
import { Scenario, ScenarioBuilder, ScriptedCommand, switchTo, useMove } from './testing';

/**
 * Engine scenarios for side / field conditions (Gen 8, L2 in
 * `docs/battle-logic-check.md` §4 "Hazard stacking" and "Screens"): entry
 * hazards hurting and poisoning switch-ins, Rapid Spin clearing its own side,
 * Defog clearing the field, and the screens' damage reduction. Expected
 * values come from the doc's fractions and `DamageCalcService`, never from
 * engine output.
 */

const calc = new DamageCalcService();
const move = (id: string): Move => MOVE_LIBRARY.find((m) => m.showdownId === id)!;
const atTheOpposite = (req: { slot: Slot }): Slot => ({ side: 'opponent', pos: req.slot.pos });
/** In doubles, one script entry answers both positions: only `pos` runs `cmd`, the other splashes. */
const only = (pos: 0 | 1, cmd: ScriptedCommand): ScriptedCommand =>
  (req) => (req.slot.pos === pos ? cmd(req) : useMove('splash')(req));
const P0: Slot = { side: 'player', pos: 0 };

/** One turn-order tie roll per action (singles: 2, doubles: 4). */
const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
/** One damaging hit: accuracy, no-crit (crit is 1/24) and the 0.93 damage roll. */
const hit = (): number[] => [0.5, 0.99, 0.5];
/** One damaging hit that crits (below 1/24) and the 0.93 damage roll. */
const critHit = (): number[] => [0.5, 0.01, 0.5];

const playerMon = (scenario: Scenario, idx: number): BattlePokemon => scenario.state.playerTeam()[idx];
const foeMon = (scenario: Scenario, idx = 0): BattlePokemon => scenario.state.opponentTeam()[idx];

/** Damage the engine must have dealt for one scripted hit (roll value 0.5). */
function expectedDamage(
  attacker: BattlePokemon,
  defender: BattlePokemon,
  used: Move,
  mods: { crit?: boolean; screen?: number } = {},
): number {
  return calc.calculateDamage(attacker, defender, used, mods, damageRoll(() => 0.5));
}

describe('side conditions (Gen 8) - engine scenarios', () => {
  it('Stealth Rock hurts a x4-weak switch-in for half its max HP', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          { dexId: 9, moves: ['splash', 'tackle'] },
          { dexId: 6, moves: ['tackle'] }, // Fire/Flying: Rock x4
        ],
        script: [useMove('splash'), switchTo(1), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['stealthrock', 'splash'], maxHp: 10 }],
        script: [useMove('stealthrock'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    const charizard = playerMon(scenario, 1);
    expect(scenario.state.conditionsOf('player').stealthRock).toBe(true);
    expect(charizard.currentHp).toBe(charizard.maxHp - Math.floor(charizard.maxHp / 2));
    expect(scenario.logKeys).toContain('battle.log.hazard.stealthRock');
  });

  it('Spikes stack to three layers, hurt grounded switch-ins by 1/4 and let Flying types pass', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          { dexId: 6, moves: ['splash', 'tackle'] }, // Flying: never hurt by Spikes
          { dexId: 68, moves: ['tackle'] }, // grounded
        ],
        script: [
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
          switchTo(1), // Machamp enters: 1/4 of max HP
          switchTo(0), // Charizard re-enters: flying, nothing
          useMove('tackle'),
        ],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['spikes', 'splash'], maxHp: 10 }],
        script: [
          useMove('spikes'),
          useMove('spikes'),
          useMove('spikes'),
          useMove('spikes'), // already three layers: fails
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
        ],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    expect(scenario.state.conditionsOf('player').spikes).toBe(3);
    const machamp = playerMon(scenario, 1);
    const charizard = playerMon(scenario, 0);
    expect(machamp.currentHp).toBe(machamp.maxHp - Math.floor(machamp.maxHp / 4));
    expect(charizard.currentHp).toBe(charizard.maxHp); // Flying: no Spikes damage
    expect(scenario.logKeys.filter((k) => k === 'battle.log.hazard.spikes')).toEqual([
      'battle.log.hazard.spikes',
    ]);
    expect(scenario.logKeys).toContain('battle.log.failed'); // the 4th Spikes
  });

  it('Toxic Spikes poison with one layer and badly poison with two', async () => {
    const one = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          { dexId: 68, moves: ['splash', 'tackle'] },
          { dexId: 9, moves: ['tackle'] },
        ],
        script: [useMove('splash'), switchTo(1), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['toxicspikes', 'splash'], maxHp: 10 }],
        script: [useMove('toxicspikes'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    await expectAsync(one.run()).toBeResolvedTo('win');
    one.assertRngExhausted();
    expect(playerMon(one, 1).status.major).toBe('psn');
    expect(one.logKeys).toContain('battle.log.status.inflict.psn');

    const two = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          { dexId: 68, moves: ['splash', 'tackle'] },
          { dexId: 9, moves: ['tackle'] },
        ],
        script: [useMove('splash'), useMove('splash'), switchTo(1), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['toxicspikes', 'splash'], maxHp: 10 }],
        script: [useMove('toxicspikes'), useMove('toxicspikes'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    await expectAsync(two.run()).toBeResolvedTo('win');
    two.assertRngExhausted();
    expect(playerMon(two, 1).status.major).toBe('tox');
    expect(two.logKeys).toContain('battle.log.status.inflict.tox');
    expect(two.logKeys).not.toContain('battle.log.status.inflict.psn');
  });

  it('a grounded Poison-type absorbs Toxic Spikes; Steel-types are immune', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          { dexId: 68, moves: ['splash', 'tackle'] },
          { dexId: 9, moves: ['tackle'] },
          { dexId: 208, moves: ['tackle'] }, // Steel/Ground: immune
          { dexId: 88, moves: ['tackle'] }, // Poison: absorbs
        ],
        script: [
          useMove('splash'),
          useMove('splash'),
          switchTo(2), // Steelix enters: nothing happens
          switchTo(3), // Grimer soaks both layers up
          switchTo(1), // after the absorption nobody is poisoned
          useMove('tackle'),
        ],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['toxicspikes', 'splash'], maxHp: 10 }],
        script: [
          useMove('toxicspikes'),
          useMove('toxicspikes'),
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
          useMove('splash'),
        ],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    expect(scenario.state.conditionsOf('player').toxicSpikes).toBe(0);
    expect(playerMon(scenario, 2).status.major).toBeNull(); // Steel: immune
    expect(playerMon(scenario, 3).status.major).toBeNull(); // Grimer: absorbs, is not poisoned
    expect(playerMon(scenario, 1).status.major).toBeNull(); // enters after the absorption
    expect(scenario.logKeys).toContain('battle.log.hazard.toxicSpikesAbsorb');
    expect(scenario.logKeys).not.toContain('battle.log.status.inflict.psn');
    expect(scenario.logKeys).not.toContain('battle.log.status.inflict.tox');
  });

  it('Rapid Spin (Gen 8): power 50, +1 Speed and its own side cleared on a hit', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...hit(), 0.5) // + the Speed self-boost roll
      .player({
        mons: [{ dexId: 68, moves: ['splash', 'rapidspin'] }],
        script: [useMove('splash'), useMove('splash'), useMove('rapidspin')],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['stealthrock', 'spikes', 'splash'], maxHp: 10 }],
        script: [useMove('stealthrock'), useMove('spikes'), useMove('splash')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    // The spin's damage: power 50 from the Gen 8 dex, the 0.93 roll - enough for 10 HP.
    expect(
      expectedDamage(playerMon(scenario, 0), foeMon(scenario), move('rapidspin')),
    ).toBeGreaterThan(foeMon(scenario).maxHp);
    expect(scenario.state.conditionsOf('player')).toEqual(freshSideConditions());
    expect(playerMon(scenario, 0).boosts.spe).toBe(1);
    expect(scenario.logKeys).toContain('battle.log.hazard.spin');
  });

  it('Rapid Spin against a Ghost fails: no clear, no boost, hazards stay', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(),
        ...ties(),
        ...ties(2).concat([0.5, 0.5]), // the spin whiffs on the Ghost: no crit roll
        ...ties().concat(hit(), [0.5]), // Shadow Ball + its 20% secondary roll
      )
      .player({
        mons: [{ dexId: 9, moves: ['splash', 'rapidspin'], maxHp: 10 }],
        script: [useMove('splash'), useMove('splash'), useMove('rapidspin'), useMove('splash')],
      })
      .opponent({
        mons: [{ dexId: 94, moves: ['stealthrock', 'spikes', 'splash', 'shadowball'] }],
        script: [useMove('stealthrock'), useMove('spikes'), useMove('splash'), useMove('shadowball')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    const conditions = scenario.state.conditionsOf('player');
    expect(conditions.stealthRock).toBe(true); // nothing was cleared
    expect(conditions.spikes).toBe(1);
    expect(playerMon(scenario, 0).boosts.spe).toBe(0);
    expect(scenario.logKeys).not.toContain('battle.log.hazard.spin');
    expect(scenario.logKeys).toContain('battle.log.noEffect'); // Normal vs Ghost
  });

  it('Defog clears the hazards on both sides and the target side screens only', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties().concat([0.5]), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 9, moves: ['stealthrock', 'reflect', 'defog', 'tackle'] }],
        script: [
          useMove('stealthrock'), // lands on the foe's side
          useMove('reflect'), // protects the player's side - Defog keeps it
          useMove('defog'),
          useMove('tackle'),
        ],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['spikes', 'reflect', 'splash'], maxHp: 10 }],
        script: [
          useMove('spikes'), // lands on the player's side
          useMove('reflect'), // protects the foe's side - Defog takes it down
          useMove('splash'),
          useMove('splash'),
        ],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    expect(scenario.state.conditionsOf('opponent')).toEqual(freshSideConditions());
    // The player's own screen survives Defog (set in turn 2; two round ticks since).
    expect(scenario.state.conditionsOf('player').reflect).toBe(3);
    expect(scenario.logKeys).toContain('battle.log.hazard.defog');
  });

  it('Reflect halves physical damage in singles and cannot be stacked', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties().concat(hit()), ...ties().concat(hit()), ...ties().concat(hit()))
      .player({
        mons: [{ dexId: 9, moves: ['reflect', 'splash', 'tackle'], maxHp: 1000 }],
        script: [useMove('reflect'), useMove('splash'), useMove('reflect'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'], maxHp: 10 }],
        script: [useMove('splash'), useMove('tackle'), useMove('tackle'), useMove('splash')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    const expected = expectedDamage(foeMon(scenario), playerMon(scenario, 0), move('tackle'), {
      screen: 0.5,
    });
    expect(playerMon(scenario, 0).currentHp).toBe(1000 - 2 * expected);
    // 5 turns from turn 1; three round ticks (the 4th round ends the battle first).
    expect(scenario.state.conditionsOf('player').reflect).toBe(2);
    expect(scenario.logKeys).toContain('battle.log.failed'); // the second Reflect
  });

  it('without a screen the same tackle hits twice as hard', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties().concat(hit()), ...ties(), ...ties().concat(hit()))
      .player({
        mons: [{ dexId: 9, moves: ['splash', 'tackle'], maxHp: 1000 }],
        script: [useMove('splash'), useMove('splash'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'], maxHp: 10 }],
        script: [useMove('tackle'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    const expected = expectedDamage(foeMon(scenario), playerMon(scenario, 0), move('tackle'));
    expect(playerMon(scenario, 0).currentHp).toBe(1000 - expected);
    expect(scenario.state.conditionsOf('player').reflect).toBe(0);
  });

  it('a critical hit ignores Reflect', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties().concat(critHit()), ...ties().concat(hit()))
      .player({
        mons: [{ dexId: 6, moves: ['reflect', 'splash', 'tackle'], maxHp: 1000 }],
        script: [useMove('reflect'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'], maxHp: 10 }],
        script: [useMove('tackle'), useMove('splash')],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    // Charizard (faster) set Reflect before the tackle - the scripted crit ignores it.
    expect(scenario.state.conditionsOf('player').reflect).toBe(4);
    const expected = expectedDamage(foeMon(scenario), playerMon(scenario, 0), move('tackle'), {
      crit: true,
    });
    expect(playerMon(scenario, 0).currentHp).toBe(1000 - expected);
    expect(scenario.logKeys).toContain('battle.log.crit');
  });

  it('Light Screen curbs special damage by 2732/4096 in doubles', async () => {
    const scenario = new ScenarioBuilder()
      .doubles()
      .rng(...ties(4), ...ties(4).concat(hit()), ...ties(4).concat(hit(), hit()))
      .player({
        mons: [
          { dexId: 9, moves: ['lightscreen', 'splash', 'tackle'], maxHp: 1000 },
          { dexId: 68, moves: ['splash', 'tackle'], maxHp: 1000 },
        ],
        script: [
          only(0, useMove('lightscreen')), // p0 sets it, p1 splashes
          useMove('splash'),
          useMove('tackle', atTheOpposite), // both KO their 10 HP opposite number
        ],
      })
      .opponent({
        mons: [
          { dexId: 68, moves: ['watergun', 'splash'], maxHp: 10 },
          { dexId: 68, moves: ['splash'], maxHp: 10 },
        ],
        script: [
          useMove('splash'),
          only(0, useMove('watergun', P0)), // o0 shoots p0, o1 splashes
          useMove('splash'),
        ],
      })
      .calc(calc)
      .build();

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();

    const expected = expectedDamage(foeMon(scenario, 0), playerMon(scenario, 0), move('watergun'), {
      screen: 2732 / 4096,
    });
    expect(playerMon(scenario, 0).currentHp).toBe(1000 - expected);
    expect(scenario.state.conditionsOf('player').lightScreen).toBe(3);
  });
});

describe('side conditions - the multiplayer view', () => {
  const conditionsWith = (patch: Partial<ReturnType<typeof freshSideConditions>>) => ({
    ...freshSideConditions(),
    ...patch,
  });

  it('viewOf carries both sides conditions and applyView mirrors them back', () => {
    const host = new BattleState(calc);
    host.addHazard('player', 'spikes');
    host.addHazard('player', 'toxicspikes');
    host.addHazard('opponent', 'stealthrock');
    host.setScreen('opponent', 'reflect');

    const view = viewOf(host);
    expect(view.playerConditions).toEqual(conditionsWith({ spikes: 1, toxicSpikes: 1 }));
    expect(view.opponentConditions).toEqual(conditionsWith({ stealthRock: true, reflect: 5 }));

    const guest = new BattleState(calc);
    applyView(guest, {
      playerConditions: view.playerConditions,
      opponentConditions: view.opponentConditions,
    });
    expect(guest.conditionsOf('player').toxicSpikes).toBe(1);
    expect(guest.conditionsOf('opponent').reflect).toBe(5);
  });

  it('the ViewTracker diff carries the side conditions', () => {
    const state = new BattleState(calc);
    const tracker = new ViewTracker(state);
    expect(tracker.diff()!.playerConditions).toEqual(freshSideConditions());

    state.addHazard('player', 'stealthrock');
    const patch = tracker.diff()!;
    expect(patch.playerConditions!.stealthRock).toBe(true);
    expect(patch.opponentConditions).toBeUndefined(); // unchanged: not resent

    expect(tracker.diff()).toBeUndefined(); // nothing new since the last diff
  });

  it('a guest on the opponent side sees the conditions mirrored', () => {
    const guest = new Perspective('opponent', () => 'Host');
    const patch = guest.view({
      playerConditions: conditionsWith({ spikes: 2 }),
      opponentConditions: conditionsWith({ stealthRock: true }),
    });
    expect(patch.playerConditions).toEqual(conditionsWith({ stealthRock: true }));
    expect(patch.opponentConditions).toEqual(conditionsWith({ spikes: 2 }));
  });

  it('the log lines with a team name are told from the other side', () => {
    const guest = new Perspective('opponent', () => 'Host');
    const line = guest.line(
      L('battle.log.screen.start', {
        screen: L('battle.screenName.reflect'),
        team: L('battle.log.teamPlayer'),
      }),
    );
    expect(line).toEqual(
      L('battle.log.screen.start', {
        screen: L('battle.screenName.reflect'),
        team: L('battle.log.teamOpponent'),
      }),
    );
  });
});
