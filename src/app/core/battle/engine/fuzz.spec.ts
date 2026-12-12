import { BattleFormat } from '../battle-format';
import {
  FUZZ_SEEDS_PER_FORMAT,
  FUZZ_TEAM_SIZE,
  FUZZ_TURN_LIMIT,
  runFuzzBattle,
} from './testing/invariants';

/**
 * L3 fuzz spec (`docs/battle-logic-check.md` §3): AI vs AI over random NPC
 * teams, singles and doubles, with the battle invariants checked after every
 * presenter event and each seed replayed once (the same seed must give the
 * same log, line by line).
 *
 * This Karma sample runs 50 seeds per format. Large runs use the Node runner,
 * which prints every failing seed and its violations:
 *
 *   node scripts/battle-fuzz.mjs --seeds=10000
 *
 * A single failing seed replays in isolation with its number:
 *
 *   node scripts/battle-fuzz.mjs --format=singles --start=42 --seeds=1
 */
const FORMATS: BattleFormat[] = ['singles', 'doubles'];

/**
 * Regression seeds: the four seeds of the 20 000-battle run
 * (`node scripts/battle-fuzz.mjs --seeds=10000`) that drove PP below 0 before
 * the engine had Struggle - a PP-tracked Pokémon with no usable move kept
 * "using" a 0-PP move. They run with the normal seed set now and must stay
 * clean.
 */
const REGRESSION_SEEDS: [BattleFormat, number][] = [
  ['singles', 111],
  ['singles', 2796],
  ['doubles', 2455],
  ['doubles', 3435],
];

describe('battle fuzz (L3: AI battles under invariants)', () => {
  for (const format of FORMATS) {
    const seeds = [
      ...Array.from({ length: FUZZ_SEEDS_PER_FORMAT }, (_, i) => `${format}-${i}`),
      ...REGRESSION_SEEDS.filter(([f]) => f === format).map(([f, i]) => `${f}-${i}`),
    ];

    for (const seed of seeds) {
      it(`${format} seed "${seed}" keeps every invariant and replays identically`, async () => {
        const result = await runFuzzBattle({
          seed,
          format,
          teamSize: FUZZ_TEAM_SIZE,
          turnLimit: FUZZ_TURN_LIMIT,
          determinism: true,
        });
        expect(result.violations)
          .withContext(`seed "${seed}" violations: ${result.violations.join(' | ')}`)
          .toEqual([]);
        expect(result.outcome)
          .withContext(`seed "${seed}" never reached a result`)
          .not.toBeNull();
      });
    }
  }
});
