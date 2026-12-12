import type { BattleFormat } from '../src/app/core/battle/battle-format';
import {
  FUZZ_TEAM_SIZE,
  FUZZ_TURN_LIMIT,
  runFuzzBattle,
} from '../src/app/core/battle/engine/testing/invariants';

/**
 * The fuzz runner's entry point, bundled and executed by
 * `scripts/battle-fuzz.mjs` (esbuild) - not run directly. Reads its options
 * from the `__BATTLE_FUZZ_ARGS__` global the runner installs, plays every
 * seed through the same L3 harness the Karma spec uses and prints each
 * failing seed with its invariant violations plus a repro command.
 */

interface FuzzArgs {
  seeds: number;
  start: number;
  format: 'singles' | 'doubles' | 'both';
  teamSize: number;
  turnLimit: number;
  determinism: boolean;
}

const DEFAULT_ARGS: FuzzArgs = {
  seeds: 10_000,
  start: 0,
  format: 'both',
  teamSize: FUZZ_TEAM_SIZE,
  turnLimit: FUZZ_TURN_LIMIT,
  determinism: true,
};

async function main(): Promise<void> {
  const args: FuzzArgs = {
    ...DEFAULT_ARGS,
    ...((globalThis as { __BATTLE_FUZZ_ARGS__?: Partial<FuzzArgs> }).__BATTLE_FUZZ_ARGS__ ?? {}),
  };
  const formats: BattleFormat[] =
    args.format === 'both' ? ['singles', 'doubles'] : [args.format];

  let ran = 0;
  let failures = 0;
  let timeouts = 0;
  const started = Date.now();

  for (const format of formats) {
    for (let i = args.start; i < args.start + args.seeds; i++) {
      const seed = `${format}-${i}`;
      const result = await runFuzzBattle({
        seed,
        format,
        teamSize: args.teamSize,
        turnLimit: args.turnLimit,
        determinism: args.determinism,
      });
      ran++;
      if (result.timedOut) timeouts++;
      if (result.violations.length) {
        failures++;
        console.error(`FAIL ${seed}: ${result.violations.slice(0, 5).join(' | ')}`);
        console.error(`     repro: node scripts/battle-fuzz.mjs --format=${format} --start=${i} --seeds=1`);
      }
      if (ran % 250 === 0) {
        const secs = ((Date.now() - started) / 1000).toFixed(0);
        console.log(`... ${ran} battles: ${failures} failing, ${timeouts} hit the turn limit, ${secs}s`);
      }
    }
  }

  const secs = ((Date.now() - started) / 1000).toFixed(0);
  console.log(
    `done: ${ran} battles (${formats.join(' + ')}), ${failures} failed, ` +
      `${timeouts} hit the turn limit of ${args.turnLimit}, ${secs}s`,
  );
  process.exitCode = failures ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
