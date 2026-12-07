import { MinigameDifficulty } from '../minigame-types';

/** All tunables of "Zugriff" in one place (docs/minigames-concept.md, 1.4 A). */
export const GRAB = {
  durationMs: 45_000,
  button: 'main',
  /** How long a cover stays open: [start, end] over the round (ms). */
  revealStartMs: 1100,
  revealEndMs: 700,
  /** Pause between two reveals in one lane: [min, max] at the start and at the end. */
  gapStartMs: [1500, 2400] as const,
  gapEndMs: [900, 1500] as const,
  /** No cover lifts in the first / last moments of the round. */
  leadInMs: 1200,
  tailMs: 400,
  /** Chance that a reveal is a decoy instead of a berry (rises slightly late). */
  decoyChance: 0.3,
  decoyChanceLate: 0.42,
  decoyFromMs: 25_000,
  scoreBerry: 1,
  scoreDecoy: -1,
  /** Stun after grabbing a decoy (cannot grab). */
  stunMs: 900,
  /** Taps closer together than this are not counted. */
  minTapIntervalMs: 40,
  /** The decoy under a cover: a Voltorb. */
  decoySpecies: 100,
  /** Hungry Pokémon: Eevee, Meowth, Lickitung, Snubbull. */
  speciesPool: [133, 52, 108, 209],
} as const;

/**
 * NPC behaviour per difficulty. `reactMs` = delay after the cover lifts before
 * it taps a berry; `miss` = chance to ignore a berry; `fooled` = chance to tap
 * a decoy.
 */
export const GRAB_NPC: Record<
  MinigameDifficulty,
  { reactMs: [number, number]; miss: number; fooled: number }
> = {
  easy: { reactMs: [350, 750], miss: 0.25, fooled: 0.55 },
  normal: { reactMs: [200, 480], miss: 0.12, fooled: 0.3 },
  hard: { reactMs: [90, 260], miss: 0.04, fooled: 0.12 },
};
