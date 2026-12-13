import { Move } from '../../models/move.model';
import { freshBoosts, freshStatus } from '../../models/pokemon.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { StatChangeService } from '../../services/stat-change.service';
import { StatusService } from '../../services/status.service';
import { Side } from '../battle-format';
import { BattleEngine } from './battle-engine';
import { BattleState } from './battle-state';
import { BroadcastPresenter } from './broadcast-presenter';
import { BattleEvent, ViewPatch } from './events';
import { NpcController } from './npc-controller';
import { filterEventFor, filterViewFor } from './reveal-filter';
import { seededRng } from './rng';
import { FUZZ_TURN_LIMIT, InvariantPresenter, rollFuzzTeam } from './testing/invariants';
import { viewOf } from './battle-view';

/**
 * The W3-A per-viewer invariants: fuzzed battles (teams rolled with the
 * invariants harness, AI on both sides, the harness's state invariants checked
 * after every event) with every event the broadcast presenter emits filtered
 * for each viewer kind. Asserted per event:
 *
 * - the foe side's party members never carry an unrevealed item or ability
 *   (the item becomes null, the ability is dropped) — on the bench as well;
 * - the viewer's own side arrives complete, untouched by the filter;
 * - a presenter call that names a move only names it after it was revealed
 *   (used): the broadcast presenter records the reveal before it emits.
 *
 * Plus the AC scenario on the real wire path (BroadcastPresenter → filter):
 * a foe's Leftovers stay hidden until the heal reveals them, Knock Off keeps
 * the slot empty, and a foe move reaches the guest only once it is used.
 */

const calc = new DamageCalcService();

type Viewer = 'player' | 'opponent' | 'spectator';
const viewers: Viewer[] = ['player', 'opponent', 'spectator'];

/** The engine sides whose information is hidden from `viewer`. */
function foesOf(viewer: Viewer): Side[] {
  if (viewer === 'spectator') return ['player', 'opponent'];
  return [viewer === 'player' ? 'opponent' : 'player'];
}

/** One fuzzed battle with everything the spec asserts on. */
async function playFuzzed(seed: string, format: 'singles' | 'doubles'): Promise<BattleEvent[]> {
  const player = await rollFuzzTeam(seededRng(`${seed}:player`), 3, calc);
  const opponent = await rollFuzzTeam(seededRng(`${seed}:opponent`), 3, calc);
  const state = new BattleState(calc);
  const violations: string[] = [];
  const events: BattleEvent[] = [];
  const broadcast = new BroadcastPresenter(state, (e) => {
    events.push(e);
    // Reveal-before-send: a call naming a move of a slot arrives after the
    // move was recorded as revealed for that party member.
    const call = e.call;
    if (call && (call.m === 'playMove' || call.m === 'protect')) {
      const side: Side = call.user[0] === 'p' ? 'player' : 'opponent';
      const partyIdx = state.partyIdxAt({ side, pos: Number(call.user[1]) as 0 | 1 });
      if (partyIdx >= 0) {
        expect(state.isMoveRevealed(side, partyIdx, call.move))
          .withContext(`seed ${seed}: ${call.move} named before it was used`)
          .toBeTrue();
      }
    }
  });
  const presenter = new InvariantPresenter(broadcast, state, violations, () => {
    // Turn limit as in the harness: the battle ends with a defined result
    // instead of stalling the spec (recorded by the engine's forfeit).
    if (state.turnCount < FUZZ_TURN_LIMIT || state.phase() !== 'fight') return;
    engine.forfeit('player');
  });
  const engine = new BattleEngine(
    state,
    presenter,
    {
      player: new NpcController(state, calc, 'player', async () => {}),
      opponent: new NpcController(state, calc, 'opponent', async () => {}),
    },
    calc,
    new StatusService(),
    new StatChangeService(),
  );
  state.format.set(format);
  state.playerTeam.set(player.map((m) => m.mon));
  state.opponentTeam.set(opponent.map((m) => m.mon));
  state.playerMovesets.set(player.map((m) => m.moves as Move[]));
  state.opponentMovesets.set(opponent.map((m) => m.moves as Move[]));
  state.activePlayer.set(state.initialActive(3));
  state.activeOpponent.set(state.initialActive(3));
  state.reseed(seed);
  state.phase.set('fight');
  await engine.run();
  broadcast.flush();
  expect(violations).toEqual([]); // the harness's own invariants hold as well
  return events;
}

