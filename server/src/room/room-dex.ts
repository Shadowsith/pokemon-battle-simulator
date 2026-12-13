/**
 * The server's learnset table (plan online-server.md, W1-A / W2-B):
 * `public/assets/data/learnsets-gen6.json` read with `fs`, once, and adapted
 * into the shared `DexSource` that `validateTeam(strict)` expects.
 *
 * Path resolution (REVIEW-OS-W2-code M2): under `tsx` the module lives at
 * `server/src/room/`, so the `import.meta.url`-relative path works; the
 * esbuild bundle `server/dist/main.js` sits one directory shallower, so the
 * same expression would escape the repo. {@link resolveLearnsetsPath} tries,
 * in order: `LEARNSETS_PATH` (explicit file), `DATA_DIR/assets/data/…`, the
 * module-relative path, `<cwd>/public/…` (repo root) and `<cwd>/../public/…`
 * (`server/` as cwd, the bundled build), and picks the first that exists.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tableDexSource, type DexSource } from '../../../src/app/core/multiplayer/dex-source';

/** File name of the learnset JSON inside the data directory. */
export const LEARNSETS_FILE = 'assets/data/learnsets-gen6.json';

/** Module-relative default location (correct under `tsx`: `server/src/room/`). */
export const LEARNSETS_URL = new URL(`../../../public/${LEARNSETS_FILE}`, import.meta.url);

/** The learnset table plus the {@link DexSource} view of it. */
export interface Learnsets {
  /** Species id → @pkmn/sim move ids (the team builder's scope). */
  readonly table: Readonly<Record<string, readonly string[]>>;
  /** The same table as a `DexSource` for `validateTeam(strict)`. */
  readonly dex: DexSource;
  /** Every species id in the table (the server's NPC species pool). */
  readonly speciesIds: readonly string[];
}

export interface ResolveLearnsetsOptions {
  /** Explicit data directory (config `DATA_DIR`). */
  dataDir?: string;
  /** `LEARNSETS_PATH` environment override (an explicit file path). */
  learnsetsPath?: string;
  /** Defaults to `process.cwd()` (the bundled build runs from `server/`). */
  cwd?: string;
  /** Defaults to this module's URL (correct under `tsx`). */
  moduleUrl?: string;
}

/**
 * Resolves the learnsets file for both layouts (ts source and bundled dist).
 * Throws when no candidate exists.
 */
export function resolveLearnsetsPath(options: ResolveLearnsetsOptions = {}): string {
  const moduleUrl = options.moduleUrl ?? import.meta.url;
  const cwd = options.cwd ?? process.cwd();
  const candidates = [
    ...(options.learnsetsPath !== undefined ? [options.learnsetsPath] : []),
    ...(options.dataDir !== undefined ? [join(options.dataDir, LEARNSETS_FILE)] : []),
    fileURLToPath(new URL(`../../../public/${LEARNSETS_FILE}`, moduleUrl)),
    join(cwd, 'public', LEARNSETS_FILE),
    join(cwd, '..', 'public', LEARNSETS_FILE),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`learnsets file not found; tried: ${candidates.join(', ')}`);
}

/** Module-level cache: the file is read once per process. */
let cached: Promise<Learnsets> | null = null;

/**
 * Loads the learnset table (once per process). `path` overrides the resolved
 * file for tests.
 */
export function loadLearnsets(path: string = resolveLearnsetsPath({
  learnsetsPath: process.env['LEARNSETS_PATH'],
  dataDir: process.env['DATA_DIR'],
})): Promise<Learnsets> {
  cached ??= readFile(path, 'utf8').then((raw) => {
    const table = JSON.parse(raw) as Record<string, readonly string[]>;
    return {
      table,
      dex: tableDexSource(table),
      speciesIds: Object.keys(table),
    };
  });
  return cached;
}
