import { MinigameDifficulty } from '../minigame-types';

/** All tunables of "Hypnose-Pendel" in one place (docs/minigames-concept.md, 1.4 A). */
export const SNORE = {
  durationMs: 45_000,
  button: 'main',
  /**
   * The pendulum: angle in degrees, `maxAngleDeg * cos(2*pi*t/periodMs)`, so it
   * starts at the right edge and crosses the centre every `periodMs / 2`.
   */
  periodMs: 2400,
  maxAngleDeg: 50,
  /** Tap window: |angle| <= windowDeg counts as a snore hit, anything else sleeps the tapper. */
  windowDeg: 9,
  /** Taps closer together than this are not counted (bouncing finger, double events). */
  minTapIntervalMs: 40,
  /** A sleeping Pokémon wakes after `wakeTaps` mashes or `sleepMaxMs`, whatever comes first. */
  wakeTaps: 6,
  sleepMaxMs: 3200,
  /** Points per snore hit (tap inside the centre window). */
  scoreSnore: 1,
  /** Sleeping Pokémon: Drowzee, Hypno, Natu, Jigglypuff. */
  speciesPool: [96, 97, 177, 39],
} as const;

/**
 * NPC behaviour per difficulty. `reactMs` is the error added to the predicted
 * centre crossing (negative = taps early); `miss` skips the tap entirely;
 * `wakeRate` is the mashing speed while asleep (taps per second).
 */
export const SNORE_NPC: Record<
  MinigameDifficulty,
  { reactMs: [number, number]; miss: number; wakeRate: [number, number]; jitter: number }
> = {
  easy: { reactMs: [-170, 210], miss: 0.3, wakeRate: [3.5, 5.5], jitter: 0.35 },
  normal: { reactMs: [-90, 110], miss: 0.15, wakeRate: [5.5, 8], jitter: 0.25 },
  hard: { reactMs: [-40, 50], miss: 0.05, wakeRate: [8, 12], jitter: 0.15 },
};
