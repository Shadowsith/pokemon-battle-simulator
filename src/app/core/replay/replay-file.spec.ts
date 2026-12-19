import { BattleEvent } from '../battle/engine/events';
import { ReplayFileError, parseReplayFile, replayDefaultName, replayFileName, toReplayFile } from './replay-file';
import { SavedReplay } from './replay.model';

/** A minimal but complete replay, as a finished recording would build it. */
function replay(overrides: Partial<SavedReplay> = {}): SavedReplay {
  const events: BattleEvent[] = [
    { seq: 1, call: null, patch: { format: 'singles', phase: 'intro' } },
    { seq: 2, call: { m: 'wait', ms: 100 }, patch: { turn: 1 } },
  ];
  return {
    id: 'id-1',
    name: 'Glurak vs. Siegfried',
    createdAt: '2026-12-19T12:00:00.000Z',
    app: { version: '1.4.0', build: 'web' },
    header: {
      mode: 'random',
      format: 'singles',
      viewer: { side: 'player', seat: null, role: 'player' },
      trainers: {
        player: { name: 'Glurak', avatarId: 'red' },
        opponent: { name: 'Siegfried', avatarId: 'lance' },
      },
      seed: 'seed-1',
      protocol: 6,
    },
    events,
    summary: {
      outcome: 'win',
      rounds: 12,
      durationMs: 90_000,
      playerTeam: [6],
      opponentTeam: [149],
      truncated: false,
      bytes: 0,
    },
    ...overrides,
  };
}

describe('toReplayFile / parseReplayFile', () => {
  it('round-trips a replay, with the size filled in', () => {
    const file = toReplayFile(replay());
    expect(file).not.toContain('\n'); // compact JSON
    const parsed = parseReplayFile(file);
    expect(parsed.summary.bytes).toBe(file.length);
    expect(parsed.events).toEqual(replay().events);
    expect(parsed.header).toEqual(replay().header);
  });

  it('keeps unknown extra fields (forward compatible)', () => {
    const file = toReplayFile(replay());
    const enriched = JSON.parse(file);
    enriched.futureField = 'kept';
    const parsed = parseReplayFile(JSON.stringify(enriched));
    expect((parsed as unknown as Record<string, unknown>)['futureField']).toBe('kept');
  });

  it('rejects a file whose kind does not match', () => {
    const file = JSON.parse(toReplayFile(replay()));
    file.kind = 'something-else';
    expect(() => parseReplayFile(JSON.stringify(file))).toThrowError(ReplayFileError);
  });

  it('rejects a file from a newer app version', () => {
    const file = JSON.parse(toReplayFile(replay()));
    file.version = 99;
    expect(() => parseReplayFile(JSON.stringify(file))).toThrowError(ReplayFileError);
  });

  it('rejects broken JSON and a non-object payload', () => {
    expect(() => parseReplayFile('not json')).toThrowError(ReplayFileError);
    expect(() => parseReplayFile('null')).toThrowError(ReplayFileError);
    expect(() => parseReplayFile('[]')).toThrowError(ReplayFileError);
  });

  it('rejects events whose seq does not strictly increase', () => {
    const broken = replay({ events: [{ seq: 2, call: null }, { seq: 2, call: null }] });
    expect(() => parseReplayFile(toReplayFile(broken))).toThrowError(ReplayFileError);
  });

  it('rejects an event whose call does not name its method', () => {
    const broken = replay({
      events: [{ seq: 1, call: { notM: 'wait' } as unknown as BattleEvent['call'] }],
    });
    expect(() => parseReplayFile(toReplayFile(broken))).toThrowError(ReplayFileError);
  });

  it('rejects a header without a valid viewer', () => {
    const broken = replay();
    (broken.header.viewer as unknown as Record<string, unknown>)['side'] = 'middle';
    expect(() => parseReplayFile(toReplayFile(broken))).toThrowError(ReplayFileError);
  });
});

describe('replayFileName', () => {
  it('slugs the name and adds the day', () => {
    const name = replayFileName('Glurak vs. Siegfried', new Date('2026-12-19T15:00:00'));
    expect(name).toBe('replay-glurak-vs-siegfried-2026-12-19.crply');
  });

  it('german umlauts are transliterated, other characters become dashes', () => {
    expect(replayFileName('Ä Ö Ü ß!', new Date('2026-01-02'))).toBe('replay-ae-oe-ue-ss-2026-01-02.crply');
  });

  it('an empty name still yields a valid file name', () => {
    expect(replayFileName('???', new Date('2026-01-02'))).toBe('replay-battle-2026-01-02.crply');
  });
});

describe('replayDefaultName', () => {
  it('joins both trainers', () => {
    expect(replayDefaultName('Glurak', 'Siegfried')).toBe('Glurak vs. Siegfried');
  });
});
