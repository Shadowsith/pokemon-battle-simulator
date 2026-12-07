import { MinigameEventPlayer } from './minigame-event-player';
import { RemoteSeat } from './remote-seat';
import { MinigameEvent, MgFrame, MinigameViewBase } from './minigame-types';
import { MinigameSink } from './minigame-sink';

class RecordingSink implements MinigameSink {
  readonly events: MinigameEvent[] = [];
  handle(events: MinigameEvent[]): void {
    this.events.push(...events);
  }
}

describe('minigame multiplayer pieces', () => {
  it('the event player applies frames in order and drops stale repeats', () => {
    const sink = new RecordingSink();
    const player = new MinigameEventPlayer(sink);
    const views: unknown[] = [];
    const frame = (step: number, events: MinigameEvent[] = []): MgFrame => ({ step, events, view: { viewer: 1, step } });

    player.apply(frame(1, [{ kind: 'lampUp', slot: 1, value: 1 }]), (v) => views.push(v));
    player.apply(frame(2), (v) => views.push(v));
    player.apply(frame(2), () => undefined); // repeat: dropped
    player.apply(frame(0), () => undefined); // older: dropped
    player.apply(frame(5, [{ kind: 'end' }]), (v) => views.push(v));

    expect(player.appliedStep).toBe(5);
    expect(sink.events.map((e) => e.kind)).toEqual(['lampUp', 'end']);
    expect(views.length).toBe(3);
  });

  it('the remote seat buffers arrived inputs and releases them with its slot and the step', () => {
    const seat = new RemoteSeat<MinigameViewBase>(2);
    seat.handle([{ button: 'main', kind: 'down' }, { button: 'main', kind: 'up' }]);
    seat.handle([{ button: 'main', kind: 'down' }]);
    // One poll releases everything buffered so far, stamped with the current step.
    const first = seat.poll({} as MinigameViewBase, 10);
    expect(first).toEqual([
      { slot: 2, button: 'main', kind: 'down', step: 10 },
      { slot: 2, button: 'main', kind: 'up', step: 10 },
      { slot: 2, button: 'main', kind: 'down', step: 10 },
    ]);
    expect(seat.poll({} as MinigameViewBase, 11)).toEqual([]);
  });
});
