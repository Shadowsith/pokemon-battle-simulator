import { DamageCalcService } from '../../services/damage-calc.service';
import { Slot } from '../battle-format';
import { L } from '../log-line';
import { BattleState } from './battle-state';
import { viewOf } from './battle-view';
import { EventPlayer } from './event-player';
import { BattleEvent } from './events';
import { Perspective } from './perspective';
import { HeadlessPresenter } from './presenter';

/** Blocks every wait call until the test releases it, like a slow animation. */
class GatedPresenter extends HeadlessPresenter {
  readonly gates: Array<() => void> = [];

  override wait(): Promise<void> {
    return new Promise((resolve) => this.gates.push(resolve));
  }
}

/** Hands the substitute swap to the test instead of calling it mid-animation. */
class GatedSwapPresenter extends HeadlessPresenter {
  readonly gates: Array<() => void> = [];
  swaps: Array<() => void> = [];

  override substitute(_slot: Slot, swap: () => void): Promise<void> {
    this.swaps.push(swap);
    return new Promise((resolve) => this.gates.push(resolve));
  }
}

/**
 * A late joiner catches up from a snapshot: everything the player already
 * saw (seq ≤ snapshot.seq) must not play again after the reset.
 */
describe('EventPlayer.reset', () => {
  const calc = new DamageCalcService();
  const view = new Perspective('player', () => 'Gast');

  function freshState(): BattleState {
    const state = new BattleState(calc);
    state.log.set(L('battle.log.missed'));
    return state;
  }

  /** An event whose playback blocks on the presenter until the test releases it. */
  const event = (seq: number, key: string): BattleEvent => ({
    seq,
    call: { m: 'wait', ms: 1 },
    patch: { log: L(key) },
  });

  /** Lets the player's pump unwind past the released animation. */
  const drain = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

  it('drops queued and older events: nothing with seq ≤ snapshot.seq plays after a reset', async () => {
    const state = freshState();
    const presenter = new GatedPresenter();
    const player = new EventPlayer(state, presenter, view, (_id) => undefined);
    const snapshot = viewOf(state); // the host's state at the snapshot: log "missed"

    player.push(event(1, 'battle.log.failed')); // starts playing, blocked on its gate
    player.push(event(2, 'battle.log.crit')); // queued
    player.push(event(3, 'battle.log.hit')); // queued
    expect(presenter.gates.length).toBe(1);

    player.reset(snapshot, 3); // queued events 2 and 3 are dropped
    expect(state.log()).toEqual(L('battle.log.missed')); // event 1's patch was replaced

    player.push(event(2, 'battle.log.crit')); // older than the snapshot: ignored
    player.push(event(3, 'battle.log.hit')); // the snapshot itself: ignored
    expect(presenter.gates.length).toBe(1); // nothing started playing again

    player.push(event(4, 'battle.log.evaded')); // newer than the snapshot: queued
    presenter.gates.shift()!(); // event 1's animation finishes
    await drain(); // the pump moves on to event 4
    expect(presenter.gates.length).toBe(1); // event 4's animation is playing
    expect(state.log()).toEqual(L('battle.log.evaded')); // events 2 and 3 never applied
    await player.played(3); // resolves: event 1's seq did not drag the mark back

    presenter.gates.shift()!();
    await player.played(4);
    expect(state.log()).toEqual(L('battle.log.evaded'));
  });

  it('keeps queued events newer than the snapshot: they play after the reset', async () => {
    const state = freshState();
    const presenter = new GatedPresenter();
    const player = new EventPlayer(state, presenter, view, (_id) => undefined);
    const snapshot = viewOf(state); // the host's state at the snapshot: log "missed"

    player.push(event(1, 'battle.log.failed')); // starts playing, blocked on its gate
    player.push(event(2, 'battle.log.crit')); // queued
    player.push(event(3, 'battle.log.hit')); // queued
    expect(presenter.gates.length).toBe(1);

    player.reset(snapshot, 2); // event 2 is in the snapshot; event 3 is not
    expect(state.log()).toEqual(L('battle.log.missed')); // event 1's patch was replaced

    presenter.gates.shift()!(); // event 1's animation finishes
    await drain(); // the pump moves on to the kept event 3
    expect(presenter.gates.length).toBe(1); // event 3's animation is playing
    expect(state.log()).toEqual(L('battle.log.hit')); // event 2 never applied

    presenter.gates.shift()!();
    await player.played(3);
    expect(state.log()).toEqual(L('battle.log.hit'));
  });

  it('a kept event re-pushed after the reset still plays only once', async () => {
    const state = freshState();
    const presenter = new GatedPresenter();
    const player = new EventPlayer(state, presenter, view, (_id) => undefined);
    const snapshot = viewOf(state); // the host's state at the snapshot: log "missed"

    player.push(event(1, 'battle.log.failed')); // starts playing, blocked on its gate
    player.push(event(3, 'battle.log.hit')); // queued
    player.reset(snapshot, 2); // event 3 is not in the snapshot: kept
    player.push(event(3, 'battle.log.hit')); // re-sent (catch-up / buffered replay): must be dropped
    expect(presenter.gates.length).toBe(1);

    presenter.gates.shift()!(); // event 1's animation finishes
    await drain(); // the pump moves on to the kept event 3
    expect(presenter.gates.length).toBe(1); // event 3's animation is playing
    expect(state.log()).toEqual(L('battle.log.hit'));

    presenter.gates.shift()!();
    await player.played(3);
    await drain(); // a duplicated event 3 would start playing here
    expect(presenter.gates.length).toBe(0); // it was dropped by the dedup guard
    expect(state.log()).toEqual(L('battle.log.hit'));
  });

  it('a freshly built player after a reset only advances from the snapshot', async () => {
    const state = freshState();
    const presenter = new GatedPresenter();
    const player = new EventPlayer(state, presenter, view, (_id) => undefined);

    player.reset(viewOf(state), 7);
    await player.played(7); // the snapshot is already played

    player.push(event(5, 'battle.log.crit'));
    player.push(event(7, 'battle.log.hit'));
    expect(presenter.gates.length).toBe(0);
    expect(state.log()).toEqual(L('battle.log.missed'));

    player.push(event(8, 'battle.log.evaded'));
    expect(presenter.gates.length).toBe(1);
    presenter.gates.shift()!();
    await player.played(8);
    expect(state.log()).toEqual(L('battle.log.evaded'));
  });

  it('a substitute swap that fires after a reset does not overwrite the snapshot', async () => {
    const state = freshState();
    state.substitutes.set({ p0: 42 });
    const presenter = new GatedSwapPresenter();
    const player = new EventPlayer(state, presenter, view, (_id) => undefined);

    player.push({
      seq: 2,
      call: { m: 'substitute', slot: 'p0' },
      swap: { substitutes: { p0: 75 } },
    }); // blocked mid-animation, the swap not yet fired
    expect(presenter.swaps.length).toBe(1);

    player.reset(viewOf(state), 5); // the snapshot already carries the substitute
    presenter.swaps[0](); // the old animation fires its state change anyway
    expect(state.substitutes()).toEqual({ p0: 42 }); // stale: the snapshot wins

    presenter.gates.shift()!();
    await player.played(5);
  });

  it('applies a substitute swap while the event is current', async () => {
    const state = freshState();
    const presenter = new GatedSwapPresenter();
    const player = new EventPlayer(state, presenter, view, (_id) => undefined);

    player.push({
      seq: 1,
      call: { m: 'substitute', slot: 'p0' },
      swap: { substitutes: { p0: 75 } },
    });
    presenter.swaps[0]();
    expect(state.substitutes()).toEqual({ p0: 75 });

    presenter.gates.shift()!();
    await player.played(1);
  });
});
