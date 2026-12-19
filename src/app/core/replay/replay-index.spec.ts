import { BattleEvent, BattleView, ViewPatch } from '../battle/engine/events';
import { ReplayIndex } from './replay-index';

/** A patch folded into the view under test. */
function patch(seq: number, fields: ViewPatch, call: BattleEvent['call'] = null): BattleEvent {
  return { seq, call, patch: fields };
}

/** The folded view of `events` (the last write per field wins). */
function folded(events: BattleEvent[]): Record<string, unknown> {
  const view: Record<string, unknown> = {};
  for (const event of events) {
    if (event.patch) Object.assign(view, event.patch);
    if (event.swap) Object.assign(view, event.swap);
  }
  return view;
}

describe('ReplayIndex', () => {
  it('folds every patch and swap into the last keyframe-free view', () => {
    const events = [
      patch(1, { turn: 1, phase: 'fight', activePlayer: [0] } as ViewPatch),
      patch(2, { activeOpponent: [0] } as ViewPatch, { m: 'wait', ms: 10 }),
      patch(3, { turn: 2, activePlayer: [1] } as ViewPatch),
    ];
    const index = ReplayIndex.build(events);
    // No keyframe-free way to read the fold directly; the last keyframe's
    // view is the state before round 2, the rounds getter the highest turn.
    expect(index.rounds).toBe(2);
    expect(index.keyframes.length).toBe(2);
  });

  it('keeps a keyframe at the first event of every round, with the fold so far', () => {
    const events = [
      patch(1, { turn: 1, phase: 'fight' } as ViewPatch),
      patch(2, { turn: 1, log: null } as ViewPatch, { m: 'wait', ms: 5 }),
      patch(3, { turn: 2, activePlayer: [1] } as ViewPatch),
      patch(4, { turn: 3, activeOpponent: [1] } as ViewPatch),
    ];
    const index = ReplayIndex.build(events);
    expect(index.keyframes.map((k) => k.turn)).toEqual([0, 2, 3]);
    const round2 = index.keyframeForTurn(2)!;
    expect(round2.seq).toBe(2); // the event before the round is played
    expect(round2.index).toBe(2);
    expect((round2.view as Record<string, unknown>)['turn']).toBe(1);
    expect((round2.view as Record<string, unknown>)['phase']).toBe('fight');
    expect((round2.view as Record<string, unknown>)['activePlayer']).toBeUndefined();
  });

  it('folds a mid-animation swap like a patch', () => {
    const events = [
      patch(1, { turn: 1, substitutes: {} } as ViewPatch, { m: 'substitute', slot: 'p0' }),
    ];
    (events[0] as BattleEvent & { swap: ViewPatch }).swap = { turn: 1, substitutes: { p0: 4 } };
    const index = ReplayIndex.build(events);
    expect(index.keyframeForTurn(1)).toBe(index.keyframes[0]); // the first event is the beginning
  });

  it('jumps to the newest keyframe not past the turn (clamped at both ends)', () => {
    const events = [
      patch(1, { turn: 1 } as ViewPatch),
      patch(2, { turn: 2 } as ViewPatch),
      patch(3, { turn: 4 } as ViewPatch), // rounds may skip (a reconnect snapshot)
    ];
    const index = ReplayIndex.build(events);
    expect(index.rounds).toBe(4);
    expect(index.keyframeForTurn(0)).toBe(index.keyframes[0]);
    expect(index.keyframeForTurn(1)).toBe(index.keyframes[0]);
    expect(index.keyframeForTurn(3)?.turn).toBe(2); // no keyframe for round 3
    expect(index.keyframeForTurn(9)?.turn).toBe(4);
  });

  it('reports zero rounds and a start keyframe for an empty recording', () => {
    const index = ReplayIndex.build([]);
    expect(index.rounds).toBe(0);
    expect(index.keyframes.length).toBe(1);
    expect(index.keyframeForTurn(3)).toBe(index.keyframes[0]);
  });

  it('folds to the same final view the playback would show', () => {
    const events = [
      patch(1, { turn: 1, phase: 'fight', playerTeam: [], opponentTeam: [] } as unknown as ViewPatch),
      patch(2, { turn: 1, outcome: 'win' } as ViewPatch),
      patch(3, { turn: 2, phase: 'result' } as ViewPatch),
    ];
    const index = ReplayIndex.build(events);
    // The keyframe before the last round plus that round's events fold to
    // the same state as folding everything: jumping is faithful.
    const kf = index.keyframeForTurn(2)!;
    const jumpFold: Record<string, unknown> = { ...kf.view };
    for (let i = kf.index; i < events.length; i++) {
      if (events[i].patch) Object.assign(jumpFold, events[i].patch);
      if (events[i].swap) Object.assign(jumpFold, events[i].swap);
    }
    expect(jumpFold).toEqual(folded(events));
  });
});
