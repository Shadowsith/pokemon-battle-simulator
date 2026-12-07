import { MinigameDifficulty } from '../minigame-types';

/** All tunables of "Zählparade" in one place (docs/minigames-concept.md, 1.4 A). */
export const STAMPEDE = {
  durationMs: 45_000,
  button: 'main',
  /** One parade member crosses the band in this time. */
  crossMs: 3400,
  /** No member enters in the first / last moments of the round. */
  leadInMs: 1500,
  tailMs: 3400,
  /** Pause between two members: [min, max] at the start and at the end of the round. */
  gapStartMs: [1400, 2000] as const,
  gapEndMs: [700, 1100] as const,
  /** Taps closer together than this are not counted (bouncing finger, double events). */
  minTapIntervalMs: 40,
  /** Approximate share of the target species in the parade, clamped to [minTarget, maxTarget]. */
  targetShare: 0.25,
  minTarget: 4,
  maxTarget: 12,
  /** Rating: closeness points (`countBase - |taps - actual|`), an exact count adds the bonus. */
  countBase: 10,
  exactBonus: 5,
  /** The parade species (also the pickable pool): Bisasam, Schiggy, Pikachu, Pummeluff, Mauzi, Enton, Karpador, Evoli. */
  speciesPool: [1, 7, 25, 39, 52, 54, 129, 133],
} as const;

/**
 * NPC behaviour per difficulty. The brain counts every target species that
 * passes the middle of the band; `acc` is the chance it actually taps for it
 * (missing one = miscounting by one).
 */
export const STAMPEDE_NPC: Record<MinigameDifficulty, { acc: number }> = {
  easy: { acc: 0.5 },
  normal: { acc: 0.72 },
  hard: { acc: 0.92 },
};
