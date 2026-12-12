import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { ScenarioBuilder, switchTo, useMove } from '../testing';
import { MOVE_LIBRARY } from '../../../models/move.model';
import { isValidCommand, type Command, type CommandRequest } from '../controller';

/**
 * S6 - Encore (docs/battle-logic-check.md §4): it fails on a target that
 * hasn't moved or is already encored, the lock shows in the request (and
 * isValidCommand rejects the other moves), switching out ends it, and it
 * lasts exactly three rounds when the encorer is slower than its target.
 * Expected values follow Bulbapedia / @pkmn/sim Gen 8, never the engine:
 * - Encore fails if the target has not yet moved this battle or is already
 *   under Encore (@pkmn/sim encore onStart / our canEncore rule);
 * - a slower encorer locks the target for two further rounds (sim duration
 *   3, no duration++ because the target already moved);
 * - switching out ends the effect (Bulbapedia, Encore).
 *
 * rng: one speed-tie draw per action and turn; a connecting Tackle draws
 * accuracy, crit, damage roll; Encore connects as a status move: accuracy
 * plus one damage-roll artifact; its failures draw nothing.
 */

const calc = new DamageCalcService();

const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);
const hit = (): number[] => [0.5, 0.99, 0.5];
/** A connecting status move (Encore): accuracy plus the damage-roll artifact. */
const statusHit = (): number[] => [0.5, 0.5];

const expected = (
  attacker: Parameters<DamageCalcService['calculateDamage']>[0],
  defender: Parameters<DamageCalcService['calculateDamage']>[1],
  used: Parameters<DamageCalcService['calculateDamage']>[2],
): number => calc.calculateDamage(attacker, defender, used, {}, damageRoll(() => 0.5));

/** The pure rule check on one request: is `moveId` a legal answer right now? */
const mayUse = (req: CommandRequest, moveId: string, field: Parameters<typeof isValidCommand>[2]): boolean =>
  isValidCommand(
    req,
    {
      kind: 'move',
      move: MOVE_LIBRARY.find((m) => m.showdownId === moveId)!,
      target: null,
    } as Command,
    field,
  );

