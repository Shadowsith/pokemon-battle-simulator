import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/** Bug-type move sounds. */
export const BUG = {
  /** Custom (1.85 s): the swarm buzzes in (0-1.2 s) and stings inside a honeycomb cloud (hits at 0.6 / 0.85 / 1.1 s). */
  attackorder: () => {
    const s = new MoveSfx(1.95, 0xa77d);
    for (const f of [170, 183, 196, 211]) {
      s.pulse(0.0, 1.25, {
        freq: (u) => f * (1 + 0.03 * Math.sin(2 * Math.PI * 18 * u + f)),
        gain: (u) => 0.1 * Math.min(1, u * 4) * Math.min(1, (1 - u) * 3),
        duty: 0.25,
      });
    }
    for (const at of [0.6, 0.85, 1.1]) {
      s.thud(at, 0.35, 0.25);
      for (let i = 0; i < 3; i++) s.thud(at + 0.03 + i * 0.05 + s.random() * 0.02, 0.15, 0.1);
    }
    s.noise(0.6, 1.0, { clock: () => 2200, gain: env.swell(0.1) });
    return s;
  },

  /** BugBite.play (jaw snaps at 0.45 s, nibbles twice more to ~0.85 s, crumbs fly 0.45-1.2 s): a snap, two crunchy nibbles, crumbs pattering down. */
  bugbite: () => {
    const s = new MoveSfx(1.3, 0xbb17);
    s.noise(0.45, 0.07, { clock: () => 12000, gain: env.decay(0.55, 1) });
    s.thud(0.45, 0.4, 0.3);
    for (const at of [0.62, 0.8]) s.noise(at, 0.05, { clock: () => 7000, gain: env.decay(0.35, 1), short: true });
    for (const at of [0.85, 0.95, 1.05, 1.12]) s.noise(at, 0.03, { clock: () => 3500, gain: env.decay(0.12, 1) });
    return s;
  },

  /** Custom (1.1 s): the user buzzes with pulsing rings (0-1.0 s); the sound waves hit at 0.4 / 0.65 / 0.9 s. */
  bugbuzz: () => {
    const s = new MoveSfx(1.2, 0xbb22);
    for (const f of [220, 233, 247]) {
      s.pulse(0.0, 1.0, {
        freq: (u) => f * (1 + 0.04 * Math.sin(2 * Math.PI * 25 * u)),
        gain: (u) => 0.14 * Math.min(1, u * 6) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 7 * u)) * Math.min(1, (1 - u) * 4),
        duty: 0.25,
      });
    }
    s.noise(0.0, 1.0, { clock: () => 7000, gain: env.swell(0.12), short: true });
    for (const at of [0.4, 0.65, 0.9]) s.thud(at, 0.3, 0.3);
    return s;
  },

  /** DefendOrder.play (bees swarm in round the user 0-0.8 s, red ring flash at 0.8 s, stat-up bands 1.15-1.95 s): a swelling buzz, a shield thrum, the stat-up jingle. */
  defendorder: () => {
    const s = new MoveSfx(2.1, 0xdef0);
    s.pulse(0.0, 0.9, { freq: (u) => 220 + 30 * Math.sin(2 * Math.PI * 30 * u), gain: env.swell(0.2), duty: 0.25 });
    s.noise(0.0, 0.9, { clock: () => 1800, gain: env.swell(0.12) });
    s.wave(0.8, 0.3, { freq: () => 330, gain: env.decay(0.22, 1.5) });
    s.statUp(1.15);
    return s;
  },

  /**
   * Custom (1.5 s): a dull drop as the scene goes black (0-0.2 s), a sharp
   * stab as the stinger strikes the silhouette at 0.42 s, crackling violet
   * zaps (0.45-0.95 s), then quiet as the scene clears.
   */
  fellstinger: () => {
    const s = new MoveSfx(1.5, 0xfe11);
    s.wave(0.0, 0.25, { freq: env.ramp(300, 120), gain: env.decay(0.16) });
    s.slash(0.38, 0.4);
    s.thud(0.42, 0.4, 0.3);
    s.noise(0.45, 0.5, { clock: (u) => 7000 - 3000 * u, gain: env.decay(0.18), short: true });
    s.sparkle(0.48, 0.4, 5, { lo: 2000, hi: 4000, gain: 0.12 });
    return s;
  },

  /** FuryCutter.play (scene dims 0-0.3 s, blade slashes 0.3-0.5 s, hit 0.4 s): a hush, then a scything slash with a rising ring. */
  furycutter: () => {
    const s = new MoveSfx(0.95, 0xf0c7);
    s.wave(0.0, 0.3, { freq: () => 220, gain: env.swell(0.06) });
    s.whoosh(0.28, 0.12, { from: 3000, to: 9000, gain: 0.3 });
    s.slash(0.4, 0.55);
    s.pulse(0.42, 0.3, { freq: (u) => 1800 + 600 * u, gain: env.decay(0.12, 1.5), duty: 0.125 });
    return s;
  },

  /** HealOrder.play (bees fly in 0-0.55 s, green cloud 0.55-1.3 s, cyan sparkles 0.9-1.35 s, heal sparkles 1.35-2.25 s): a swelling buzz, a soft puff, a healing chime. */
  healorder: () => {
    const s = new MoveSfx(2.35, 0xbe0d);
    s.pulse(0.0, 1.1, { freq: (u) => 240 + 30 * Math.sin(2 * Math.PI * 30 * u), gain: env.swell(0.18), duty: 0.25 });
    s.noise(0.55, 0.7, { clock: () => 2500, gain: env.swell(0.12) });
    s.sparkle(0.9, 0.45, 6, { lo: 3000, hi: 5500, gain: 0.13 });
    s.arpeggio(1.35, [72, 76, 79, 84], 0.09, { gain: 0.18, voice: 'wave', hold: 0.18 });
    s.sparkle(1.4, 0.7, 6, { gain: 0.1 });
    return s;
  },

  /**
   * Custom (1.8 s): a growing, swirling buzz as the swarm gathers and crawls
   * over the target (0-1.6 s), with two small bites at 0.35 s and 0.75 s.
   */
  infestation: () => {
    const s = new MoveSfx(1.8, 0x1f57);
    s.pulse(0.0, 1.6, { freq: (u) => 180 + 30 * Math.sin(u * 60), gain: env.swell(0.14), duty: 0.125 });
    s.noise(0.0, 1.6, { clock: (u) => 2000 + 800 * Math.sin(u * 45), gain: env.swell(0.12), short: true });
    for (const t of [0.35, 0.75]) s.thud(t, 0.22, 0.15);
    return s;
  },

  /**
   * GrassMoveAnimations.playAbsorb in red: the target flashes/shakes at 0 s (the bite),
   * 22 red stars stream to the caster (arrivals 0.9-2.0 s), heal sparkles at ~1.78 s for 0.9 s.
   */
  leechlife: () => {
    const s = new MoveSfx(2.55, 0x1ee1);
    // Bite: a needle-sharp prick with a buzzy whine.
    s.noise(0.0, 0.08, { clock: () => 9000, gain: env.attackDecay(0.45, 0.05), short: true });
    s.pulse(0.0, 0.15, { freq: (u) => 1400 - 600 * u, gain: env.decay(0.25, 1.5), duty: 0.125 });
    // Sucking buzz while blood is drawn out.
    s.pulse(0.1, 1.9, { freq: (u) => (180 + 120 * u) * (1 + 0.05 * Math.sin(2 * Math.PI * 30 * u)), gain: env.swell(0.1), duty: 0.25 });
    s.noise(0.1, 1.9, { clock: env.ramp(3000, 1500), gain: env.swell(0.05) });
    const scale = [74, 77, 79, 82, 86];
    for (let i = 0; i < 18; i++) {
      s.arpeggio(0.92 + i * 0.06, [scale[Math.floor(s.random() * scale.length)]], 0.07, { gain: 0.14, voice: 'wave' });
    }
    s.drain(1.8, 0.2);
    s.sparkle(1.85, 0.5, 5, { gain: 0.1 });
    return s;
  },

  /** Generic melee (impact 0.17 s), 120 BP: a charging horn rams in with a buzzing rush and a heavy, piercing hit. */
  megahorn: () => {
    const s = new MoveSfx(0.85, 0xb06e);
    s.pulse(0.0, 0.18, { freq: (u) => 150 + 250 * u, gain: env.swell(0.18), duty: 0.25 });
    s.noise(0.0, 0.18, { clock: env.ramp(1500, 6000), gain: env.swell(0.25), short: true });
    s.thud(0.17, 0.75, 0.9);
    s.slash(0.17, 0.3);
    s.pulse(0.2, 0.4, { freq: (u) => 180 * (1 + 0.1 * Math.sin(2 * Math.PI * 30 * u)), gain: env.decay(0.14, 1.5), duty: 0.25 });
    return s;
  },

  /** BugMoveAnimations.playPinMissile, 3 hits (needles fly 0.26 s each, impacts 0.26 / 0.68 / 1.10 s): each pin whistles in and stabs with a crackle of sparks. */
  pinmissile: () => {
    const s = new MoveSfx(1.6, 0x914d);
    for (let i = 0; i < 3; i++) {
      const at = i * 0.42;
      s.pulse(at, 0.26, { freq: (u) => 1800 + 1200 * u, gain: (u) => 0.14 * (0.6 + 0.4 * u), duty: 0.125 });
      s.pulse(at + 0.26, 0.05, { freq: (u) => 2400 - 1200 * u, gain: env.decay(0.3, 1.5), duty: 0.25 });
      s.thud(at + 0.26, 0.4, 0.25);
      s.noise(at + 0.27, 0.18, { clock: () => 7000, gain: env.decay(0.12, 1.5), short: true });
    }
    return s;
  },

  /**
   * Custom (1.4 s): a fluttering flap (0-0.45 s), a soft dusty hiss as the
   * powder drifts over (0.1-0.75 s) and a muffled poof as it settles on the
   * target at 0.65 s.
   */
  powder: () => {
    const s = new MoveSfx(1.4, 0x90d3);
    for (const t of [0.0, 0.12, 0.24]) s.noise(t, 0.1, { clock: () => 2500, gain: env.swell(0.14) });
    s.noise(0.1, 0.65, { clock: () => 11000, gain: env.swell(0.1) });
    s.noise(0.65, 0.4, { clock: (u) => 2000 - 1200 * u, gain: env.attackDecay(0.22, 0.1) });
    return s;
  },

  /** Custom (wing flutter 0-0.5 s, dim + ripples + cyan sparkles 0.4-1.4 s, orange orbs 1.4-2.0 s, stat-up aura 2.0-2.8 s): a light fluttering dance with a twinkling tune, then the stat-up jingle. */
  quiverdance: () => {
    const s = new MoveSfx(2.95, 0xb9d5);
    s.pulse(0.02, 0.5, { freq: (u) => 1200 + 300 * Math.sin(2 * Math.PI * 3 * u), gain: (u) => 0.14 * Math.sin(Math.PI * u) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 20 * u)), duty: 0.125 });
    s.noise(0.02, 0.5, { clock: () => 7000, gain: (u) => 0.1 * Math.sin(Math.PI * u) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 16 * u)) });
    s.arpeggio(0.45, [81, 84, 88, 84, 81, 84, 88, 93], 0.12, { gain: 0.16, voice: 'wave', hold: 0.15 });
    s.sparkle(0.5, 0.9, 8, { lo: 3500, hi: 6500, gain: 0.09 });
    s.chord(1.45, 0.5, [76, 81, 84], { rate: 0.04, gain: 0.08 });
    s.statUp(2.05);
    return s;
  },

  /** Custom (yellow powder balls circle the user 0-1.9 s, red powder cloud bursts out 0.5-1.5 s): a soft fizzing hum, then a puff of irritating powder with a buzz. */
  ragepowder: () => {
    const s = new MoveSfx(2.0, 0xb9a9);
    s.wave(0.0, 1.9, { freq: (u) => 600 + 40 * Math.sin(2 * Math.PI * 4 * u), gain: (u) => 0.07 * Math.min(1, u * 8) * Math.min(1, (1 - u) * 6) });
    s.noise(0.5, 0.15, { clock: (u) => 2000 + 3000 * u, gain: env.attackDecay(0.3, 0.2) });
    s.noise(0.55, 0.9, { clock: () => 8000, gain: env.swell(0.14) });
    s.pulse(0.55, 0.9, { freq: (u) => 200 * (1 + 0.05 * Math.sin(2 * Math.PI * 20 * u)), gain: env.swell(0.15), duty: 0.25 });
    s.sparkle(0.6, 0.8, 9, { lo: 5000, hi: 8000, gain: 0.11 });
    return s;
  },

  /**
   * BugMoveAnimations.playSignalBeam: a stream of light squares flows from the
   * user past the target (0-1.7 s, hits at ~0.2 s); the target flashes red /
   * green every 0.28 s, then a green glow fades (to ~2.1 s). A buzzing
   * signal with alternating "traffic light" beeps.
   */
  signalbeam: () => {
    const s = new MoveSfx(2.2, 0x51b9);
    s.pulse(0.0, 1.7, { freq: (u) => 900 * (Math.floor(u * 60) % 2 ? 1 : 1.26), gain: env.swell(0.16), duty: 0.25 });
    s.noise(0.0, 1.7, { clock: () => 3500, gain: env.swell(0.1), short: true });
    s.pulse(0.0, 1.7, { freq: (u) => 220 + 60 * Math.sin(2 * Math.PI * 60 * u), gain: env.swell(0.08), duty: 0.5 });
    for (let k = 0; k < 5; k++) s.pulse(0.2 + k * 0.28, 0.12, { freq: () => (k % 2 ? 1320 : 990), gain: env.decay(0.14, 2), duty: 0.5 });
    s.sparkle(1.75, 0.35, 4, { lo: 3000, hi: 5000, gain: 0.1 });
    return s;
  },

  /** SilverWind.play (silver gale 0-1.2 s, scales blow to the target 0.15-1.1 s, target flickers and shakes 0.45-0.95 s): a long airy gust with fine shimmering glints and two soft buffets. */
  silverwind: () => {
    const s = new MoveSfx(1.4, 0x51e0);
    s.noise(0.0, 1.2, { clock: (u) => 3000 + 2000 * Math.sin(Math.PI * u), gain: env.swell(0.28) });
    s.whoosh(0.1, 0.9, { from: 2000, to: 7000, gain: 0.22 });
    s.sparkle(0.15, 0.95, 12, { lo: 3500, hi: 6500, gain: 0.13 });
    for (const at of [0.45, 0.7]) s.noise(at, 0.2, { clock: env.ramp(8000, 2500), gain: env.attackDecay(0.22, 0.1) });
    return s;
  },

  /** SpiderWeb.play (thread shoots 0-0.25 s, spiral winds round the target 0.25-0.6 s, web spreads 0.55-0.75 s, holds to 1.15 s): a silky zip, a winding whirr, then a sticky stretch. */
  spiderweb: () => {
    const s = new MoveSfx(1.4, 0x5b3e);
    s.whoosh(0.0, 0.25, { from: 3000, to: 9000, gain: 0.22 });
    s.noise(0.25, 0.35, { clock: (u) => 2500 + 1500 * Math.sin(2 * Math.PI * 6 * u), gain: env.swell(0.12) });
    s.wave(0.55, 0.3, { freq: env.ramp(500, 300), gain: env.decay(0.18, 1) });
    s.sparkle(0.6, 0.4, 4, { lo: 3000, hi: 5000, gain: 0.08 });
    return s;
  },

  /** Steamroller.play (user darts in 0-0.3 s, spiked roller slams the target at 0.65 s and grinds across, dust cloud and flatten to 1.5 s): a rolling rumble, a crushing slam, grinding dust. */
  steamroller: () => {
    const s = new MoveSfx(1.5, 0x57ea0);
    s.rumble(0.0, 0.55, { from: 200, to: 500, gain: 0.3 });
    s.whoosh(0.25, 0.4, { from: 1500, to: 5000, gain: 0.25 });
    s.thud(0.65, 0.75, 1);
    s.rumble(0.65, 0.45, { from: 400, to: 120, gain: 0.3 });
    s.noise(0.65, 0.5, { clock: (u) => 3000 - 1500 * u, gain: env.decay(0.2, 1.5), short: true });
    return s;
  },

  /**
   * Custom (2.45 s): the web orb whooshes up to the foe (0-0.52 s), the web
   * opens with a shimmer (to 0.82 s), drops onto the target (to 1.15 s, soft
   * landing), then the ground web spreads with twangy thread plucks (to 1.7 s)
   * and fades with a faint glint tail.
   */
  stickyweb: () => {
    const s = new MoveSfx(2.6, 0x571c);
    s.whoosh(0.0, 0.52, { from: 1200, to: 4500, gain: 0.22 });
    s.pulse(0.0, 0.52, { freq: (u) => 500 + 500 * u, gain: env.swell(0.1), duty: 0.125 });
    s.sparkle(0.52, 0.3, 4, { lo: 3500, hi: 6000, gain: 0.14 });
    s.wave(0.52, 0.3, { freq: (u) => 700 * (1 + 0.03 * Math.sin(2 * Math.PI * 16 * u)), gain: env.attackDecay(0.12, 0.3) });
    s.pulse(0.82, 0.33, { freq: (u) => 900 - 500 * u, gain: env.decay(0.14, 0.6), duty: 0.125 });
    s.thud(1.15, 0.3, 0.2);
    for (const [at, f] of [[1.15, 520], [1.29, 620], [1.43, 470], [1.57, 580]]) {
      s.pulse(at, 0.16, { freq: (u) => f * (1 - 0.25 * u), gain: env.decay(0.24, 1.5), duty: 0.125 });
      s.noise(at, 0.1, { clock: () => 3000, gain: env.decay(0.1, 1) });
    }
    s.wave(1.7, 0.45, { freq: (u) => 300 * (1 + 0.04 * Math.sin(2 * Math.PI * 14 * u)), gain: env.decay(0.16, 1) });
    s.sparkle(1.8, 0.6, 3, { lo: 3000, hi: 5000, gain: 0.08 });
    return s;
  },

  /**
   * BugMoveAnimations.playStringShot: dark (0-0.2 s), three threads shoot out (0.2-0.5 s),
   * seven silk rings wind round the target (0.45-0.85 s), stat drop (1.6-2.5 s).
   * Buzzy spurts of silk, a rising run of soft swishes, then the drop.
   */
  stringshot: () => {
    const s = new MoveSfx(2.6, 0x5751);
    for (let i = 0; i < 3; i++) {
      s.noise(0.2 + i * 0.05, 0.25, { clock: env.ramp(4000, 7000), gain: env.attackDecay(0.2, 0.2), short: true });
    }
    for (let i = 0; i < 7; i++) {
      const at = 0.45 + i * 0.055;
      s.noise(at, 0.07, { clock: () => 6000 + i * 400, gain: env.attackDecay(0.12, 0.3), short: true });
      s.pulse(at, 0.06, { freq: (u) => 700 + 300 * u + i * 60, gain: env.decay(0.08, 1), duty: 0.125 });
    }
    s.statDown(1.65, 0.24);
    return s;
  },

  /** StruggleBug.play (buzzing rings travel 0.15-0.7 s and hit at 0.7 s, yellow sparks to 1.2 s, Sp. Atk drop fleck 1.2-2.1 s): a frantic chittering buzz, then the stat-down jingle. */
  strugglebug: () => {
    const s = new MoveSfx(2.1, 0x5b06);
    s.noise(0.15, 0.55, { clock: (u) => 2500 + 1500 * Math.sin(2 * Math.PI * 9 * u), gain: env.swell(0.32), short: true });
    s.pulse(0.15, 0.55, { freq: (u) => 260 + 40 * Math.sin(2 * Math.PI * 22 * u), gain: env.swell(0.2), duty: 0.25 });
    for (let i = 0; i < 6; i++) s.noise(0.3 + i * 0.09, 0.03, { clock: () => 9000, gain: env.decay(0.18, 1) });
    s.sparkle(0.7, 0.4, 6, { lo: 5000, hi: 8000, gain: 0.12 });
    s.statDown(1.2, 0.22);
    return s;
  },

  /** TailGlow.play (dark 0-0.25 s, tail light swells and pulses 0.2-0.95 s, scene clears 0.95-1.15 s, stat-up aura 1.15-1.95 s): a shimmering, swelling buzz of light that throbs twice, then the stat-up jingle. */
  tailglow: () => {
    const s = new MoveSfx(2.1, 0x7a61);
    s.chord(0.2, 0.75, [76, 83, 88], { rate: 0.03, gain: 0.16, voice: 'pulse' });
    s.wave(0.2, 0.75, { freq: (u) => 330 * Math.pow(2, u) * (1 + 0.02 * Math.sin(2 * Math.PI * 30 * u)), gain: (u) => 0.18 * Math.sin(Math.PI * u) * (0.6 + 0.4 * Math.cos(2 * Math.PI * 2 * u)) });
    s.noise(0.2, 0.75, { clock: () => 3500, gain: (u) => 0.06 * Math.sin(Math.PI * u), short: true });
    s.sparkle(0.45, 0.45, 6, { lo: 3500, hi: 6000, gain: 0.14 });
    s.statUp(1.15);
    return s;
  },

  /** BugMoveAnimations.playPinMissile with the Twineedle style: two needles, hits at 0.26 / 0.68 s, sparks to ~1.1 s. Two whistling needles, each with a sharp prick. */
  twineedle: () => {
    const s = new MoveSfx(1.15, 0x2e7d);
    for (const at of [0.26, 0.68]) {
      s.pulse(at - 0.26, 0.26, { freq: (u) => 1800 + 1600 * u, gain: (u) => 0.1 * (0.5 + 0.5 * u), duty: 0.125 });
      s.noise(at - 0.22, 0.22, { clock: () => 6500, gain: env.ramp(0.03, 0.1), short: true });
      s.pulse(at, 0.04, { freq: () => 3200, gain: env.decay(0.3, 1.5), duty: 0.25 });
      s.thud(at, 0.35, 0.15);
    }
    return s;
  },

  /** Custom (orb shoots off 0.05-0.45 s, hit 0.45 s, rings whirl to ~0.95 s, orb back 0.6-0.95 s, user returns ~1.05 s): a rising rush, a thump, a whirring shimmer and a whoosh back. */
  uturn: () => {
    const s = new MoveSfx(1.25, 0x07a2);
    s.noise(0.05, 0.4, { clock: env.ramp(3000, 7000), gain: env.ramp(0.08, 0.25), short: true });
    s.whoosh(0.05, 0.4, { from: 2000, to: 7000, gain: 0.2 });
    s.thud(0.45, 0.6, 0.5);
    s.pulse(0.45, 0.45, { freq: (u) => 900 + 300 * Math.sin(2 * Math.PI * 4 * u), gain: env.decay(0.12, 1.5), duty: 0.125 });
    s.whoosh(0.6, 0.35, { from: 8000, to: 2000, gain: 0.22 });
    s.pulse(0.6, 0.35, { freq: (u) => 600 + 900 * u, gain: env.swell(0.1), duty: 0.125 });
    return s;
  },

  /** Custom (dart 0-0.26 s, slashes 0.1-0.22 s and 0.2-0.32 s, hit 0.32 s, glints to ~0.9 s): two crossing cuts, then a glinting shimmer. */
  xscissor: () => {
    const s = new MoveSfx(1.05, 0x3fb9);
    s.whoosh(0.0, 0.2, { from: 2500, to: 9000, gain: 0.3 });
    s.slash(0.12, 0.45);
    s.slash(0.22, 0.5);
    s.thud(0.32, 0.35, 0.3);
    s.sparkle(0.34, 0.5, 5, { lo: 3500, hi: 6500, gain: 0.12 });
    return s;
  },
};
