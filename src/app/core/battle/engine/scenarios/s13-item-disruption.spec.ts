import { DamageCalcService } from '../../../services/damage-calc.service';
import { Slot } from '../../battle-format';
import { applyView, viewOf } from '../battle-view';
import { BattleState } from '../battle-state';
import { MOVE_LIBRARY } from '../../../models/move.model';
import { Scenario, ScenarioBuilder, ScriptedCommand, useMove } from '../testing';

/**
 * S13 - item disruption (docs/battle-logic-check.md §4 "Missing tactics" row
 * "Knock Off / Trick"): Knock Off ×1.5 against a removable item, removes it;
 * Trick a Choice Scarf onto a setup Pokémon: it is locked. Expected values
 * come from @pkmn/sim Gen 8, probed live with scripted sim battles before
 * these expectations were written - never this engine's own output:
 * - Knock Off (65 BP, Dark): base power ×1.5 (chainModify) while the target
 *   holds an item its own rule lets go of - also behind a Substitute, which
 *   only stops the removal (the doll broke, the item stayed: probed live).
 *   Forced rolls for Machamp → Snorlax, our roll n = 0 (85 %): 124 with a
 *   removable item, 84 without one; Machamp → Charizard without a boost: 73.
 *   The removal happens after a hit that did not go to a Substitute and only
 *   while the user is conscious (a Rocky Helmet KO cancels it: probed live).
 * - Trick / Switcheroo: swap the items; fail when both hold nothing or
 *   either item is bound to its holder. The sim's choice-lock rule: receiving
 *   any item clears the choicelock volatile, the lock is (re)set by the next
 *   move the holder uses while holding a Choice item - so the receiver of a
 *   Choice item is locked into its next move, and a stale lock never
 *   resurfaces when a Choice item comes back later (probed live).
 *
 * rng: every resolving turn first draws one tie-order value per action
 * (Gen 8 dynamic turn order), then the acting moves draw in Speed order -
 * a connecting damaging move accuracy, crit, damage roll; Trick accuracy
 * only; splash, Substitute, Curse and switching draw nothing. The forfeit
 * turn never resolves, so it draws nothing - its answers must stay valid or
 * the fallback AI would draw.
 */

const calc = new DamageCalcService();

const O0: Slot = { side: 'opponent', pos: 0 };

/**
 * Answers the turn it runs on by forfeiting, which ends `run()` without
 * resolving the turn: the state and the log then show exactly what the
 * scripted turns left behind. The script array is pushed after `build()` -
 * the builder keeps it by reference - so the forfeit can see the finished
 * scenario (the ScriptedPlayer pattern of s11-pivoting). Doubles asks once
 * per position, so the forfeit fires only once.
 */
function forfeitAfter(getScenario: () => Scenario): ScriptedCommand {
  let done = false;
  return (req) => {
    if (!done) {
      done = true;
      getScenario().engine.forfeit('player');
    }
    return useMove('splash')(req);
  };
}

/** Player-script command: the lead Tricks the foe in slot `target` (doubles). */
const trickAt = (target: Slot): ScriptedCommand => (req) =>
  req.slot.pos === 0
    ? { kind: 'move', move: MOVE_LIBRARY.find((m) => m.showdownId === 'trick')!, target }
    : useMove('splash')(req);

/** The locked flags of one request's move options, keyed by move id. */
function locksOf(scenario: Scenario, side: 'player' | 'opponent', turn: number): Record<string, string | null> {
  const req = scenario.sides[side].requests[turn][0];
  return Object.fromEntries(req.moves.map((o) => [o.move.showdownId, o.locked]));
}

/** Builds a scenario whose player script is `turns` plus a final forfeit. */
function buildWithForfeit(
  turns: ScriptedCommand[],
  build: (script: ScriptedCommand[]) => ScenarioBuilder,
): Scenario {
  const script = [...turns];
  let scenario: Scenario | null = null;
  const built = build(script).build();
  scenario = built;
  script.push(forfeitAfter(() => scenario!));
  return built;
}

