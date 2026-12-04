import { MinigameDifficulty } from '../minigame-types';

/** All tunables of "Steinschlag" in one place (docs/minigames-concept.md, 1.1). */
export const HARDEN = {
  durationMs: 45_000,
  button: 'main',
  /** Härte-Leiste: 0..maxGauge, drains while hard, refills while soft. */
  maxGauge: 100,
  drainPerSecond: 40,
  refillPerSecond: 25,
  /** Forced soft time after the gauge ran empty. */
  exhaustedMs: 1500,
  /** Stun after a rock hit a soft Pokémon (cannot brace). */
  stunMs: 1000,
  /** Bracing in the last `perfectMs` before impact scores the perfect bonus. */
  perfectMs: 150,
  scoreBlock: 1,
  scorePerfect: 2,
  scoreHit: -1,
  /** Shadow warning before impact: from `warnStartMs` at the start down to `warnEndMs` at the end. */
  warnStartMs: 1400,
  warnEndMs: 900,
  /** Pause between two volleys: [min, max] at the start and at the end of the round. */
  gapStartMs: [1600, 2600] as const,
  gapEndMs: [1000, 1700] as const,
  /** No rock lands in the first / last moments of the round. */
  leadInMs: 1200,
  tailMs: 400,
  /** Two-lane volleys from this point, all four lanes in the last `allLanesFromEndMs`. */
  doubleFromMs: 15_000,
  doubleChance: 0.35,
  allLanesFromEndMs: 10_000,
  allLanesChance: 0.25,
  /** Decoy pebble showers (look like a rock, do nothing) from this point. */
  decoyFromMs: 25_000,
  decoyChance: 0.2,
  /** Pokémon that learn Härtner and sit still: Metapod, Kakuna, Silcoon, Cascoon, Spewpa, Geodude, Kabuto. */
  speciesPool: [11, 14, 266, 268, 665, 74, 140],
} as const;

/** NPC behaviour per difficulty. Lead = how long before impact it braces. */
export const HARDEN_NPC: Record<
  MinigameDifficulty,
  { miss: number; leadMs: [number, number]; fooled: number; holdAfterMs: [number, number] }
> = {
  easy: { miss: 0.25, leadMs: [150, 650], fooled: 0.7, holdAfterMs: [120, 400] },
  normal: { miss: 0.1, leadMs: [90, 420], fooled: 0.45, holdAfterMs: [80, 260] },
  hard: { miss: 0.04, leadMs: [50, 240], fooled: 0.2, holdAfterMs: [50, 160] },
};