describe('S6 Encore (Gen 8 scenarios)', () => {
  it('fails on a target that has not moved or is already encored; the lock rules the request', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...hit(), // t1: the faster Whimsicott's Encore fails (no draws), then Tackle
        ...ties(), ...statusHit(), ...hit(), // t2: Encore connects and starts
        ...ties(), ...hit(), // t3: the second Encore fails (already encored), Tackle KOs
      )
      .player({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'] }],
        script: [useMove('tackle'), useMove('tackle'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 547, moves: ['encore', 'splash'] }], // Whimsicott: 268 Speed beats Machamp's 146
        script: [useMove('encore'), useMove('encore'), useMove('encore')],
      })
      .calc(calc)
      .build();
    const tackle = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: 3 * tackle });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // both failed Encores logged, the middle one started
    expect(scenario.logKeys.filter((k) => k === 'battle.log.failed').length).toBe(2);
    expect(scenario.logKeys.filter((k) => k === 'battle.log.encoreStart').length).toBe(1);
    // the turn-3 request: the Encore from t2 locks splash out
    const t3 = scenario.sides.player.requests[2][0];
    expect(t3.moves.find((o) => o.move.showdownId === 'splash')?.locked).toBeTruthy();
    expect(t3.moves.find((o) => o.move.showdownId === 'tackle')?.locked).toBeNull();
    // the pure command check agrees: only the encored move is a legal answer
    expect(mayUse(t3, 'tackle', scenario.state.field())).toBeTrue();
    expect(mayUse(t3, 'splash', scenario.state.field())).toBeFalse();
  });

  it('a slower Encore locks the target for two further rounds, then lifts', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...hit(), ...statusHit(), // t1: Tackle first, then the slow Snorlax's Encore starts
        ...ties(), ...hit(), // t2: forced Tackle (round 1 of the lock)
        ...ties(), ...hit(), // t3: forced Tackle (round 2 of the lock)
        ...ties(), // t4: the lock has lifted - Splash is free again
        ...ties(), ...hit(), // t5: Tackle KOs
      )
      .player({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'] }],
        script: [useMove('tackle'), useMove('tackle'), useMove('tackle'), useMove('splash'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['encore', 'splash'] }], // Snorlax: 30 Speed, slower than Machamp
        script: [useMove('encore'), useMove('splash'), useMove('splash'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const tackle = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: 4 * tackle }); // t1, t2, t3, t5

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys.filter((k) => k === 'battle.log.encoreStart').length).toBe(1);
    expect(scenario.logKeys).toContain('battle.log.encoreEnd');
    // rounds 1 and 2 of the lock: only Tackle is offered
    expect(scenario.sides.player.requests[1][0].moves.find((o) => o.move.showdownId === 'splash')?.locked).toBeTruthy();
    expect(scenario.sides.player.requests[2][0].moves.find((o) => o.move.showdownId === 'splash')?.locked).toBeTruthy();
    // round 3: free again (the t4 splash ran without a lock)
    const t4 = scenario.sides.player.requests[3][0].moves;
    expect(t4.every((o) => o.locked === null)).toBeTrue();
    expect(mayUse(scenario.sides.player.requests[3][0], 'splash', scenario.state.field())).toBeTrue();
  });

  it('switching out ends the Encore', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...hit(), ...statusHit(), // t1: Tackle, then Encore starts
        ...ties(), // t2: the encored Machamp switches out instead
        ...ties(), ...hit(), // t3: the reserve is free to act
        ...ties(), ...hit(), // t4: the reserve's Tackle KOs
      )
      .player({
        mons: [
          { dexId: 68, moves: ['tackle', 'splash'] },
          { dexId: 143, moves: ['tackle', 'splash'] },
        ],
        script: [useMove('tackle'), switchTo(1), useMove('tackle'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['encore', 'splash'] }],
        script: [useMove('encore'), useMove('splash'), useMove('splash'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const machampTackle = expected(scenario.state.playerTeam()[0], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[0][0]);
    const snorlaxTackle = expected(scenario.state.playerTeam()[1], scenario.state.opponentTeam()[0], scenario.state.playerMovesets()[1][0]);
    scenario.state.patchParty('opponent', 0, { currentHp: machampTackle + 2 * snorlaxTackle });

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys.filter((k) => k === 'battle.log.encoreStart').length).toBe(1);
    // the reserve took over with no lock: every move was offered free
    const t3 = scenario.sides.player.requests[2][0].moves;
    expect(t3.every((o) => o.locked === null)).toBeTrue();
  });
});

describe('known bugs (W4-C report)', () => {
  it('a faster Encore neither overrides the set turn nor earns the extra round', () => {
    // @pkmn/sim's encore onStart bumps the duration when the target has not
    // moved yet (`if (!this.queue.willMove(target)) this.effectState.duration++`),
    // and its onOverrideAction forces the encored move for the very turn the
    // Encore lands in. Our engine only filters later requests: a Whimsicott
    // (268 Speed) encoring Machamp (146) before it acts locks only the two
    // FOLLOWING rounds and lets the target's already-chosen different move
    // run in the set turn; the reference overrides it to the encored move
    // and locks three further rounds (set-turn use + two more, verified
    // live against @pkmn/sim Gen 8 for the W4-C report).
    pending('engine bug: a faster Encore misses the same-turn override and the duration bump');
  });

  it('Encore does not end early when the encored move runs out of PP', () => {
    // @pkmn/sim ends the encore in onResidual as soon as the locked move's
    // PP reaches 0 (`if (!moveSlot || moveSlot.pp <= 0) removeVolatile`).
    // Our engine keeps the lock: a Machamp encored into a 0-PP Tackle is
    // offered only Struggle on the next request (splash stays
    // 'battle.lock.encore'-locked although the reference frees it).
    // Repro: Machamp [tackle, splash] with movePp { '0:tackle': 1 },
    // slow Snorlax Encore on turn 2 - the reference frees Machamp for
    // turn 3; the engine offers Struggle only.
    pending('engine bug: Encore keeps locking a move that has run out of PP');
  });
});
