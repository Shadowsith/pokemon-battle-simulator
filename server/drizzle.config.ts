/**
 * drizzle-kit configuration (docs/multiplayer-server-concept.md, "B. Server").
 *
 * `generate` compares `src/db/schema.ts` against the latest snapshot in
 * `drizzle/meta/` and writes a numbered `.sql` file; `casing: 'snake_case'`
 * makes it emit snake_case DDL for the camelCase schema. The database itself
 * is only ever changed by those committed migration files — never by
 * `drizzle-kit push` (not even locally).
 *
 * Generate through `npm run db:generate -- --name=<what_changed>`: the wrapper
 * `scripts/db-generate.mjs` runs drizzle-kit and then renumbers the new file to
 * the project's `001_` / `002_` scheme (drizzle-kit itself only knows 4-digit
 * and timestamp prefixes).
 */

import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  migrations: {
    table: '__drizzle_migrations',
    prefix: 'index',
  },
  dbCredentials: {
    url: process.env['DATABASE_FILE'] ?? './data/pkmn-clash.db',
  },
  strict: true,
  verbose: true,
});
