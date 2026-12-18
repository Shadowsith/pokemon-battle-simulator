#!/usr/bin/env node
/**
 * Generates a migration and renumbers it to the project's file scheme.
 *
 *   npm run db:generate -- --name=create_user_tbl     # from schema changes
 *   npm run db:generate:custom -- --name=seed_seasons # empty file to fill in
 *
 * drizzle-kit writes `0000_<name>.sql` (prefix `index`, four digits, zero
 * based). The project wants `001_<name>.sql`: one-based, three digits, so the
 * order is obvious in a file listing and in review. drizzle-kit has no such
 * prefix, so this wrapper runs it unchanged and then renames the new
 * migration file and its `meta/_journal.json` tag. Nothing else is touched:
 * the SQL, the snapshots and the recorded hashes stay exactly as generated.
 *
 * Renaming is safe because the migrator reads `journal.entries[].tag` to find
 * `<tag>.sql`; it never derives the name from the folder listing.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(serverDir, 'drizzle');
const journalPath = join(migrationsDir, 'meta', '_journal.json');

/** Runs drizzle-kit with the arguments this script was called with. */
function runDrizzleKit(args) {
  const bin = join(serverDir, 'node_modules', 'drizzle-kit', 'bin.cjs');
  const result = spawnSync(process.execPath, [bin, 'generate', ...args], {
    cwd: serverDir,
    stdio: 'inherit',
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/**
 * Renames every migration whose tag is not `<three digits>_<name>` and points
 * the journal at the new name. Idempotent: an already correct journal is left
 * alone, so a failed rename can simply be re-run.
 */
function renumberMigrations() {
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  let changed = false;
  for (const entry of journal.entries) {
    const match = /^(\d{4})_(.+)$/.exec(entry.tag);
    if (match === null) continue; // already in the 3-digit scheme (or custom)
    const nextTag = `${String(entry.idx + 1).padStart(3, '0')}_${match[2]}`;
    renameSync(join(migrationsDir, `${entry.tag}.sql`), join(migrationsDir, `${nextTag}.sql`));
    entry.tag = nextTag;
    changed = true;
    process.stdout.write(`renamed ${match[1]}_${match[2]}.sql -> ${nextTag}.sql\n`);
  }
  if (changed) writeFileSync(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
}

runDrizzleKit(process.argv.slice(2));
renumberMigrations();
