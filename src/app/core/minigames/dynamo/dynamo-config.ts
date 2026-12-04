import { MinigameDifficulty } from '../minigame-types';

/** All tunables of "Dynamo" in one place (docs/minigames-concept.md, 1.2). */
export const DYNAMO = {
  durationMs: 45_000,
  /** Charge range 0..maxCharge. */
  maxCharge: 100,
  /** Charge added by one counted tap. */
  chargePerTap: 4,
  /** Leak per second = leakBase + leakFactor * charge, so a pause always costs energy. */
  leakBase: 10,
  leakFactor: 0.25,
  /** Taps closer together than this are not counted (bouncing finger, double events). */
  minTapIntervalMs: 40,
  /** Lamp tower: one lamp per `maxCharge / lamps` charge. */
  lamps: 10,
  /** Energy per second at full charge; score = integral of charge over time, scaled. */
  energyPerSecondAtFull: 100,
  /** Button id. */
  button: 'main',
  /** Electric Pokémon a seat can pick (Pikachu, Voltorb, Magnemite, Elekid, Pachirisu, Emolga, Dedenne, Plusle, Minun). */
  speciesPool: [25, 100, 81, 239, 417, 587, 702, 311, 312],
} as const;

/** NPC tapping speed per difficulty (taps per second, range rolled per NPC and round). */
export const DYNAMO_NPC: Record<
  MinigameDifficulty,
  { rate: [number, number]; jitter: number; fatigue: number; breakChance: number }
> = {
  easy: { rate: [3.8, 5.0], jitter: 0.35, fatigue: 0.18, breakChance: 0.012 },
  normal: { rate: [5.4, 6.6], jitter: 0.25, fatigue: 0.12, breakChance: 0.006 },
  hard: { rate: [7.2, 8.6], jitter: 0.18, fatigue: 0.08, breakChance: 0.002 },
};
