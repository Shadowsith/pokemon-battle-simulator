/**
 * The server's SQLite database: one file, opened once per process, migrated
 * before the server starts listening (docs/multiplayer-server-concept.md,
 * section "B. Server").
 *
 * Why SQLite: accounts, sessions and (later) match statistics are a few small
 * writes per minute, while the load of this server is the battles — and those
 * live in memory. A single database file needs no second container, no
 * network round trip and no separate backup job. The schema is written for
 * Postgres as well (`drizzle-orm` supports both dialects), so moving over
 * later is a driver change plus one migration run, not a rewrite.
 *
 * Two layouts resolve the migrations folder: under `tsx` the module lives in
 * `server/src/db/` (module-relative `../../drizzle`), the esbuild bundle runs
 * as `dist/main.js` with the server package as cwd, so `<cwd>/drizzle` (the
 * Docker image, `WORKDIR /app`) is the candidate that hits there.
 */

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';

/** The Drizzle instance every repository uses. */
export type ServerOrm = BetterSQLite3Database<typeof schema>;

/** Default database file, relative to the server package (or Docker's `/app`). */
export const DEFAULT_DATABASE_FILE = 'data/pkmn-clash.db';

/** Folder holding the generated migrations, relative to the server package. */
export const MIGRATIONS_FOLDER = 'drizzle';

export interface OpenDatabaseOptions {
  /** Defaults to this module's URL (correct under `tsx`). */
  moduleUrl?: string;
  /** Defaults to `process.cwd()` (the bundle runs with the package as cwd). */
  cwd?: string;
}

/**
 * Resolves the migrations folder for both layouts. The explicit
 * `migrationsDir` option wins, then the module-relative path, then
 * `<cwd>/drizzle` and `<cwd>/../drizzle`. Throws when no candidate exists.
 */
export function resolveMigrationsFolder(
  options: OpenDatabaseOptions & { migrationsDir?: string } = {},
): string {
  const moduleUrl = options.moduleUrl ?? import.meta.url;
  const cwd = options.cwd ?? process.cwd();
  const candidates = [
    ...(options.migrationsDir !== undefined ? [options.migrationsDir] : []),
    fileURLToPath(new URL(`../../${MIGRATIONS_FOLDER}`, moduleUrl)),
    join(cwd, MIGRATIONS_FOLDER),
    join(cwd, '..', MIGRATIONS_FOLDER),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'meta', '_journal.json'))) return candidate;
  }
  throw new Error(`migrations folder not found; tried: ${candidates.join(', ')}`);
}

/** An open database: the ORM plus lifecycle control. */
export class ServerDatabase {
  private closed = false;

  private constructor(
    /** Drizzle instance bound to the schema (`casing: 'snake_case'`). */
    readonly orm: ServerOrm,
    private readonly sqlite: BetterSqlite3.Database,
    /** The file it was opened from (or `:memory:`). */
    readonly file: string,
  ) {}

  /**
   * Opens (and creates) the database file. `:memory:` opens a throwaway
   * database, which the specs use. Applies the pragmas this server relies on:
   * WAL (readers do not block the writer), `foreign_keys` (Drizzle's
   * `on delete cascade` is a foreign key), and a busy timeout so a concurrent
   * writer waits instead of failing with SQLITE_BUSY.
   */
  static open(file: string = DEFAULT_DATABASE_FILE): ServerDatabase {
    const inMemory = file === ':memory:';
    if (!inMemory) mkdirSync(dirname(file), { recursive: true });
    const sqlite = new BetterSqlite3(file);
    if (!inMemory) sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
    const orm = drizzle(sqlite, { schema, casing: 'snake_case' });
    return new ServerDatabase(orm, sqlite, file);
  }

  /**
   * Applies every pending migration in `server/drizzle/` inside one
   * transaction; applied ones are recorded in `__drizzle_migrations`. Run
   * before the server accepts connections, so a broken migration keeps the old
   * container running instead of serving against a half-migrated schema.
   */
  migrate(folder: string = resolveMigrationsFolder()): void {
    migrate(this.orm, { migrationsFolder: folder });
  }

  /** Closes the file handle; further queries throw. Safe to call twice. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.sqlite.close();
  }
}