/** The W3-A invariants on one patch, seen by `viewer` (raw = unfiltered). */
function expectPatchFiltered(viewer: Viewer, raw: ViewPatch | undefined, filtered: ViewPatch | undefined): void {
  if (!raw || !filtered) return;
  for (const side of foesOf(viewer)) {
    const team = side === 'player' ? filtered.playerTeam : filtered.opponentTeam;
    if (!team) continue;
    for (const mon of team) {
      if (!mon.itemRevealed) expect(mon.item).toBeNull();
      if (!mon.abilityRevealed) expect(mon.ability).toBeUndefined();
    }
  }
  // The own side arrives exactly as the host computed it.
  if (viewer !== 'spectator') {
    const own = viewer === 'player' ? raw.playerTeam : raw.opponentTeam;
    const ownOut = viewer === 'player' ? filtered.playerTeam : filtered.opponentTeam;
    if (own) expect(ownOut).toEqual(own);
  }
}

describe('per-viewer filtering over fuzzed battles (W3-A)', () => {
  for (const format of ['singles', 'doubles'] as const) {
    it(`every per-viewer patch hides the foe's unrevealed item and ability (${format})`, async () => {
      for (const seed of ['w3a-1', 'w3a-2', 'w3a-3']) {
        const events = await playFuzzed(`${seed}:${format}`, format);
        expect(events.length).toBeGreaterThan(0);
        for (const viewer of viewers) {
          for (const event of events) {
            const filtered = filterEventFor(viewer, event);
            expectPatchFiltered(viewer, event.patch, filtered.patch);
            expectPatchFiltered(viewer, event.swap, filtered.swap);
          }
        }
      }
    });
  }

  it('the snapshot filters like the patches do', async () => {
    // One more battle: the end-of-battle full view filtered for every viewer.
    const seed = 'w3a-snap';
    const player = await rollFuzzTeam(seededRng(`${seed}:player`), 3, calc);
    const opponent = await rollFuzzTeam(seededRng(`${seed}:opponent`), 3, calc);
    const state = new BattleState(calc);
    state.format.set('singles');
    state.playerTeam.set(player.map((m) => m.mon));
    state.opponentTeam.set(opponent.map((m) => m.mon));
    state.activePlayer.set(state.initialActive(3));
    state.activeOpponent.set(state.initialActive(3));
    const view = viewOf(state);
    for (const viewer of viewers) {
      expectPatchFiltered(viewer, view, filterViewFor(viewer, view));
    }
  });
});

