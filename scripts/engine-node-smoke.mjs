#!/usr/bin/env node
/**
 * Node readiness smoke test for the shared battle engine (online-server plan,
 * W1-A): bundles the L3 fuzz harness
 * (`src/app/core/battle/engine/testing/invariants.ts`) with the repo's
 * esbuild - packages kept external, exactly like the dedicated server will
 * bundle the shared code - and runs its `runFuzzBattle` in plain Node.
 *
 * Seeds 1-20 in singles and doubles, each seed played twice (the harness's
 * determinism mode): the run fails on any invariant violation or when the
 * two runs of a seed produce different logs.
 *
 *   node scripts/engine-node-smoke.mjs
 *
 * Exit 0 with a summary line when every battle is clean and deterministic,
 * exit 1 with one `FAIL <format>-<seed>` block per failing seed.
 */
import { createRequire } from 'node:module';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The L3 fuzz harness entry (exports `runFuzzBattle`). */
const HARNESS_ENTRY = path.join(repoRoot, 'src/app/core/battle/engine/testing/invariants.ts');

/** Seeds per format (played twice each, singles and doubles). */
const SEEDS = 20;

/** The bundle keeps packages external, so Node must resolve them: link the
 * repo's node_modules into the temp dir (bare specifiers resolve from the
 * importing file, which lives in os.tmpdir()). */
function linkNodeModules(tmpDir) {
  const target = path.join(tmpDir, 'node_modules');
  const source = path.join(repoRoot, 'node_modules');
  return symlink(source, target, process.platform === 'win32' ? 'junction' : 'dir');
}

let esbuild;
try {
  esbuild = createRequire(path.join(repoRoot, 'package.json'))('esbuild');
} catch {
  console.error('esbuild not found in this repo - run `npm install` first (it ships with @angular/build).');
  process.exit(2);
}

const tmpDir = await mkdtemp(path.join(tmpdir(), 'engine-node-smoke-'));
let failures = 0;
try {
  const outfile = path.join(tmpDir, 'invariants.mjs');
  await esbuild.build({
    entryPoints: [HARNESS_ENTRY],
    bundle: true,
    packages: 'external',
    platform: 'node',
    format: 'esm',
    outfile,
    logLevel: 'silent',
  });
  await linkNodeModules(tmpDir);

  const { runFuzzBattle } = await import(pathToFileURL(outfile).href);
  const formats = ['singles', 'doubles'];
  const started = Date.now();
  let ran = 0;
  for (const format of formats) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const name = `${format}-${seed}`;
      const result = await runFuzzBattle({ seed: name, format, determinism: true });
      ran++;
      if (result.violations.length) {
        failures++;
        console.error(`FAIL ${name}: ${result.violations.slice(0, 5).join(' | ')}`);
      }
    }
  }
  const secs = ((Date.now() - started) / 1000).toFixed(0);
  console.log(
    `engine-node-smoke: ${ran} battles (singles + doubles, seeds 1-${SEEDS}, ` +
      `each played twice), ${failures} failed, ${secs}s`,
  );
} finally {
  await rm(tmpDir, { recursive: true, force: true });
}
process.exitCode = failures ? 1 : 0;
