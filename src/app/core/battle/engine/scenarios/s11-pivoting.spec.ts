import { Slot } from '../../battle-format';
import { Scenario, ScenarioBuilder, ScriptedCommand, switchTo, useMove } from '../testing';

/**
 * S11 - pivoting and Pursuit (docs/battle-logic-check.md §4): U-turn / Volt
 * Switch switch their user out after the hit (never after a move that landed
 * nowhere, and a hit on a Substitute still counts), and Pursuit hits a
 * switching target at double power BEFORE it leaves. Expected values follow
 * Bulbapedia / @pkmn/sim's last Pursuit rules (Gen 7) and Gen 8 for the
 * pivots - never the engine's own output:
 * - U-turn / Volt Switch: the user is recalled once the move hits and its
 *   owner sends a reserve into the same position; the sent-in Pokémon is on
 *   the field for the rest of the turn, so a slower foe hits it, not the
 *   pivot. A miss, an immunity or a target that isn't there (mid Fly / Dig /
 *   Dive) leaves the user where it is; hitting a Substitute still switches.
 * - Pursuit: against a commanded switch it hits at double base power before
 *   the switch. A pivot happens after its own move, so a Pursuit does NOT
 *   chase it - order decides: a faster pivot leaves before the Pursuit lands
 *   (which then hits the Pokémon that came in, at normal power).
 *
 * rng: every case runs on a seed - the assertions are structural (who is on
 * the field, who lost HP, which lines were logged), and the Pursuit case
 * compares two runs of the same seed, so no roll is pinned by hand.
 */

const P0: Slot = { side: 'player', pos: 0 };
const O0: Slot = { side: 'opponent', pos: 0 };

/**
 * Answers turn 2 by forfeiting, which ends `run()` without another action:
 * the state and the log then show exactly what turn 1 left behind. The script
 * array is pushed after `build()` - the builder keeps it by reference - so the
 * forfeit can see the finished scenario.
 */
function stopAfterTurnOne(scenario: () => Scenario): ScriptedCommand {
  return (req) => {
    scenario().engine.forfeit('player');
    return useMove('splash')(req);
  };
}

/** Builds a scenario whose script is `[turn 1, forfeit]`, then runs it. */
async function playOneTurn(
  first: ScriptedCommand,
  build: (script: ScriptedCommand[]) => Scenario,
): Promise<Scenario> {
  const script: ScriptedCommand[] = [];
  const scenario = build(script);
  script.push(first, stopAfterTurnOne(() => scenario));
  await scenario.run();
  return scenario;
}

