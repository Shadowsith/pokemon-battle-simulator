import { SavedReplay } from './replay.model';
import { REPLAY_FILE_VERSION } from './replay-file';
import { ReplayMigrator } from './replay-migrations';

/** A minimal but complete replay, as a finished recording would build it. */
function replay(): SavedReplay {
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
    events: [{ seq: 1, call: null, patch: { format: 'singles', phase: 'intro' } }],
    summary: {
      outcome: 'win',
      rounds: 12,
      durationMs: 90_000,
      playerTeam: [6],
      opponentTeam: [149],
      truncated: false,
      bytes: 0,
    },
  };
}

describe('ReplayMigrator', () => {
  it('knows that the current file version needs no migration', () => {
    const migrator = new ReplayMigrator();
    expect(migrator.needsMigration(REPLAY_FILE_VERSION)).toBeFalse();
    expect(migrator.needsMigration(REPLAY_FILE_VERSION + 1)).toBeFalse();
  });

  it('walks a file up the registered chain', () => {
    const migrator = new ReplayMigrator();
    const step1 = (r: SavedReplay) => ({ ...r, name: `${r.name} (v2)` });
    const step2 = (r: SavedReplay) => ({ ...r, name: `${r.name} (v3)` });
    migrator.register(1, step1);
    migrator.register(2, step2);

    const migrated = migrator.migrate(replay(), 1);
    expect(migrated.name).toBe('Glurak vs. Siegfried (v2) (v3)');
  });

  it('a version without a registered step passes through unchanged', () => {
    const migrator = new ReplayMigrator();
    expect(migrator.migrate(replay(), 1)).toEqual(replay());
  });
});
