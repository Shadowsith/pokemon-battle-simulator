import { MinigameDifficulty } from '../minigame-types';

/** All tunables of "Kerbenschnitt" in one place (docs/minigames-concept.md, 1.4 A). */
export const CUT = {
  durationMs: 45_000,
  button: 'main',
  /** One log slides across its lane in this time; its mark crosses the centre line halfway. */
  slideMs: 1500,
  /** Scoring windows around the exact mark crossing (ms). */
  perfectMs: 90,
  goodMs: 220,
  /** A tap farther than this from any mark just whiffs (no log is consumed). */
  whiffMs: 450,
  scorePerfect: 2,
  scoreGood: 1,
  /** Taps closer together than this are not counted (bouncing finger, double events). */
  minTapIntervalMs: 40,
  /** No log crosses the line in the first / last moments of the round. */
  leadInMs: 1000,
  tailMs: 400,
  /** Pause between two logs in one lane: [min, max] at the start and at the end of the round. */
  gapStartMs: [1500, 2400] as const,
  gapEndMs: [800, 1400] as const,
  /** Bug / grass Pokémon that cut with claws: Oddish, Scyther, Pinsir, Paras. */
  speciesPool: [43, 123, 127, 46],
} as const;

/**
 * NPC behaviour per difficulty. `errMs` is the timing error added to the mark
 * crossing (negative = early); `miss` skips the log entirely.
 */
export const CUT_NPC: Record<
  MinigameDifficulty,
  { errMs: [number, number]; miss: number }
> = {
  easy: { errMs: [-380, 380], miss: 0.3 },
  normal: { errMs: [-200, 200], miss: 0.15 },
  hard: { errMs: [-80, 80], miss: 0.05 },
};
