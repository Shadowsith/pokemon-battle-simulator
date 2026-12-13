#!/usr/bin/env node
/**
 * L3 fuzz runner (`docs/battle-logic-check.md` §3): the same battle invariants
 * the Karma spec (`engine/fuzz.spec.ts`) checks, but for large seed counts.
 *
 *   node scripts/battle-fuzz.mjs                          # 10 000 seeds, singles + doubles
 *   node scripts/battle-fuzz.mjs --seeds=500 --format=singles
 *   node scripts/battle-fuzz.mjs --format=doubles --start=42 --seeds=1   # replay one seed
 *
 * Options: --seeds=<n> --start=<n> --format=singles|doubles|both
 *          --team-size=<n> --turn-limit=<n> --no-determinism
 *
 * The runner bundles `scripts/battle-fuzz-entry.ts` (which imports the L3
 * harness from the engine) with the repo's esbuild - a transitive dependency
 * of @angular/build - into a temp file and runs it in Node. Every failing
 * seed is printed with its invariant violations and a repro command; the
 * process exits non-zero when any seed failed.
 */
import { createRequire } from 'node:module';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The runner's CLI options (defaults live in the entry, next to the harness constants). */
function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (!match) throw new Error(`unknown argument: ${arg}`);
    const [, key, raw = ''] = match;
    if (key === 'no-determinism') {
      opts.determinism = false;
    } else {
      const value = Number(raw);
      if (!Number.isFinite(value) && key !== 'format') {
        throw new Error(`--${key} needs a number, got "${raw}"`);
      }
      opts[key === 'format' ? 'format' : key] = key === 'format' ? raw : value;
    }
  }
  return opts;
}

const args = parseArgs(process.argv.slice(2));

let esbuild;
try {
  esbuild = createRequire(path.join(repoRoot, 'package.json'))('esbuild');
} catch {
  console.error('esbuild not found in this repo - run `npm install` first (it ships with @angular/build).');
  process.exit(2);
}

const outfile = path.join(tmpdir(), `battle-fuzz-${process.pid}.mjs`);
await esbuild.build({
  entryPoints: [path.join(repoRoot, 'scripts/battle-fuzz-entry.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  nodePaths: [path.join(repoRoot, 'node_modules')],
  outfile,
  logLevel: 'silent',
});

globalThis.__BATTLE_FUZZ_ARGS__ = args;
try {
  await import(pathToFileURL(outfile).href);
} finally {
  await rm(outfile, { force: true });
}
