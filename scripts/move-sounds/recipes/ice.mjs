import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/** Ice-type move sounds. */
export const ICE = {
  /**
   * IceMoveAnimations.playAuroraBeam: the scene dims (0-0.3 s), 34 rainbow
   * rings stream to the target (0.3-1.54 s), then the scene clears (to ~2.1 s).
   */
  aurorabeam: () => {
    const s = new MoveSfx(2.05, 0xa0b3);
    s.wave(0.0, 0.4, { freq: () => 220, gain: env.swell(0.12) });
    s.chord(0.3, 1.3, [84, 88, 91, 96], { gain: 0.24, vibrato: 0.015 });
    s.noise(0.72, 0.85, { clock: () => 14000, gain: env.swell(0.08) });
    s.sparkle(0.75, 0.8, 12, { lo: 3000, hi: 5500, gain: 0.12 });
    s.wave(1.5, 0.5, { freq: () => 1046.5, gain: env.decay(0.12, 2) });
    return s;
  },

  /** Avalanche.play (scene turns pale 0-0.3 s, snowballs rain down 0.2-1.35 s with puffs, target shakes at 0.58/0.88/1.18 s, field shake at 1.1 s, clears to 1.7 s): a rising roar of tumbling snow with soft thumps. */
  avalanche: () => {
    const s = new MoveSfx(1.85, 0xa7a1);
    s.rumble(0.15, 1.35, { from: 400, to: 150, gain: 0.4 });
    s.noise(0.2, 1.2, { clock: () => 4000, gain: env.swell(0.2) });
    for (const at of [0.58, 0.88, 1.18]) s.thud(at, 0.45, 0.6);
    s.thud(1.1, 0.5, 1);
    s.sparkle(0.6, 0.8, 6, { lo: 2000, hi: 3500, gain: 0.1 });
    return s;
  },

  /**
   * IceMoveAnimations.playBlizzard: a 2.2 s snowstorm with wind gusts; ice
   * crystals build up on the target, which is hit at 0.45 s and every 0.3 s.
   */
  blizzard: () => {
    const s = new MoveSfx(2.35, 0xb122);
    s.noise(0.0, 2.25, { clock: (u) => 3000 + 1500 * Math.sin(2 * Math.PI * 2.5 * u), gain: env.swell(0.3) });
    s.wave(0.0, 2.2, { freq: (u) => 700 + 180 * Math.sin(2 * Math.PI * 1.6 * u), gain: env.swell(0.14) });
    for (let i = 0; i < 5; i++) {
      const at = 0.45 + i * 0.3;
      s.noise(at, 0.05, { clock: () => 12000, gain: env.decay(0.3, 1) });
      s.pulse(at, 0.1, { freq: () => 2400 + i * 180, gain: env.decay(0.14, 2), duty: 0.125 });
    }
    s.sparkle(0.5, 1.6, 14, { lo: 3000, hi: 5500, gain: 0.12 });
    return s;
  },

  /**
   * Custom (2.35 s): a warm hum (0-0.5 s), a swirling icy whistle as the
   * shards circle in (0.35-0.95 s), crackling frost as the target whitens and
   * the crystal closes (0.95-1.5 s), then it shatters at 1.65 s with tinkling ice.
   */
  freezedry: () => {
    const s = new MoveSfx(2.5, 0xf2d7);
    s.wave(0.0, 0.5, { freq: (u) => 300 + 100 * u, gain: env.swell(0.1) });
    s.noise(0.35, 0.6, { clock: (u) => 6000 + 6000 * u, gain: env.swell(0.16) });
    s.wave(0.35, 0.6, { freq: (u) => 1400 + 600 * Math.sin(Math.PI * 2 * u), gain: env.swell(0.1) });
    s.sparkle(0.95, 0.4, 6, { lo: 3500, hi: 6000, gain: 0.12 });
    s.noise(1.15, 0.35, { clock: env.ramp(8000, 14000), gain: env.swell(0.14), short: true });
    s.noise(1.65, 0.08, { clock: () => 14000, gain: env.decay(0.45, 1) });
    s.thud(1.65, 0.3, 0.3);
    s.sparkle(1.67, 0.6, 10, { lo: 4000, hi: 7500, gain: 0.15 });
    return s;
  },

  /**
   * Two-turn move, plays on both turns: turn 1 FreezeShock.charge (spark
   * ball crackles 0-0.5 s, cold white light 0.5-1.3 s), turn 2
   * FxEffects.crackleRam (black 0-0.25 s, icy ball crackles 0.25-0.75 s and
   * flares 0.75-1.0 s, charge 1.0-1.2 s, hit 1.2 s with sparks to ~1.95 s,
   * clears to ~2.2 s). A crackling icy charge, an icy swell, a zapping crash.
   */
  freezeshock: () => {
    const s = new MoveSfx(2.3, 0xf25c);
    s.noise(0.2, 0.55, { clock: () => 5000, gain: env.swell(0.14), short: true });
    s.sparkle(0.25, 0.5, 8, { lo: 3500, hi: 6000, gain: 0.14 });
    s.wave(0.75, 0.25, { freq: (u) => 600 + 1400 * u, gain: env.ramp(0.1, 0.2) });
    s.noise(0.75, 0.25, { clock: (u) => 6000 + 6000 * u, gain: env.ramp(0.08, 0.2) });
    s.whoosh(1.0, 0.2, { from: 1500, to: 6000, gain: 0.3 });
    s.thud(1.2, 0.7, 0.6);
    s.noise(1.2, 0.75, { clock: (u) => 9000 + 3000 * Math.sin(2 * Math.PI * 6 * u), gain: env.attackDecay(0.25, 0.03), short: true });
    for (const at of [1.3, 1.5, 1.72]) s.pulse(at, 0.06, { freq: () => 2400 + s.random() * 800, gain: env.decay(0.12, 1), duty: 0.25 });
    s.sparkle(1.25, 0.6, 6, { lo: 5000, hi: 8000, gain: 0.1 });
    return s;
  },

  /** FrostBreath.play (scene blacks out with sparkles 0-0.3 s, breath bursts on the target at 0.55 s, mist lingers to 1.05 s, clears to 1.35 s): twinkling dark, a frigid gust, icy chips. */
  frostbreath: () => {
    const s = new MoveSfx(1.35, 0xf2b7);
    s.sparkle(0.0, 0.3, 6, { lo: 5000, hi: 8000, gain: 0.1 });
    s.noise(0.3, 0.25, { clock: (u) => 2500 + 4000 * u, gain: env.attackDecay(0.3, 0.3) });
    s.wave(0.3, 0.25, { freq: (u) => 900 + 300 * Math.sin(2 * Math.PI * 3 * u), gain: env.swell(0.12) });
    s.noise(0.55, 0.06, { clock: () => 13000, gain: env.decay(0.35, 1) });
    s.sparkle(0.55, 0.4, 7, { lo: 3000, hi: 5500, gain: 0.15 });
    return s;
  },

  /** Glaciate.play (icy gale sweeps the field, hit 0.5 s, frost swirl to 1.2 s, Speed-drop fleck 1.2-2.1 s): a freezing wind rush, a frosty crackle, the stat-down jingle. */
  glaciate: () => {
    const s = new MoveSfx(2.1, 0x61ac);
    s.whoosh(0.0, 0.75, { from: 4000, to: 12000, gain: 0.25 });
    s.wave(0.0, 0.75, { freq: (u) => 1760 * Math.pow(0.55, u), gain: env.swell(0.12) });
    s.sparkle(0.05, 0.7, 12, { lo: 3500, hi: 7000, gain: 0.14 });
    s.noise(0.5, 0.08, { clock: () => 12000, gain: env.decay(0.3, 1) });
    s.sparkle(0.5, 0.5, 6, { lo: 4500, hi: 7000, gain: 0.12 });
    s.statDown(1.2, 0.24);
    return s;
  },

  /**
   * IceMoveAnimations.playHail: the scene darkens (0-0.3 s), hailstones pelt
   * down (0.3-1.9 s), the scene clears (~1.9-2.25 s).
   */
  hail: () => {
    const s = new MoveSfx(2.3, 0x4a11);
    s.noise(0.0, 2.2, { clock: (u) => 4000 + 1500 * Math.sin(2 * Math.PI * 1.5 * u), gain: env.swell(0.22) });
    s.wave(0.0, 2.1, { freq: (u) => 900 - 300 * u, gain: env.swell(0.08) });
    for (let i = 0; i < 22; i++) {
      const at = 0.35 + s.random() * 1.5;
      s.noise(at, 0.03, { clock: () => 10000, gain: env.decay(0.28, 1), short: true });
      s.pulse(at, 0.05, { freq: () => 2600 + s.random() * 1800, gain: env.decay(0.12, 1.5), duty: 0.125 });
    }
    return s;
  },

  /**
   * IceMoveAnimations.playHaze: a dark green haze rolls in (0-0.4 s), drifts
   * (to 1.5 s) and clears by 2.0 s. A low, murky fog that swells and fades.
   */
  haze: () => {
    const s = new MoveSfx(2.15, 0x4a2e);
    s.noise(0.0, 2.05, { clock: (u) => 700 - 300 * u, gain: (u) => 0.4 * Math.min(1, u * 5) * Math.min(1, (1 - u) * 4) });
    s.wave(0.0, 2.0, { freq: (u) => 140 + 25 * Math.sin(2 * Math.PI * 4 * u), gain: (u) => 0.3 * Math.min(1, u * 5) * Math.min(1, (1 - u) * 4) });
    s.wave(0.2, 1.7, { freq: (u) => 210 - 40 * u, gain: env.swell(0.12) });
    return s;
  },

  /** IceBall.play (an ice ball rolls over trailing mist 0-0.5 s, smashes into the target at 0.5 s, shards burst off to 0.95 s): a rolling icy whirr, a crunching hit and tinkling shards. */
  iceball: () => {
    const s = new MoveSfx(1.0, 0x1ceb);
    s.wave(0.0, 0.5, { freq: (u) => 900 + 500 * Math.sin(Math.PI * u), gain: env.swell(0.14) });
    s.noise(0.0, 0.5, { clock: (u) => 4000 + 3000 * Math.sin(Math.PI * u), gain: env.swell(0.12) });
    s.thud(0.5, 0.55, 0.5);
    s.noise(0.5, 0.3, { clock: (u) => 9000 - 5000 * u, gain: env.attackDecay(0.3, 0.05) });
    s.sparkle(0.52, 0.4, 7, { lo: 2500, hi: 5000, gain: 0.15 });
    return s;
  },

  /**
   * IceMoveAnimations.playIceBeam: the beam grows (0-0.24 s), holds with a
   * flaring impact and ice crystals forming on the target (0.24-1.19 s, shakes
   * every 0.24 s), fades (to 1.45 s). A glassy, shimmering ray.
   */
  icebeam: () => {
    const s = new MoveSfx(1.6, 0x1cebe);
    s.wave(0.0, 0.24, { freq: (u) => 900 + 900 * u, gain: env.ramp(0.08, 0.2) });
    s.chord(0.2, 1.25, [86, 91, 95, 98], { rate: 0.03, gain: 0.18, vibrato: 0.01 });
    s.noise(0.0, 1.45, { clock: () => 12000, gain: (u) => 0.16 * Math.min(1, u * 6) * Math.min(1, (1 - u) * 4) });
    for (let i = 0; i < 4; i++) s.noise(0.24 + i * 0.24, 0.05, { clock: () => 14000, gain: env.decay(0.25, 1) });
    s.sparkle(0.25, 1.0, 14, { lo: 3500, hi: 6500, gain: 0.12 });
    return s;
  },

  /**
   * Two-turn move, plays on both turns: turn 1 IceBurn.charge (freezing
   * mist and sparkles round the user 0-1.1 s), turn 2 IceBurn.play (dark
   * 0-0.25 s, icy ring sweeps 0.25-0.75 s, hit 0.75 s with frost puffs, the
   * target pales then flushes red ~1.3 s, clears to ~1.9 s). A freezing
   * hiss, a sweeping icy whirr, a frosty burst with a searing edge.
   */
  iceburn: () => {
    const s = new MoveSfx(2.0, 0x1cb0);
    s.noise(0.0, 1.1, { clock: (u) => 7000 + 3000 * Math.sin(2 * Math.PI * 3 * u), gain: env.swell(0.18) });
    s.wave(0.25, 0.5, { freq: (u) => 500 + 1300 * u, gain: env.ramp(0.06, 0.18) });
    s.sparkle(0.15, 0.7, 7, { lo: 3500, hi: 6500, gain: 0.12 });
    s.thud(0.75, 0.45, 0.5);
    s.noise(0.75, 0.6, { clock: () => 900, gain: env.attackDecay(0.25, 0.1) });
    s.sparkle(0.8, 0.5, 6, { lo: 3500, hi: 6500, gain: 0.1 });
    s.burn(1.3, 0.25);
    return s;
  },

  /** IceFang.play (jaw snaps at 0.45 s, target freezes pale blue 0.45-1.15 s, ice chunks burst off 0.45-1.0 s, mist 0.55-1.3 s): a chomp, a crackling freeze with tinkling ice, a cold hiss. */
  icefang: () => {
    const s = new MoveSfx(1.45, 0x1cef);
    s.noise(0.45, 0.07, { clock: () => 12000, gain: env.decay(0.55, 1) });
    s.thud(0.45, 0.4, 0.35);
    s.freeze(0.5, 0.22);
    s.sparkle(0.5, 0.5, 8, { lo: 3000, hi: 6000, gain: 0.16 });
    s.noise(0.55, 0.75, { clock: () => 11000, gain: env.swell(0.08) });
    return s;
  },

  /**
   * FxEffects.playElementalPunch (ice): the fist slams in (impact 0.15 s), ice
   * chunks burst outward (to ~1.2 s). A heavy punch that cracks into ice.
   */
  icepunch: () => {
    const s = new MoveSfx(1.3, 0x1cec);
    s.whoosh(0.0, 0.15, { from: 2500, to: 9000, gain: 0.3 });
    s.thud(0.15, 0.6, 0.7);
    s.noise(0.15, 0.1, { clock: () => 14000, gain: env.decay(0.3, 1) });
    s.noise(0.17, 0.95, { clock: (u) => 9000 - 4000 * u, gain: (u) => 0.2 * Math.min(1, u * 10) * Math.pow(1 - u, 1.3) });
    s.wave(0.15, 0.95, { freq: (u) => 2000 * Math.pow(0.55, u), gain: env.decay(0.16, 1.2) });
    s.sparkle(0.2, 0.9, 14, { lo: 2500, hi: 5500, gain: 0.17 });
    return s;
  },

  /** IceShard.play (scene dims + mist round the user 0-0.4 s, shards fly 0.4-0.65 s, shatter on the target 0.65-0.74 s, glints to 1.15 s, clears to 1.35 s): a cold puff, a quick whizz, shattering ice and glints. */
  iceshard: () => {
    const s = new MoveSfx(1.5, 0x1c5a);
    s.noise(0.0, 0.4, { clock: () => 6000, gain: env.swell(0.12) });
    s.whoosh(0.4, 0.25, { from: 3000, to: 9000, gain: 0.3 });
    for (let i = 0; i < 4; i++) s.noise(0.65 + i * 0.03, 0.06, { clock: () => 14000, gain: env.decay(0.3, 1), short: true });
    s.thud(0.65, 0.35, 0.25);
    s.sparkle(0.8, 0.4, 5, { lo: 3500, hi: 6500, gain: 0.14 });
    return s;
  },

  /** Custom (three icicles fall and land at 0.3 / 0.5 / 0.7 s with a yellow flash and dust puffs, to ~1.4 s): three falling whistles, each landing with a shattering thump. */
  iciclecrash: () => {
    const s = new MoveSfx(1.45, 0x1c1c);
    for (const [i, at] of [0.3, 0.5, 0.7].entries()) {
      s.wave(at - 0.25, 0.25, { freq: (u) => 2000 - 1000 * u, gain: env.ramp(0.04, 0.12) });
      s.thud(at, 0.6 + i * 0.1, 0.8);
      s.noise(at, 0.22, { clock: (u) => 13000 - 5000 * u, gain: env.attackDecay(0.28, 0.05) });
    }
    s.sparkle(0.35, 0.6, 8, { lo: 2500, hi: 5000, gain: 0.13 });
    s.noise(0.75, 0.6, { clock: () => 1800, gain: env.decay(0.12, 1.5) });
    return s;
  },

  /** IcicleSpear.play (one icicle per hit, thrown every 0.22 s, striking 0.26 s later at 0.26 / 0.48 / 0.7 s for three; frost puffs ~0.4 s): a thin whistle per spear, a sharp ice crack and a tinkle on each strike. */
  iciclespear: () => {
    const s = new MoveSfx(1.15, 0x1c5e);
    for (let i = 0; i < 3; i++) {
      const at = 0.26 + i * 0.22;
      s.whoosh(at - 0.24, 0.24, { from: 3000, to: 10000, gain: 0.18 });
      s.noise(at, 0.06, { clock: () => 13000, gain: env.decay(0.35, 1) });
      s.thud(at, 0.4, 0.3);
      s.pulse(at, 0.18, { freq: () => 2637 + i * 200, gain: env.decay(0.13, 2), duty: 0.125 });
      s.sparkle(at + 0.02, 0.3, 3, { lo: 3500, hi: 6000, gain: 0.12 });
    }
    return s;
  },

  /** IcyWind.play (chilly gust 0-0.75 s, lands 0.35 s, target frosts 0.45-0.95 s, Speed drop 0.95 s on): a howling wind with drifting flakes, then the stat-down. */
  icywind: () => {
    const s = new MoveSfx(1.95, 0x1c3d);
    s.noise(0.0, 0.85, { clock: (u) => 3000 + 1500 * Math.sin(2 * Math.PI * 2 * u), gain: env.swell(0.3) });
    s.wave(0.0, 0.8, { freq: (u) => 800 + 250 * Math.sin(2 * Math.PI * 1.5 * u), gain: env.swell(0.14) });
    s.sparkle(0.12, 0.6, 8, { lo: 3500, hi: 6000, gain: 0.12 });
    s.statDown(0.95, 0.24);
    return s;
  },

  /** IceMoveAnimations.playMist (mist rolls in 0-0.4 s, drifts over the field, glints twinkle 0.25-1.3 s, clears 1.2-1.6 s): a cold white mist breathing over the field with a faint glassy shimmer. */
  mist: () => {
    const s = new MoveSfx(1.8, 0x3157);
    s.noise(0.0, 1.6, { clock: (u) => 3500 + 2500 * Math.sin(Math.PI * u), gain: env.swell(0.3) });
    s.wave(0.1, 1.3, { freq: (u) => 1320 * (1 + 0.02 * Math.sin(2 * Math.PI * 4 * u)), gain: env.swell(0.1) });
    s.sparkle(0.25, 1.05, 7, { lo: 3500, hi: 6000, gain: 0.1 });
    return s;
  },

  /** PowderSnow.play (scene darkens 0-0.2 s, snow sparkles drift 0.1-1.0 s, first arrives 0.55 s, flakes whirl round the target 0.55-1.1 s): a soft chilly breeze with fine tinkling flakes. */
  powdersnow: () => {
    const s = new MoveSfx(1.45, 0x9a50);
    s.noise(0.1, 0.95, { clock: (u) => 4000 + 1000 * Math.sin(2 * Math.PI * 2 * u), gain: env.swell(0.16) });
    s.sparkle(0.15, 0.85, 10, { lo: 4000, hi: 7000, gain: 0.12 });
    s.thud(0.55, 0.25, 0.2);
    s.sparkle(0.55, 0.5, 6, { lo: 2500, hi: 4500, gain: 0.1 });
    return s;
  },

  /** SheerCold.play (dark 0-0.3 s, ice crystals drift 0.2-1.45 s, mist rolls in 0.4-1.25 s, target freezes white 0.55-1.3 s with glints, scene clears to 1.6 s): a thin icy whistle and cold hiss, a glassy crackle as the target freezes, then ringing glints. */
  sheercold: () => {
    const s = new MoveSfx(1.8, 0x5ec0);
    s.wave(0.0, 1.4, { freq: (u) => 1400 + 600 * u, gain: env.swell(0.12) });
    s.noise(0.2, 1.1, { clock: () => 12000, gain: env.swell(0.1) });
    s.noise(0.4, 0.8, { clock: () => 3000, gain: env.swell(0.1) });
    s.noise(0.55, 0.15, { clock: env.ramp(14000, 6000), gain: env.attackDecay(0.35, 0.05) });
    s.freeze(0.57, 0.24);
    s.sparkle(0.7, 0.5, 5, { lo: 4000, hi: 7000, gain: 0.12 });
    s.wave(0.6, 0.7, { freq: () => 2093, gain: env.decay(0.12, 1.2) });
    return s;
  },
};