describe('S11 pivoting and Pursuit (Gen 8 scenarios)', () => {
  it('U-turn switches the user out after the hit; the slower foe hits the newcomer', async () => {
    const scenario = await playOneTurn(useMove('uturn'), (script) =>
      new ScenarioBuilder()
        .singles()
        .seed('s11-uturn-hit')
        .player({
          // Scizor (65 Spe) strikes first, then leaves; Snorlax (30 Spe) takes the Tackle.
          mons: [
            { dexId: 212, moves: ['uturn', 'splash'] },
            { dexId: 143, moves: ['tackle', 'splash'] },
          ],
          script,
        })
        .opponent({ mons: [{ dexId: 143, moves: ['tackle', 'splash'] }], script: [useMove('tackle')] })
        .build(),
    );

    const s = scenario.state;
    expect(s.activePlayer()).toEqual([1]); // the reserve took the position over
    expect(s.playerTeam()[0].currentHp).toBe(s.playerTeam()[0].maxHp); // the pivot itself was not hit
    expect(s.playerTeam()[1].currentHp).toBeLessThan(s.playerTeam()[1].maxHp); // the newcomer was
    expect(s.opponentTeam()[0].currentHp).toBeLessThan(s.opponentTeam()[0].maxHp); // U-turn connected
    expect(scenario.logKeys).toContain('battle.log.recall');
    expect(scenario.sides.player.picks).toEqual([{ kind: 'pivot', slot: P0, options: [1] }]);
  });

  it('Volt Switch does not switch out against a Ground type (no damage, no pivot)', async () => {
    const scenario = await playOneTurn(useMove('voltswitch'), (script) =>
      new ScenarioBuilder()
        .singles()
        .seed('s11-voltswitch-immune')
        .player({
          // Magnemite (45 Spe) into Onix (Rock/Ground): Electric does nothing.
          mons: [
            { dexId: 81, moves: ['voltswitch', 'splash'] },
            { dexId: 212, moves: ['tackle', 'splash'] },
          ],
          script,
        })
        .opponent({ mons: [{ dexId: 95, moves: ['splash'] }], script: [useMove('splash')] })
        .build(),
    );

    const s = scenario.state;
    expect(s.activePlayer()).toEqual([0]); // still out
    expect(scenario.sides.player.picks).toEqual([]); // nobody was asked for a reserve
    expect(scenario.logKeys).not.toContain('battle.log.recall');
    expect(s.opponentTeam()[0].currentHp).toBe(s.opponentTeam()[0].maxHp);
  });

  it('U-turn does not switch out when the target is not there (mid Fly)', async () => {
    const scenario = await playOneTurn(useMove('uturn'), (script) =>
      new ScenarioBuilder()
        .singles()
        .seed('s11-uturn-vanished')
        .player({
          // Crobat (130 Spe) charges Fly first, so Scizor's U-turn finds nobody.
          mons: [
            { dexId: 212, moves: ['uturn', 'splash'] },
            { dexId: 143, moves: ['tackle', 'splash'] },
          ],
          script,
        })
        .opponent({ mons: [{ dexId: 169, moves: ['fly', 'splash'] }], script: [useMove('fly')] })
        .build(),
    );

    expect(scenario.state.activePlayer()).toEqual([0]);
    expect(scenario.sides.player.picks).toEqual([]);
    expect(scenario.logKeys).toContain('battle.log.notVisible');
    expect(scenario.logKeys).not.toContain('battle.log.recall');
  });

  it('U-turn still switches out after hitting a Substitute, and the doll keeps the damage', async () => {
    const script: ScriptedCommand[] = [];
    const scenario = new ScenarioBuilder()
      .singles()
      .seed('s11-uturn-substitute')
      .player({
        mons: [
          { dexId: 212, moves: ['uturn', 'splash'] },
          { dexId: 143, moves: ['tackle', 'splash'] },
        ],
        script,
      })
      .opponent({ mons: [{ dexId: 143, moves: ['splash'] }], script: [useMove('splash')] })
      .build();
    // A doll in front of the target: the U-turn hit lands on it, not on the Pokémon.
    const doll = 100;
    scenario.state.setSubstitute(O0, doll);
    script.push(useMove('uturn'), stopAfterTurnOne(() => scenario));

    await scenario.run();
    const s = scenario.state;
    expect(s.activePlayer()).toEqual([1]); // the hit on the doll still pivots
    expect(s.substituteOf(O0)).toBeLessThan(doll); // the doll took the damage
    expect(s.opponentTeam()[0].currentHp).toBe(s.opponentTeam()[0].maxHp);
    expect(scenario.logKeys).toContain('battle.log.recall');
  });

  it('Pursuit hits a switching target at double power before it leaves', async () => {
    const build = (script: ScriptedCommand[], fleeing: boolean) =>
      new ScenarioBuilder()
        .singles()
        .seed('s11-pursuit') // the same seed in both runs: identical rolls
        .player({ mons: [{ dexId: 197, moves: ['pursuit', 'splash'] }], script }) // Umbreon
        .opponent({
          mons: [
            // Gengar with roomy HP: the doubled chase must not knock it out
            { dexId: 94, moves: ['splash', 'tackle'], maxHp: 900 },
            { dexId: 143, moves: ['tackle', 'splash'] }, // Snorlax, the reserve
          ],
          script: [fleeing ? switchTo(1) : useMove('splash')],
        })
        .build();

    const chasing = await playOneTurn(useMove('pursuit'), (script) => build(script, true));
    const staying = await playOneTurn(useMove('pursuit'), (script) => build(script, false));

    const gengar = chasing.state.opponentTeam()[0];
    const chase = gengar.maxHp - gengar.currentHp;
    const plainGengar = staying.state.opponentTeam()[0];
    const plain = plainGengar.maxHp - plainGengar.currentHp;

    expect(plain).toBeGreaterThan(0); // the reference hit connected
    // Doubled base power (40 -> 80), same rolls: the damage chain floors at
    // each stage, so the doubled hit lands 0-2 points off the exact double.
    expect(chase).toBeGreaterThanOrEqual(2 * plain - 2);
    expect(chase).toBeLessThanOrEqual(2 * plain + 2);
    expect(chasing.state.activeOpponent()).toEqual([1]); // and the switch went through
    // the newcomer was never hit: the chase landed on the Pokémon that left
    expect(chasing.state.opponentTeam()[1].currentHp).toBe(chasing.state.opponentTeam()[1].maxHp);
    expect(staying.state.activeOpponent()).toEqual([0]);

    const keys = chasing.logKeys;
    expect(keys).toContain('battle.log.pursuit');
    expect(keys.indexOf('battle.log.pursuit')).toBeLessThan(keys.indexOf('battle.log.recall'));
  });

  it('Pursuit does not chase a pivot: a faster U-turn leaves before it lands', async () => {
    const scenario = await playOneTurn(useMove('pursuit'), (script) =>
      new ScenarioBuilder()
        .singles()
        .seed('s11-pursuit-uturn')
        .player({ mons: [{ dexId: 248, moves: ['pursuit', 'splash'] }], script })
        .opponent({
          // Scizor (65 Spe) beats Tyranitar (61 Spe) to the punch and pivots out.
          mons: [
            { dexId: 212, moves: ['uturn', 'splash'] },
            { dexId: 143, moves: ['tackle', 'splash'] },
          ],
          script: [useMove('uturn')],
        })
        .build(),
    );

    const s = scenario.state;
    expect(s.activeOpponent()).toEqual([1]); // the pivot happened
    expect(s.opponentTeam()[0].currentHp).toBe(s.opponentTeam()[0].maxHp); // no chase touched it
    expect(s.opponentTeam()[1].currentHp).toBeLessThan(s.opponentTeam()[1].maxHp); // the newcomer was hit
    expect(scenario.logKeys).not.toContain('battle.log.pursuit');
    expect(scenario.sides.opponent.picks).toEqual([{ kind: 'pivot', slot: O0, options: [1] }]);
  });
});