/** The tie-order values one resolving turn draws (one per acting position). */
const ties = (n = 2): number[] => Array.from({ length: n }, () => 0.5);

describe('S13 item disruption: Knock Off, Trick, Switcheroo (Gen 8 scenarios)', () => {
  it('Knock Off deals x1.5 while the foe holds a removable item, then knocks it away after the damage line', async () => {
    const scenario = buildWithForfeit(
      [useMove('knockoff'), useMove('knockoff')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5, 0.99, 0.0, ...ties(), 0.5, 0.99, 0.0) // two turns, roll 85 %
          .player({ mons: [{ dexId: 68, moves: ['knockoff', 'splash'] }], script })
          .opponent({
            mons: [{ dexId: 143, moves: ['splash'], item: 'whiteherb', maxHp: 2000 }],
            script: [useMove('splash'), useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss'); // the forfeit ended it
    scenario.assertRngExhausted();

    const foe = scenario.state.opponentTeam()[0];
    // @pkmn/sim, forced roll 85 %: 65 BP x1.5 with the item, plain 65 BP once it is gone
    expect(2000 - foe.currentHp).toBe(124 + 84);
    expect(foe.item).toBeNull(); // knocked away for the rest of the battle
    expect(foe.itemRevealed).toBeTrue();
    const keys = scenario.logKeys;
    expect(keys.filter((k) => k === 'battle.log.item.knockedOff')).toEqual(['battle.log.item.knockedOff']);
    // the removal line comes after the damage line
    expect(keys.indexOf('battle.log.hit')).toBeLessThan(keys.indexOf('battle.log.item.knockedOff'));
  });

  it('a Substitute takes the boosted hit: the boost applies, the removal does not', async () => {
    const scenario = buildWithForfeit(
      [useMove('splash'), useMove('knockoff')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), ...ties(), 0.5, 0.99, 0.0) // t2: Knock Off, roll 85 % -> 124 raw
          .player({ mons: [{ dexId: 68, moves: ['splash', 'knockoff'] }], script })
          .opponent({
            mons: [{ dexId: 143, moves: ['substitute', 'splash'], item: 'whiteherb' }],
            script: [useMove('substitute'), useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    const foe = scenario.state.opponentTeam()[0];
    const doll = Math.floor(foe.maxHp / 4); // 115
    expect(foe.item).toBe('whiteherb'); // the doll took the hit: no removal (probed live)
    expect(foe.currentHp).toBe(foe.maxHp - doll); // only the Substitute's cost
    expect(scenario.state.substituteOf(O0)).toBe(0); // 124 raw broke the 115 HP doll
    expect(scenario.logKeys).toContain('battle.log.subTakes');
    expect(scenario.logKeys).toContain('battle.log.subGone');
    expect(scenario.logKeys).not.toContain('battle.log.item.knockedOff');
  });

  it('a Mega Stone on its own species gets neither the boost nor the removal', async () => {
    const scenario = buildWithForfeit(
      [useMove('knockoff')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5, 0.99, 0.0)
          .player({ mons: [{ dexId: 68, moves: ['knockoff', 'splash'] }], script })
          .opponent({
            mons: [{ dexId: 6, moves: ['splash'], item: 'charizarditex', maxHp: 500 }],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    const foe = scenario.state.opponentTeam()[0];
    expect(500 - foe.currentHp).toBe(73); // @pkmn/sim: unboosted Machamp -> Charizard, 85 % roll
    expect(foe.item).toBe('charizarditex');
    expect(scenario.logKeys).not.toContain('battle.log.item.knockedOff');
  });

  it('a plate on Arceus is the same: no boost (same damage as with no item), no removal', async () => {
    const runIt = (item: string | null) =>
      buildWithForfeit([useMove('knockoff')], (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5, 0.99, 0.0)
          .player({ mons: [{ dexId: 68, moves: ['knockoff', 'splash'] }], script })
          .opponent({
            mons: [{ dexId: 493, moves: ['splash'], item, maxHp: 500 }],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
      );
    const plate = runIt('flameplate');
    const bare = runIt(null);
    await Promise.all([plate.run(), bare.run()]);
    plate.assertRngExhausted();
    bare.assertRngExhausted();
    // the plate changes nothing (probed live): same damage as with no item at all
    expect(500 - plate.state.opponentTeam()[0].currentHp).toBe(500 - bare.state.opponentTeam()[0].currentHp);
    expect(plate.state.opponentTeam()[0].item).toBe('flameplate');
    expect(plate.logKeys).not.toContain('battle.log.item.knockedOff');
  });

  it('a Knock Off user that faints to the Rocky Helmet does not knock the item away', async () => {
    const scenario = new ScenarioBuilder()
      .singles()
      .rng(...ties(), 0.5, 0.99, 0.0)
      .player({ mons: [{ dexId: 292, moves: ['knockoff', 'splash'], maxHp: 1, currentHp: 1 }] })
      .opponent({
        mons: [{ dexId: 143, moves: ['splash'], item: 'rockyhelmet' }],
        script: [useMove('splash')],
      })
      .calc(calc)
      .build();
    await expectAsync(scenario.run()).toBeResolvedTo('loss'); // Shedinja died to the helmet
    scenario.assertRngExhausted();
    expect(scenario.state.opponentTeam()[0].item).toBe('rockyhelmet'); // probed live: no removal
    expect(scenario.logKeys).not.toContain('battle.log.item.knockedOff');
    expect(scenario.logKeys).toContain('battle.log.item.rockyHelmet');
  });

  it('Trick swaps the items and logs both received items', async () => {
    const scenario = buildWithForfeit(
      [useMove('trick')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5) // Trick connects: one accuracy draw
          .player({ mons: [{ dexId: 65, moves: ['trick', 'splash'], item: 'choicescarf' }], script })
          .opponent({
            mons: [{ dexId: 143, moves: ['splash'], item: 'leftovers' }],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    expect(scenario.state.playerTeam()[0].item).toBe('leftovers');
    expect(scenario.state.opponentTeam()[0].item).toBe('choicescarf');
    expect(scenario.logKeys).toContain('battle.log.item.trickSwap');
    expect(scenario.logKeys.filter((k) => k === 'battle.log.item.receiveItem')).toEqual([
      'battle.log.item.receiveItem',
      'battle.log.item.receiveItem',
    ]);
    // the foe moved after receiving the scarf, so it locked into that move
    // (the sim's choicelock); the Trick user that handed the scarf off has none
    expect(scenario.state.choiceLocks()).toEqual({ 'opponent:0': 'splash' });
  });

  it('the doc case: a Choice Scarf Tricked onto a setup Pokémon locks it into the move it uses', async () => {
    const scenario = buildWithForfeit(
      [useMove('trick')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5) // Alakazam's Trick accuracy; Curse draws nothing
          .player({ mons: [{ dexId: 65, moves: ['trick', 'splash'], item: 'choicescarf' }], script })
          .opponent({
            mons: [{ dexId: 143, moves: ['curse', 'splash'], item: 'leftovers' }],
            script: [useMove('curse'), useMove('curse')], // turn 2: still only Curse is valid
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    const foe = scenario.state.opponentTeam()[0];
    expect(foe.item).toBe('choicescarf');
    // the setup move ran while the scarf was already held (the Trick was
    // faster), so the sim's choicelock points at it: locked into Curse
    expect(scenario.state.choiceLocks()['opponent:0']).toBe('curse');
    // the turn-2 request offers only Curse; the turn-1 request offered everything
    expect(locksOf(scenario, 'opponent', 1)).toEqual({ curse: null, splash: 'battle.lock.choiceItem' });
    expect(locksOf(scenario, 'opponent', 0)).toEqual({ curse: null, splash: null });
  });

  it('the Trick user that hands off its Choice item is free again; no stale lock resurfaces after a second Trick', async () => {
    const scenario = buildWithForfeit(
      [useMove('trick'), useMove('trick')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(
            ...ties(), 0.5, 0.5, // t1: both Tricks connect (faster first)
            ...ties(), 0.5, 0.5, // t2: both Tricks connect again
          )
          .player({ mons: [{ dexId: 68, moves: ['trick', 'splash'], item: 'choiceband' }], script })
          .opponent({
            mons: [{ dexId: 65, moves: ['trick', 'splash'], item: 'choicescarf' }],
            script: [useMove('trick'), useMove('trick'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    // t1 swapped band <-> scarf and cleared both locks, so turn 2's request
    // offered every move free - the scripted second Trick was usable (probed
    // live: the sim's choicelock is removed on item start, re-set per move)
    expect(locksOf(scenario, 'player', 1)).toEqual({ trick: null, splash: null });
    expect(locksOf(scenario, 'opponent', 1)).toEqual({ trick: null, splash: null });
    // t2 swapped the items back and cleared the locks again: no stale 'trick'
    // lock resurfaced for turn 3, on either side
    expect(locksOf(scenario, 'player', 2)).toEqual({ trick: null, splash: null });
    expect(locksOf(scenario, 'opponent', 2)).toEqual({ trick: null, splash: null });
    expect(scenario.state.choiceLocks()).toEqual({});
    expect(scenario.state.playerTeam()[0].item).toBe('choiceband');
    expect(scenario.state.opponentTeam()[0].item).toBe('choicescarf');
  });

  it('Trick fails when both hold nothing, when either item is bound to its holder, and behind a Substitute', async () => {
    const bothEmpty = buildWithForfeit(
      [useMove('trick')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5)
          .player({ mons: [{ dexId: 65, moves: ['trick', 'splash'] }], script })
          .opponent({
            mons: [{ dexId: 143, moves: ['splash'] }],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(bothEmpty.run()).toBeResolvedTo('loss');
    bothEmpty.assertRngExhausted();
    expect(bothEmpty.logKeys).toContain('battle.log.failed');
    expect(bothEmpty.state.playerTeam()[0].item).toBeNull();
    expect(bothEmpty.state.opponentTeam()[0].item).toBeNull();

    const unremovable = buildWithForfeit(
      [useMove('trick')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5)
          .player({ mons: [{ dexId: 65, moves: ['trick', 'splash'], item: 'leftovers' }], script })
          .opponent({
            mons: [{ dexId: 6, moves: ['splash'], item: 'charizarditex' }],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(unremovable.run()).toBeResolvedTo('loss');
    unremovable.assertRngExhausted();
    expect(unremovable.logKeys).toContain('battle.log.failed');
    expect(unremovable.state.playerTeam()[0].item).toBe('leftovers');
    expect(unremovable.state.opponentTeam()[0].item).toBe('charizarditex');

    const behindSub = buildWithForfeit(
      [useMove('splash'), useMove('trick')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), ...ties()) // t1: splash + Substitute; t2's Trick fails in the gates: no draw
          .player({ mons: [{ dexId: 68, moves: ['splash', 'trick'] }], script })
          .opponent({
            mons: [{ dexId: 143, moves: ['substitute', 'splash'], item: 'leftovers' }],
            script: [useMove('substitute'), useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(behindSub.run()).toBeResolvedTo('loss');
    behindSub.assertRngExhausted();
    expect(behindSub.logKeys).toContain('battle.log.failed');
    expect(behindSub.state.playerTeam()[0].item).toBeNull();
    expect(behindSub.state.opponentTeam()[0].item).toBe('leftovers');
  });

  it('Trick fails when the item would land on its own species line (the sim\'s receiver-side TakeItem check, probed live)', async () => {
    const scenario = buildWithForfeit(
      [useMove('trick')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5) // Trick connects: one accuracy draw
          .player({ mons: [{ dexId: 143, moves: ['trick', 'splash'], item: 'charizarditex' }], script })
          .opponent({
            mons: [{ dexId: 6, moves: ['splash'], item: 'leftovers' }],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();
    // Snorlax Tricked its Charizardite X at Charizard: the receiver check fails the
    // move (probed live against @pkmn/sim), so both items stay put
    expect(scenario.logKeys).toContain('battle.log.failed');
    expect(scenario.logKeys).not.toContain('battle.log.item.trickSwap');
    expect(scenario.state.playerTeam()[0].item).toBe('charizarditex');
    expect(scenario.state.opponentTeam()[0].item).toBe('leftovers');
  });

  it('doubles: Trick swaps the items with the aimed-at foe', async () => {
    const scenario = buildWithForfeit(
      [trickAt(O0)],
      (script) =>
        new ScenarioBuilder()
          .doubles()
          .rng(...ties(4), 0.5) // four actions, then Alakazam's Trick accuracy
          .player({
            mons: [
              { dexId: 65, moves: ['trick', 'splash'], item: 'choiceband' },
              { dexId: 143, moves: ['splash'] },
            ],
            script,
          })
          .opponent({
            mons: [
              { dexId: 68, moves: ['splash'], item: 'leftovers' },
              { dexId: 151, moves: ['splash'] },
            ],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    expect(scenario.state.playerTeam()[0].item).toBe('leftovers'); // Alakazam took the foe's item
    expect(scenario.state.opponentTeam()[0].item).toBe('choiceband'); // the aimed-at foe got the band
    expect(scenario.state.opponentTeam()[1].item).toBeNull(); // Mew was not aimed at
    // the foe moved after receiving the band: locked into the move it used
    expect(scenario.state.choiceLocks()['opponent:0']).toBe('splash');
  });

  it('the knocked-off item reaches the multiplayer guest through the battle view', async () => {
    const scenario = buildWithForfeit(
      [useMove('knockoff')],
      (script) =>
        new ScenarioBuilder()
          .singles()
          .rng(...ties(), 0.5, 0.99, 0.0)
          .player({ mons: [{ dexId: 68, moves: ['knockoff', 'splash'] }], script })
          .opponent({
            mons: [{ dexId: 143, moves: ['splash'], item: 'leftovers', maxHp: 2000 }],
            script: [useMove('splash'), useMove('splash')],
          })
          .calc(calc),
    );
    // capture every log line as the engine sets it (the builder's own
    // wrapper keeps recording keys underneath)
    const lines: unknown[] = [];
    const set = scenario.state.log.set.bind(scenario.state.log);
    Object.defineProperty(scenario.state.log, 'set', {
      value: (line: unknown) => {
        lines.push(line);
        set(line as never);
      },
    });
    await expectAsync(scenario.run()).toBeResolvedTo('loss');
    scenario.assertRngExhausted();

    // the wire view (events.ts sends `viewOf` patches) carries the whole
    // parties, so the item change needs no new field - pin that it arrives
    const view = viewOf(scenario.state);
    expect(view.opponentTeam[0].item).toBeNull();
    const guest = new BattleState(calc);
    applyView(guest, { opponentTeam: view.opponentTeam });
    expect(guest.opponentTeam()[0].item).toBeNull();
    // the removal line itself travelled the wire too: it survives JSON as an
    // i18n key with its item ref (captured mid-run; the forfeit line came last)
    const captured = lines.filter((l) => (l as { key?: string }).key === 'battle.log.item.knockedOff');
    expect(captured.length).toBe(1);
    const line = JSON.parse(JSON.stringify(captured[0])) as { key: string; params: { item: { item: string } } };
    expect(line.params.item).toEqual({ item: 'leftovers' });
  });
});
