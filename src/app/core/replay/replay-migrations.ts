import { SavedReplay } from './replay.model';
import { REPLAY_FILE_VERSION } from './replay-file';

/**
 * Lifts older replay files to the current shape. One step per file-format
 * bump (`v1 → v2`, `v2 → v3` …); an old file is walked up the chain on import
 * and on load from storage. Event-contract changes keyed by
 * `header.protocol` land here too (see "Versioning" in the concept).
 */
export class ReplayMigrator {
  /** Step `n` lifts a file of version `n` to `n + 1`. */
  private readonly steps = new Map<number, (replay: SavedReplay) => SavedReplay>();

  /**
   * Registers the step from file version `from` to `from + 1`. Registration
   * happens once at module load (`registerSteps`), so a migration is plain
   * data the tests can walk.
   */
  register(from: number, step: (replay: SavedReplay) => SavedReplay): void {
    this.steps.set(from, step);
  }

  /**
   * `true` when the file version needs a migration this build knows.
   * A version newer than {@link REPLAY_FILE_VERSION} is never migratable.
   */
  needsMigration(version: number): boolean {
    return version >= 1 && version < REPLAY_FILE_VERSION;
  }

  /**
   * Walks a parsed file of `version` up to the current shape. A step may
   * return a changed copy; the chain is applied in order.
   */
  migrate(replay: SavedReplay, version: number): SavedReplay {
    let current = replay;
    for (let v = version; v < REPLAY_FILE_VERSION; v++) {
      const step = this.steps.get(v);
      if (!step) break; // no step registered: the file already fits this build's subset
      current = step(current);
    }
    return current;
  }
}

/** The app's migrator with every registered step (currently only v1, the initial format). */
export const replayMigrator = new ReplayMigrator();
