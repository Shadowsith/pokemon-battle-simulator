import { BattleView } from '../battle/engine/events';
import { ReplayRecorder } from './replay-recorder';
import { ReplayHeader } from './replay.model';

const header = (): ReplayHeader => ({
  mode: 'random',
  format: 'singles',
  viewer: { side: 'player', seat: null, role: 'player' },
  trainers: {
    player: { name: 'Glurak', avatarId: 'red' },
    opponent: { name: 'Siegfried', avatarId: 'lance' },
  },
  seed: 'seed-1',
  protocol: 6,
});

const view = (turn: number): BattleView => ({
  format: 'singles',
  phase: 'fight',
  outcome: null,
  turn,
  log: null,
  playerTeam: [],
  opponentTeam: [],
  activePlayer: [0],
  activeOpponent: [0],
  substitutes: {},
  weather: null,
  terrain: null,
  trickRoom: null,
  tailwind: { player: 0, opponent: 0 },
  taunts: {},
  leechSeed: {},
  perishSong: {},
  trappers: {},
  playerConditions: {} as BattleView['playerConditions'],
  opponentConditions: {} as BattleView['opponentConditions'],
  bags: {},
});

describe('ReplayRecorder', () => {
  it('collects events and builds the stored shape', () => {
    const recorder = new ReplayRecorder();
    recorder.start(header());
    recorder.record({ seq: 1, call: { m: 'wait', ms: 10 }, patch: { turn: 1 } });
    recorder.record({ seq: 2, call: null, patch: { outcome: 'win', turn: 3 } });

    const saved = recorder.build('win', { player: [6], opponent: [149] })!;
    expect(saved.events).toHaveLength(2);
    expect(saved.summary.outcome).toBe('win');
    expect(saved.summary.rounds).toBe(3);
    expect(saved.summary.playerTeam).toEqual([6]);
    expect(saved.summary.opponentTeam).toEqual([149]);
    expect(saved.summary.truncated).toBeFalse();
    expect(saved.name).toBe('Glurak vs. Siegfried'); // the default name
    expect(saved.header.seed).toBe('seed-1');
    expect(saved.summary.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('start resets an earlier recording (a rematch records afresh)', () => {
    const recorder = new ReplayRecorder();
    recorder.start(header());
    recorder.record({ seq: 1, call: null });
    recorder.start(header());
    expect(recorder.build(null, { player: [], opponent: [] })!.events).toEqual([]);
  });

  it('build returns null without a started recording (nothing was saved)', () => {
    expect(new ReplayRecorder().build('win', { player: [], opponent: [] })).toBeNull();
  });

  it('stops at MAX_EVENTS and marks the replay truncated', () => {
    const recorder = new ReplayRecorder();
    recorder.start(header());
    for (let i = 1; i <= ReplayRecorder.MAX_EVENTS + 100; i++) {
      recorder.record({ seq: i, call: { m: 'wait', ms: 1 } });
    }
    const saved = recorder.build('win', { player: [], opponent: [] })!;
    expect(saved.events).toHaveLength(ReplayRecorder.MAX_EVENTS);
    expect(saved.summary.truncated).toBeTrue();
  });

  it('a reconnect snapshot becomes an event with the full view as its patch', () => {
    const recorder = new ReplayRecorder();
    recorder.start(header());
    recorder.record({ seq: 3, call: { m: 'wait', ms: 5 }, patch: { turn: 2 } });
    recorder.snapshot(view(2), 5);
    const saved = recorder.build(null, { player: [], opponent: [] })!;
    expect(saved.events.at(-1)).toEqual({ seq: 5, call: null, patch: view(2) });
    // The highest turn still counts (the snapshot carried turn 2).
    expect(saved.summary.rounds).toBe(2);
  });

  it('a snapshot behind the stream is dropped (nothing recorded past it was missed)', () => {
    const recorder = new ReplayRecorder();
    recorder.start(header());
    recorder.record({ seq: 7, call: null });
    recorder.snapshot(view(1), 5);
    const saved = recorder.build(null, { player: [], opponent: [] })!;
    expect(saved.events).toHaveLength(1);
  });

  it('discard drops the recording without saving it', () => {
    const recorder = new ReplayRecorder();
    recorder.start(header());
    recorder.record({ seq: 1, call: null });
    recorder.discard();
    expect(recorder.recording).toBeFalse();
    expect(recorder.build('win', { player: [], opponent: [] })).toBeNull();
  });
});
