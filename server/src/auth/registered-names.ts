/**
 * Which nicknames belong to accounts (docs/multiplayer-server-concept.md,
 * "Login modes").
 *
 * The lobby computes unique display names synchronously, so it cannot query
 * the database per join. This class keeps the folded nicknames in memory and
 * refreshes them in the background: `get()` always answers from the snapshot
 * and schedules a reload when it is older than `ttlMs`. Logins and deletions
 * update it immediately, so a freshly taken name is blocked at once.
 */

import type { UserService } from './user-service';

/** Default lifetime of the snapshot; a login also updates it directly. */
export const DEFAULT_REGISTERED_NAMES_TTL_MS = 60_000;

/** In-memory set of registered (folded) nicknames. */
export class RegisteredNames {
  private folded = new Set<string>();
  private loadedAt = 0;
  private loading: Promise<void> | undefined;

  constructor(
    private readonly users: UserService,
    private readonly ttlMs: number = DEFAULT_REGISTERED_NAMES_TTL_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** The current snapshot; triggers a background refresh when stale. */
  get(): ReadonlySet<string> {
    if (this.now() - this.loadedAt >= this.ttlMs) void this.refresh();
    return this.folded;
  }

  /** Reloads the snapshot from the database (errors keep the old one). */
  async refresh(): Promise<void> {
    if (this.loading !== undefined) return this.loading;
    this.loading = (async () => {
      try {
        this.folded = new Set(this.users.allFoldedNicknames());
        this.loadedAt = this.now();
      } catch {
        // Keep the previous snapshot; the next call retries.
      } finally {
        this.loading = undefined;
      }
    })();
    return this.loading;
  }

  /** Blocks a name immediately (after a login created the account). */
  add(folded: string): void {
    this.folded.add(folded);
  }

  /** Frees a name immediately (after the account was deleted). */
  remove(folded: string): void {
    this.folded.delete(folded);
  }
}