describe('the AC scenario on the real wire path (BroadcastPresenter → filter)', () => {
  const foeMon = () => ({
    dexId: 130,
    name: 'Garados',
    maxHp: 300,
    currentHp: 300,
    types: ['Water', 'Flying'],
    status: freshStatus(),
    boosts: freshBoosts(),
    item: 'leftovers' as string | null,
    itemRevealed: false,
  });
  const foeSlot = { side: 'opponent' as Side, pos: 0 as const };

  function setup(): { state: BattleState; events: BattleEvent[] } {
    const state = new BattleState(calc);
    state.format.set('singles');
    state.playerTeam.set([
      { dexId: 6, name: 'Glurak', maxHp: 300, currentHp: 300, types: ['Fire'], status: freshStatus(), boosts: freshBoosts() },
    ]);
    state.opponentTeam.set([foeMon()]);
    state.activePlayer.set([0]);
    state.activeOpponent.set([0]);
    const events: BattleEvent[] = [];
    return { state, events };
  }

  /** The last patch the presenter emitted that carries the foe's party. */
  const lastFoePatch = (events: BattleEvent[]): ViewPatch | undefined =>
    [...events].reverse().find((e) => e.patch?.opponentTeam)?.patch;

  it("a guest's stream lacks the foe's item until the Leftovers heal reveals it", () => {
    const { state, events } = setup();
    const broadcast = new BroadcastPresenter(state, (e) => events.push(e));
    void broadcast.wait(10); // any change sends the foe party with the hidden item
    const raw = lastFoePatch(events)!;
    expect(raw.opponentTeam![0].item).toBe('leftovers');
    const guest = filterViewFor('player', raw);
    expect(guest.opponentTeam![0].item).toBeNull(); // hidden on the wire

    // The end-of-turn heal: the engine reveals the item (battle-engine itemPass).
    state.patchSlot(foeSlot, { itemRevealed: true });
    broadcast.flush();
    const healedRaw = lastFoePatch(events)!;
    expect(healedRaw.opponentTeam![0].item).toBe('leftovers');
    expect(filterViewFor('player', healedRaw).opponentTeam![0].item).toBe('leftovers');
  });

  it('Knock Off removes the item: the guest sees the foe without one, and never learns which', () => {
    const { state, events } = setup();
    const broadcast = new BroadcastPresenter(state, (e) => events.push(e));
    void broadcast.wait(10);
    // Knock Off: the item is gone and marked revealed (move-resolver).
    state.patchSlot(foeSlot, { item: null, itemRevealed: true });
    broadcast.flush();
    const raw = lastFoePatch(events)!;
    expect(raw.opponentTeam![0].item).toBeNull();
    const guest = filterViewFor('player', raw);
    expect(guest.opponentTeam![0].item).toBeNull();
    expect(guest.opponentTeam![0].itemRevealed).toBeTrue();
  });

  it('a foe move reaches the guest only once the foe uses it', () => {
    const { state, events } = setup();
    const move = { showdownId: 'waterfall' } as unknown as Move;
    const broadcast = new BroadcastPresenter(state, (e) => events.push(e));
    expect(state.isMoveRevealed('opponent', 0, 'waterfall')).toBeFalse();
    const named = events.filter((e) => JSON.stringify(e).includes('waterfall'));
    expect(named).toEqual([]); // unused: nothing on the wire names it
    void broadcast.playMove(move, foeSlot, { side: 'player', pos: 0 });
    expect(state.isMoveRevealed('opponent', 0, 'waterfall')).toBeTrue();
    const call = events.at(-1)!.call!;
    expect(call.m).toBe('playMove');
    // The guest receives the call (it must, to animate) — the move is used now.
    expect(filterEventFor('player', events.at(-1)!).call).toEqual(call);
  });

  it('a foe bench member shows no item or ability until one is revealed', () => {
    const { state, events } = setup();
    state.opponentTeam.set([
      foeMon(),
      { ...foeMon(), dexId: 131, name: 'Lapras', item: 'sitrusberry', ability: 'waterabsorb' as never, abilityRevealed: false },
    ]);
    const broadcast = new BroadcastPresenter(state, (e) => events.push(e));
    void broadcast.wait(10);
    const guest = filterViewFor('player', lastFoePatch(events)!);
    expect(guest.opponentTeam![1].item).toBeNull();
    expect(guest.opponentTeam![1].ability).toBeUndefined();
    // Frisk-like reveal of the bench item: it shows from then on.
    state.patchParty('opponent', 1, { itemRevealed: true });
    broadcast.flush();
    const shown = filterViewFor('player', lastFoePatch(events)!);
    expect(shown.opponentTeam![1].item).toBe('sitrusberry');
    expect(shown.opponentTeam![1].ability).toBeUndefined(); // the ability stays hidden
  });
});
