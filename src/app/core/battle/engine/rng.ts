/**
 * Seedable RNG for the headless battle engine. The engine never calls
 * `Math.random` directly; it uses an injected `rng` so that the same seed
 * and the same commands always produce the same event stream (tests,
 * replays, and the host-authoritative multiplayer sync all rely on this).
 */

/** A random source with `Math.random`'s contract: floats in [0, 1). */
export type Rng = () => number;

/** FNV-1a hash of a string, used to turn a text seed into a 32-bit number. */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * mulberry32: tiny, fast, deterministic PRNG. Returns a function producing
 * floats in [0, 1), mirroring `Math.random`'s contract.
 */
export function seededRng(seed: number | string): () => number {
  let a = typeof seed === 'string' ? hashSeed(seed) : seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A fresh random seed for a new multiplayer battle (host picks it). */
export function randomSeed(): string {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
}
