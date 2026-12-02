import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/**
 * Battle sounds that aren't moves (rendered to assets/sounds/misc/free/).
 * Timings follow MoveAnimationService.playSendOut / playRecall.
 */
export const MISC = {
  /**
   * playSendOut, from the moment the ball lands (flash bursts 0-0.34 s, peak at
   * 0.12 s; sprite grows in 0.34-0.72 s): a snappy latch click and airy pop,
   * a bright upward zip with glitter as the light bursts out, then a soft
   * shimmering chord while the Pokémon appears.
   */
  ball_open: () => {
    const s = new MoveSfx(1.1, 0xba11);
    // latch springs open
    s.noise(0, 0.03, { clock: () => 16000, gain: env.decay(0.5, 1), short: true });
    s.pulse(0, 0.05, { freq: (u) => 1800 - 900 * u, gain: env.decay(0.35, 1.5), duty: 0.25 });
    // light bursts out
    s.noise(0.02, 0.3, { clock: (u) => 4000 + 12000 * u, gain: env.attackDecay(0.32, 0.12) });
    s.pulse(0.02, 0.28, { freq: (u) => 500 * Math.pow(6, u), gain: env.attackDecay(0.28, 0.1), duty: 0.125 });
    s.sparkle(0.1, 0.4, 7, { lo: 3000, hi: 6000, gain: 0.14 });
    // Pokémon materialises
    s.chord(0.3, 0.55, [79, 83, 86, 91], { rate: 0.035, gain: 0.16, voice: 'wave', vibrato: 0.01 });
    s.wave(0.32, 0.7, { freq: (u) => 1568 * (1 + 0.015 * Math.sin(2 * Math.PI * 9 * u)), gain: (u) => 0.08 * Math.pow(1 - u, 2) });
    return s;
  },

  /**
   * playRecall, from the moment the ball is in position (beam fires and the
   * sprite shrinks into it 0-0.36 s; ball wobbles 0.36-0.62 s, tilts at ~0.44
   * and ~0.52 s; ball flies off 0.62-0.86 s): a falling energy whir that gets
   * sucked in, a solid snap as the ball closes, two small wobble ticks, and a
   * short whoosh as it leaves.
   */
  ball_return: () => {
    const s = new MoveSfx(1.0, 0xbac4);
    // recall beam: descending warble pulled into the ball
    s.pulse(0, 0.36, {
      freq: (u) => 1600 * Math.pow(0.18, u) * (1 + 0.06 * Math.sin(2 * Math.PI * 30 * u)),
      gain: (u) => 0.26 * Math.min(1, u * 10) * (1 - 0.4 * u),
      duty: 0.25,
    });
    s.wave(0, 0.36, { freq: (u) => 800 * Math.pow(0.25, u), gain: (u) => 0.2 * Math.min(1, u * 10) });
    s.noise(0, 0.36, { clock: (u) => 12000 - 9000 * u, gain: (u) => 0.12 * Math.sin(Math.PI * u) });
    // ball snaps shut
    s.noise(0.36, 0.04, { clock: () => 14000, gain: env.decay(0.45, 1), short: true });
    s.pulse(0.36, 0.08, { freq: (u) => 420 * Math.pow(0.5, u), gain: env.decay(0.4, 2), duty: 0.5 });
    // wobble ticks
    for (const at of [0.44, 0.52]) s.noise(at, 0.025, { clock: () => 9000, gain: env.decay(0.18, 1), short: true });
    // ball flies back
    s.whoosh(0.62, 0.26, { from: 3000, to: 1200, gain: 0.14 });
    return s;
  },
};
