import { damageRoll, DamageCalcService } from '../../../services/damage-calc.service';
import { ScenarioBuilder, switchTo, useMove } from '../testing';
import { STRUGGLE_MOVE } from '../controller';

/**
 * S5 - Choice items (docs/battle-logic-check.md §4): the holder locks into
 * the first move it uses, the lock ends when it leaves the field, a
 * Baton Pass receiver is never locked, a lock into a 0-PP move leaves only
 * Struggle, Encore and a Choice lock pointing at the same move agree, and
 * Choice Scarf's x1.5 Speed flips the turn order. Expected values follow
 * Bulbapedia / @pkmn/sim Gen 8, never the engine's own output:
 * - Choice Band / Specs: x1.5 Attack / Sp.Atk, locked until the holder
 *   switches out (Bulbapedia, Choice items);
 * - Choice Scarf: x1.5 Speed (item-effects `speedMult`), same lock;
 * - a locked Pokemon with no usable move (0 PP) is offered only Struggle
 *   (Gen 4+; @pkmn/sim's request flow);
 * - Struggle's recoil is 1/4 of MAX HP (Gen 5+, @pkmn/sim battle-actions:
 *   `Math.round(baseMaxhp / 4)`), not of the damage dealt;
 * - Encore forces the target's last used move; when the Choice lock points
 *   at that same move, both restrictions agree on it.
 *
 * rng: one speed-tie draw per action and turn; a connecting Tackle draws
 * accuracy, crit, damage roll; Encore connects as a status move: accuracy
 * plus one damage-roll artifact; switching, splash and Baton Pass draw
 * nothing.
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
  mods: Parameters<DamageCalcService['calculateDamage']>[3] = {},
): number => calc.calculateDamage(attacker, defender, used, mods, damageRoll(() => 0.5));

describe('S5 Choice items (Gen 8 scenarios)', () => {
  it('the holder locks into the first move it uses', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), ...hit())
      .player({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'], item: 'choiceband' }],
        script: [useMove('tackle'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const banded = expected(
      scenario.state.playerTeam()[0],
      foe,
      scenario.state.playerMovesets()[0][0],
      { atkStatMult: 1.5 }, // Choice Band: x1.5 Attack on physical moves
    );
    scenario.state.patchParty('opponent', 0, { currentHp: 2 * banded }); // the second Tackle KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // the lock was set with the first Tackle and never released
    expect(scenario.state.choiceLocks()['player:0']).toBe('tackle');
    // the turn-2 request offered only Tackle: splash carried the Choice lock
    const t2 = scenario.sides.player.requests[1][0].moves;
    expect(t2.find((o) => o.move.showdownId === 'tackle')?.locked).toBeNull();
    expect(t2.find((o) => o.move.showdownId === 'splash')?.locked).toBeTruthy();
  });

  it('switching out ends the lock: the move set is free when it returns', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), ...ties(), ...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          { dexId: 68, moves: ['tackle', 'splash'], item: 'choiceband' },
          { dexId: 143, moves: ['tackle', 'splash'] },
        ],
        script: [useMove('tackle'), switchTo(1), switchTo(0), useMove('splash'), switchTo(1), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const banded = expected(
      scenario.state.playerTeam()[0],
      foe,
      scenario.state.playerMovesets()[0][0],
      { atkStatMult: 1.5 },
    );
    const reserveTackle = expected(
      scenario.state.playerTeam()[1],
      foe,
      scenario.state.playerMovesets()[1][0],
    );
    scenario.state.patchParty('opponent', 0, { currentHp: banded + reserveTackle }); // t1 + t6 Tackle

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // the turn-2 request (made before the switch): splash still locked
    expect(scenario.sides.player.requests[1][0].moves.find((o) => o.move.showdownId === 'splash')?.locked).toBeTruthy();
    // back on the field at t4: no lock left, every move was offered free
    const t4 = scenario.sides.player.requests[3][0].moves;
    expect(t4.every((o) => o.locked === null)).toBeTrue();
    // the splash was usable (and used); the re-lock it should have caused is
    // a known engine bug - see the pending below
    expect(scenario.logKeys).toContain('battle.log.noEffect');
  });

  it('a Baton Pass receiver is never locked', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...ties(), ...ties(), ...hit())
      .player({
        mons: [
          { dexId: 68, moves: ['batonpass', 'tackle', 'splash'], item: 'choiceband' },
          { dexId: 143, moves: ['tackle', 'splash'] },
        ],
        script: [useMove('batonpass'), useMove('splash'), useMove('tackle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const tackle = expected(
      scenario.state.playerTeam()[1],
      foe,
      scenario.state.playerMovesets()[1][0],
    );
    scenario.state.patchParty('opponent', 0, { currentHp: tackle }); // the receiver's Tackle KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // no lock anywhere: the passer left before attacking, the receiver is free
    expect(Object.keys(scenario.state.choiceLocks()).length).toBe(0);
    expect(scenario.sides.player.requests[1][0].moves.every((o) => o.locked === null)).toBeTrue();
  });

  it('locked into a 0-PP move: only Struggle is offered (and its recoil is 1/4 max HP)', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...ties(), 0.5, ...hit()) // t2 adds Struggle's randomNormal pick
      .player({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'], item: 'choiceband' }],
        script: [useMove('tackle'), useMove('struggle')],
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }] })
      .calc(calc)
      .build();
    const player = scenario.state.playerTeam()[0];
    const foe = scenario.state.opponentTeam()[0];
    const banded = expected(player, foe, scenario.state.playerMovesets()[0][0], { atkStatMult: 1.5 });
    const struggle = expected(player, foe, STRUGGLE_MOVE, { atkStatMult: 1.5 });
    scenario.state.patchParty('opponent', 0, { currentHp: banded + struggle }); // the Struggle KOs
    scenario.state.movePp.set({ '0:tackle': 1 }); // one Tackle left, then only Struggle

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    // the turn-2 request: Tackle is out of PP, splash is Choice-locked -> Struggle only
    const t2 = scenario.sides.player.requests[1][0].moves;
    expect(t2.length).toBe(1);
    expect(t2[0].move.showdownId).toBe('struggle');
    expect(t2[0].pp).toBeNull();
    expect(t2[0].locked).toBeNull();
    // Struggle recoil: 1/4 of MAX HP (Gen 5+, @pkmn/sim Math.round(baseMaxhp / 4))
    expect(scenario.state.playerTeam()[0].currentHp).toBe(player.maxHp - Math.round(player.maxHp / 4));
  });

  it('Encore and a Choice lock pointing at the same move agree', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(
        ...ties(), ...hit(), // t1: Tackle (sets the Choice lock)
        ...ties(), ...hit(), ...statusHit(), // t2: Tackle again, then the foe's Encore connects
        ...ties(), ...hit(), // t3: Tackle - still the one allowed move - KOs
      )
      .player({
        mons: [{ dexId: 68, moves: ['tackle', 'splash'], item: 'choiceband' }],
        script: [useMove('tackle'), useMove('tackle'), useMove('tackle')],
      })
      .opponent({
        mons: [{ dexId: 143, moves: ['encore', 'splash'] }],
        script: [useMove('splash'), useMove('encore'), useMove('splash')],
      })
      .calc(calc)
      .build();
    const foe = scenario.state.opponentTeam()[0];
    const banded = expected(
      scenario.state.playerTeam()[0],
      foe,
      scenario.state.playerMovesets()[0][0],
      { atkStatMult: 1.5 },
    );
    scenario.state.patchParty('opponent', 0, { currentHp: 3 * banded }); // the third Tackle KOs

    await expectAsync(scenario.run()).toBeResolvedTo('win');
    scenario.assertRngExhausted();
    expect(scenario.logKeys).toContain('battle.log.encoreStart');
    // the turn-3 request: Encore forces the same Tackle the Choice lock does
    const t3 = scenario.sides.player.requests[2][0].moves;
    expect(t3.find((o) => o.move.showdownId === 'tackle')?.locked).toBeNull();
    expect(t3.find((o) => o.move.showdownId === 'splash')?.locked).toBeTruthy();
  });

  it('Choice Scarf x1.5 Speed flips the turn order', async () => {
    // Machamp (146 base-stat Speed at level 100) vs Dragonite (195): the
    // scarf puts Machamp ahead (219 > 195); without it, Dragonite moves first.
    const record = (scenario: ReturnType<ScenarioBuilder['build']>): string[] => {
      const order: string[] = [];
      const engine = scenario.engine.resolver;
      const original = engine.performMove.bind(engine);
      spyOn(engine, 'performMove').and.callFake(async (move, user, target) => {
        order.push(`${user.side === 'player' ? 'p' : 'o'}${user.pos}:${move.showdownId}`);
        await original(move, user, target);
      });
      return order;
    };

    const scarf = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit())
      .player({ mons: [{ dexId: 68, moves: ['tackle'], item: 'choicescarf' }], script: [useMove('tackle')] })
      .opponent({ mons: [{ dexId: 149, moves: ['tackle'] }] })
      .calc(calc)
      .build();
    const dragonite = scarf.state.opponentTeam()[0];
    scarf.state.patchParty('opponent', 0, {
      currentHp: expected(scarf.state.playerTeam()[0], dragonite, scarf.state.playerMovesets()[0][0]),
    });
    const scarfOrder = record(scarf);
    await expectAsync(scarf.run()).toBeResolvedTo('win');
    scarf.assertRngExhausted();
    expect(scarfOrder).toEqual(['p0:tackle']); // Machamp struck first: Dragonite never acted

    const plain = new ScenarioBuilder()
      .singles()
      .rng(...ties(), ...hit(), ...hit())
      .player({ mons: [{ dexId: 68, moves: ['tackle'] }], script: [useMove('tackle')] })
      .opponent({ mons: [{ dexId: 149, moves: ['tackle'] }] })
      .calc(calc)
      .build();
    const plainFoe = plain.state.opponentTeam()[0];
    plain.state.patchParty('opponent', 0, {
      currentHp: expected(plain.state.playerTeam()[0], plainFoe, plain.state.playerMovesets()[0][0]),
    });
    const plainOrder = record(plain);
    await expectAsync(plain.run()).toBeResolvedTo('win');
    plain.assertRngExhausted();
    expect(plainOrder).toEqual(['o0:tackle', 'p0:tackle']); // without the scarf Dragonite led
  });
});

describe('known bugs (W4-C report)', () => {
  it('self moves do not set the Choice lock', () => {
    // @pkmn/sim's Choice items add the `choicelock` volatile in
    // onModifyMove, which fires for EVERY move the holder uses - Splash or
    // Substitute included - and record that move's id; the next request
    // then offers only it (conditions.js `choicelock`). Our engine sets the
    // lock only in the attacking MoveResolver path, so a Choice Band holder
    // that uses Splash after switching out and back in stays unlocked.
    // Repro: Choice Band Machamp [tackle, splash]: t1 Tackle (locked),
    // t2 switch out, t3 switch back in, t4 Splash - the reference locks the
    // holder into Splash from then on; the engine offers the full move set
    // again on turn 5.
    pending('engine bug: only attacking moves set the Choice lock; self moves should lock too');
  });
});
