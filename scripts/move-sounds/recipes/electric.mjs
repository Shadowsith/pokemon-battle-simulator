import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/** Electric-type move sounds. */
export const ELECTRIC = {
  /**
   * ElectricMoveAnimations.playThunder: the sky darkens (0-0.7 s), one heavy
   * bolt strikes with field shake and flickers back twice (+0.32 s, +0.59 s),
   * the sky clears (to ~2.2 s). Deep and heavy: rumble, crack, rolling thunder.
   */
  thunder: () => {
    const t = new MoveSfx(2.4, 0x7d02);

    // Gathering storm: distant low rumble and a bass drone swelling up.
    t.noise(0.02, 0.72, { clock: env.ramp(300, 700), gain: env.ramp(0.05, 0.4) });
    t.pulse(0.02, 0.72, { freq: env.ramp(46, 38), gain: env.ramp(0.02, 0.22), duty: 0.5 });

    // The strike: bright crack, a falling boom and a bass hit.
    t.noise(0.7, 0.28, { clock: (u) => 24000 - 21000 * u, gain: env.attackDecay(0.95, 0.01) });
    t.pulse(0.7, 0.45, { freq: (u) => 900 * Math.pow(0.07, u), gain: env.decay(0.6, 2), duty: 0.25 });
    t.pulse(0.7, 0.65, { freq: env.ramp(70, 34), gain: env.decay(0.55, 1.5), duty: 0.5 });

    // The bolt flickers back twice: smaller cracks.
    for (const [at, g] of [[1.02, 0.55], [1.29, 0.42]]) {
      t.noise(at, 0.16, { clock: (u) => 16000 - 12000 * u, gain: env.attackDecay(g, 0.02) });
      t.pulse(at, 0.2, { freq: (u) => 600 * Math.pow(0.15, u), gain: env.decay(g * 0.5, 2), duty: 0.25 });
    }

    // Rolling thunder: low noise that wobbles and fades while the sky clears.
    t.noise(0.75, 1.62, {
      clock: env.ramp(900, 220),
      gain: (u) => 0.5 * Math.pow(1 - u, 1.5) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 5 * u)),
    });

    return t;
  },

  /**
   * ElectricMoveAnimations.playThunderbolt: four thin bolts strike one after
   * another (every 0.23 s, each flickering once at +0.18 s) while a crackling
   * electric ball glows on the target (0.06-1.35 s) and throws off sparks.
   */
  thunderbolt: () => {
    const t = new MoveSfx(1.5, 0x7b01);

    // Four zaps: noise crack + falling pulse, pitch varies per strike.
    [1.0, 1.12, 0.94, 1.2].forEach((pitch, i) => {
      const at = 0.02 + i * 0.23;
      const g = 0.8 - i * 0.06;
      t.noise(at, 0.12, { clock: (u) => 18000 - 12000 * u, gain: env.attackDecay(g, 0.03) });
      t.pulse(at, 0.18, { freq: (u) => pitch * (1800 - 1400 * u), gain: env.decay(g * 0.55, 2), duty: 0.25 });
      // The flicker: a short re-zap halfway through the bolt.
      t.pulse(at + 0.18, 0.08, { freq: (u) => pitch * (1400 - 600 * u), gain: env.decay(g * 0.3, 1), duty: 0.125 });
    });

    // The electric ball: metallic buzz that pulses while it glows.
    t.noise(0.08, 1.3, {
      clock: () => 5200,
      gain: (u) => 0.3 * Math.sin(Math.PI * u) * (0.75 + 0.25 * Math.sin(2 * Math.PI * 9 * u)),
      short: true,
    });

    // Sparks crackling off the ball.
    for (let i = 0; i < 10; i++) {
      const at = 0.1 + i * 0.099 + t.random() * 0.03;
      const f = 2000 + t.random() * 2200;
      t.pulse(at, 0.035, { freq: (u) => f * (1 - 0.35 * u), gain: env.decay(0.28, 1), duty: 0.125 });
    }

    return t;
  },

  /** Custom (black 0-0.25 s, crackling charge 0.25-0.75 s, flare 0.75-1.0 s, charge 1.0-1.2 s, hit 1.2 s, sparks to 1.95 s, clears ~2.2 s): a building crackle, a flash, a thunderous body blow. */
  boltstrike: () => {
    const s = new MoveSfx(2.3, 0xb057);
    s.noise(0.25, 0.5, { clock: env.ramp(3000, 9000), gain: env.ramp(0.08, 0.3), short: true });
    s.pulse(0.25, 0.75, { freq: env.ramp(200, 900), gain: env.ramp(0.05, 0.2), duty: 0.25 });
    s.chord(0.75, 0.25, [84, 88, 91], { rate: 0.02, gain: 0.16, voice: 'pulse' });
    s.whoosh(1.0, 0.2, { from: 3000, to: 10000, gain: 0.35 });
    s.thud(1.2, 0.85, 0.9);
    s.noise(1.2, 0.3, { clock: (u) => 20000 - 14000 * u, gain: env.attackDecay(0.45, 0.02) });
    s.pulse(1.2, 0.3, { freq: (u) => 1600 - 1300 * u, gain: env.decay(0.35, 2), duty: 0.25 });
    for (const at of [1.25, 1.47, 1.69]) s.noise(at, 0.12, { clock: () => 7000 + s.random() * 4000, gain: env.decay(0.2, 1), short: true });
    return s;
  },

  /** Charge.play (dim scene, sparks drift into the user 0.2-0.95 s while a glow builds, bright flash at 1.0 s, Sp. Def rise 1.25-2.05 s): a rising electric crackle, a zap, then the stat-up jingle. */
  charge: () => {
    const s = new MoveSfx(2.1, 0xc4a9);
    s.noise(0.2, 0.8, { clock: env.ramp(2000, 9000), gain: env.ramp(0.05, 0.3), short: true });
    s.pulse(0.2, 0.8, { freq: env.ramp(200, 800), gain: env.ramp(0.05, 0.2), duty: 0.25 });
    s.sparkle(0.25, 0.7, 7, { lo: 2000, hi: 4500, gain: 0.16 });
    s.noise(1.0, 0.15, { clock: () => 14000, gain: env.decay(0.3, 1), short: true });
    s.pulse(1.0, 0.2, { freq: env.ramp(1600, 600), gain: env.decay(0.2, 1), duty: 0.5 });
    s.statUp(1.25);
    return s;
  },

  /** ChargeBeam.play (scene darkens 0-0.25 s, bolts flicker + sparks gather 0.15-0.75 s, light ball swells 0.6-0.85 s, beam fires 0.85 s and hits 0.98 s, target crackles to 1.35 s, clears to 1.6 s): crackling charge, a rising hum, a zapping beam. */
  chargebeam: () => {
    const s = new MoveSfx(1.7, 0xc4be);
    s.noise(0.15, 0.6, { clock: () => 6500, gain: (u) => 0.25 * Math.min(1, u * 4) * Math.min(1, (1 - u) * 3), short: true });
    s.pulse(0.3, 0.55, { freq: env.ramp(300, 1000), gain: env.ramp(0.06, 0.24), duty: 0.25 });
    s.noise(0.85, 0.15, { clock: (u) => 16000 - 8000 * u, gain: env.attackDecay(0.4, 0.05) });
    s.pulse(0.85, 0.5, { freq: (u) => 880 * (1 + 0.03 * Math.sin(2 * Math.PI * 20 * u)), gain: (u) => 0.2 * (1 - u), duty: 0.125 });
    s.noise(0.98, 0.37, { clock: () => 7000, gain: env.decay(0.22, 1.2), short: true });
    return s;
  },

  /**
   * Custom (1.95 s): the scene darkens, a crackling ball charges (0.3-0.9 s),
   * balloons over the field (0.9 s) and the target is zapped (1.1-1.75 s).
   */
  discharge: () => {
    const s = new MoveSfx(2.0, 0xd15c);
    s.pulse(0.3, 0.6, { freq: (u) => 200 + 300 * u, gain: env.ramp(0.05, 0.18), duty: 0.25 });
    s.sparkle(0.3, 0.6, 8, { lo: 2000, hi: 4500, gain: 0.12 });
    s.noise(0.9, 0.5, { clock: (u) => 18000 - 10000 * u, gain: env.attackDecay(0.5, 0.03), short: true });
    s.pulse(0.9, 0.4, { freq: (u) => 1500 - 1100 * u, gain: env.decay(0.3, 1.5), duty: 0.25 });
    s.paralyze(1.1);
    s.paralyze(1.4, 0.2);
    return s;
  },

  /**
   * Custom (2.5 s): three wobbling electric pulses as the cyan rings travel
   * (0-0.75 s), crackling zaps while the orbs circle the target (0.56-1.2 s),
   * then the stat-down run (1.25 s).
   */
  eerieimpulse: () => {
    const s = new MoveSfx(2.5, 0xee1e);
    for (const t of [0.0, 0.12, 0.24]) {
      s.wave(t, 0.5, { freq: (u) => 600 + 160 * Math.sin(u * 30), gain: env.swell(0.14) });
    }
    s.noise(0.56, 0.6, { clock: (u) => 5000 + 3000 * Math.sin(u * 40), gain: env.swell(0.14), short: true });
    s.paralyze(0.7, 0.18);
    s.statDown(1.25);
    return s;
  },

  /**
   * Custom (2.5 s, the terrain animation): big sparkles pop round the user (0-0.55 s), sparkles race over the ground as the scene takes its tint (0.4-1.3 s), then the fog bank rises and fades (1.1-2.4 s).
   * Bright zaps as the sparkles pop, a buzzing electric sweep over the ground,
   * a humming field and crackles as lightning flickers in the fog (1.4-1.85 s).
   */
  electricterrain: () => {
    const s = new MoveSfx(2.5, 0xe7e2);
    s.sparkle(0.0, 0.55, 6, { lo: 3000, hi: 6000, gain: 0.16 });
    s.noise(0.4, 0.9, { clock: (u) => 3000 + 6000 * u, gain: env.swell(0.16), short: true });
    s.pulse(1.1, 1.3, { freq: () => 120, gain: env.swell(0.12), duty: 0.125 });
    for (const t of [1.4, 1.62, 1.84]) s.noise(t, 0.15, { clock: () => 9000, gain: env.decay(0.3) });
    return s;
  },

  /**
   * Custom (1.4 s): a rising zap as the streak shoots to the target
   * (0-0.35 s), a crackle and a buzzing flare as the ring lights up round it
   * (0.35-1.2 s).
   */
  electrify: () => {
    const s = new MoveSfx(1.4, 0xe1ef);
    s.pulse(0.0, 0.35, { freq: env.ramp(600, 2400), gain: env.swell(0.2), duty: 0.25 });
    s.noise(0.35, 0.12, { clock: () => 9000, gain: env.decay(0.3) });
    s.noise(0.4, 0.8, { clock: (u) => 4000 + 2500 * Math.sin(u * 50), gain: env.swell(0.16), short: true });
    s.paralyze(0.5, 0.2);
    return s;
  },

  /** ElectroBall.play (orb swells with a rising crackle 0-0.6 s, lobbed 0.6-0.9 s, bursts at 0.9 s, bolts to 1.45 s): a rising buzz, an arc whoosh, a zap crash. */
  electroball: () => {
    const s = new MoveSfx(1.45, 0xe1ba);
    s.noise(0.0, 0.6, { clock: () => 5000, gain: (u) => 0.18 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 10 * u)) * Math.min(1, u * 2), short: true });
    s.pulse(0.0, 0.6, { freq: (u) => 700 + 500 * u, gain: env.ramp(0.06, 0.16), duty: 0.25 });
    s.whoosh(0.6, 0.3, { from: 1500, to: 5000, gain: 0.25 });
    s.noise(0.9, 0.2, { clock: (u) => 18000 - 12000 * u, gain: env.attackDecay(0.6, 0.03) });
    s.pulse(0.9, 0.25, { freq: (u) => 1800 - 1400 * u, gain: env.decay(0.35, 2), duty: 0.25 });
    s.sparkle(0.95, 0.35, 6, { gain: 0.15 });
    return s;
  },

  /** ElectroWeb.play (web splats at 0.45 s, crackles to 1.0 s, Speed-drop fleck at 0.8 s, blue haze to 1.7 s): a crackling zap, then the stat-down jingle. */
  electroweb: () => {
    const s = new MoveSfx(1.7, 0xe1eb);
    s.noise(0.0, 0.45, { clock: () => 6000, gain: (u) => 0.28 * Math.min(1, u * 8), short: true });
    s.thud(0.45, 0.5, 0.5);
    for (let i = 0; i < 6; i++) s.pulse(0.45 + i * 0.09 + s.random() * 0.03, 0.06, { freq: (u) => 2000 - 1000 * u, gain: env.decay(0.25, 1), duty: 0.125 });
    s.pulse(0.45, 0.5, { freq: env.ramp(400, 250), gain: env.decay(0.15, 1), duty: 0.25 });
    s.statDown(0.8, 0.22);
    return s;
  },

  /** Custom (night 0-0.3 s, crackling silhouette 0.3-0.8 s, orb swells 0.8-1.1 s, flies 1.1-1.45 s, hit 1.45 s, sparks to ~2.1 s, clears to ~2.4 s): crackle, swelling hum, rush, big zap crash. */
  fusionbolt: () => {
    const s = new MoveSfx(2.45, 0xf0b0);
    s.noise(0.3, 0.5, { clock: () => 5000, gain: env.swell(0.14), short: true });
    for (const at of [0.35, 0.5, 0.68]) s.pulse(at, 0.05, { freq: () => 2000 + s.random() * 800, gain: env.decay(0.1, 1), duty: 0.25 });
    s.pulse(0.8, 0.3, { freq: (u) => 150 + 250 * u, gain: env.ramp(0.08, 0.18), duty: 0.125 });
    s.noise(1.1, 0.35, { clock: (u) => 3000 + 5000 * u, gain: env.ramp(0.08, 0.25), short: true });
    s.thud(1.45, 0.75, 0.8);
    s.noise(1.45, 0.6, { clock: (u) => 9000 - 5000 * u, gain: env.attackDecay(0.35, 0.03), short: true });
    for (const at of [1.6, 1.78, 1.95]) s.pulse(at, 0.06, { freq: () => 2400 + s.random() * 800, gain: env.decay(0.14, 1), duty: 0.25 });
    return s;
  },

  /**
   * Custom (2.1 s): a dark storm hum (0-1.9 s), a barrage of lightning cracks
   * as bolts rain down all over the field (0.15-1.2 s), then a fizzing sweep
   * as the sparks spray across (1.0-1.8 s).
   */
  iondeluge: () => {
    const s = new MoveSfx(2.1, 0x10de);
    s.pulse(0.0, 1.9, { freq: () => 98, gain: env.swell(0.1), duty: 0.125 });
    for (let i = 0; i < 12; i++) {
      const crack = 8000 + 3000 * s.random();
      s.noise(0.15 + i * 0.08, 0.1, { clock: () => crack, gain: env.decay(0.22) });
    }
    s.rumble(0.3, 0.9, { from: 400, to: 200, gain: 0.14 });
    s.noise(1.0, 0.8, { clock: (u) => 3000 + 5000 * u, gain: env.swell(0.14), short: true });
    s.sparkle(1.0, 0.8, 8, { lo: 2500, hi: 5000, gain: 0.1 });
    return s;
  },

  /**
   * Custom (2.2 s): a pulsing magnetic hum while the rings circle the user
   * (0.1-1.1 s) with crackles as white lightning flickers (0.1-0.9 s), then
   * the stat-up run (1.15 s).
   */
  magneticflux: () => {
    const s = new MoveSfx(2.2, 0xf1c5);
    s.wave(0.1, 1.0, { freq: (u) => 220 + 30 * Math.sin(u * 40), gain: env.swell(0.16) });
    s.pulse(0.1, 1.0, { freq: (u) => 110 + 15 * Math.sin(u * 40), gain: env.swell(0.08), duty: 0.125 });
    for (let i = 0; i < 5; i++) s.noise(0.1 + i * 0.17, 0.08, { clock: () => 9000, gain: env.decay(0.18) });
    s.statUp(1.15);
    return s;
  },

  /** MagnetRise.play (sparks stream up 0.1-1.1 s, the user lifts off 0.25-0.55 s, hovers 0.55-1.25 s, settles 1.25-1.45 s): a buzzing magnetic hum rising in pitch, holding, then dipping. */
  magnetrise: () => {
    const s = new MoveSfx(1.6, 0x3a91);
    s.pulse(0.1, 1.35, { freq: (u) => (u < 0.25 ? 200 + 1000 * u : u < 0.8 ? 450 : 450 - 900 * (u - 0.8)) * (1 + 0.02 * Math.sin(2 * Math.PI * 30 * u)), gain: env.swell(0.2), duty: 0.25 });
    s.noise(0.1, 1.0, { clock: () => 6500, gain: env.swell(0.08), short: true });
    s.sparkle(0.25, 0.8, 6, { lo: 2500, hi: 4500, gain: 0.1 });
    return s;
  },

  /**
   * Custom (1.9 s): crackling cheeks as the scene flashes yellow (0-0.45 s),
   * squeaky rubbing as the user nuzzles the target (0.67-1.05 s, hit at
   * 0.67 s), then the paralysis zaps as the sparks pop (1.07 s).
   */
  nuzzle: () => {
    const s = new MoveSfx(1.9, 0x9e22);
    s.noise(0.0, 0.45, { clock: (u) => 5000 + 3000 * Math.sin(u * 50), gain: env.swell(0.14), short: true });
    s.whoosh(0.45, 0.2, { from: 1500, to: 4000, gain: 0.14 });
    s.thud(0.67, 0.25, 0.15);
    for (const t of [0.72, 0.84, 0.96]) s.pulse(t, 0.08, { freq: env.ramp(1400, 1800), gain: env.swell(0.14), duty: 0.5 });
    s.paralyze(1.07, 0.24);
    return s;
  },

  /**
   * Custom (2.75 s): little pops as red sparks fly from the cheeks
   * (0-0.58 s), a crackling burst of lightning across the field (0.58-1.2 s)
   * that strikes the target with a fiery crack at 0.88 s, then a soft green
   * chime and the drain run as the user heals (1.45 s).
   */
  paraboliccharge: () => {
    const s = new MoveSfx(2.75, 0xe1ac);
    for (const t of [0.05, 0.11, 0.17, 0.23]) s.pulse(t, 0.06, { freq: env.ramp(1800, 2600), gain: env.decay(0.16), duty: 0.25 });
    s.noise(0.58, 0.6, { clock: (u) => 9000 - 3000 * u, gain: env.attackDecay(0.24, 0.05) });
    s.noise(0.88, 0.25, { clock: () => 6000, gain: env.decay(0.35) });
    s.thud(0.88, 0.4, 0.4);
    s.chord(1.45, 0.5, [79, 83, 86], { rate: 0.04, gain: 0.14 });
    s.drain(1.5);
    return s;
  },

  /** ShockWave.play (dark 0-0.2 s, light orbs gather into the crackling user 0.1-0.65 s, bolts flash out round its feet 0.65-0.95 s, the target glows and crackles 0.95-1.35 s, scene clears to 1.55 s): a rising electric fizz, a sharp discharge, then a buzzing zap on the target. */
  shockwave: () => {
    const s = new MoveSfx(1.7, 0x5c0e);
    s.noise(0.1, 0.55, { clock: (u) => 5000 + 3000 * Math.sin(2 * Math.PI * 7 * u), gain: env.ramp(0.05, 0.22), short: true });
    s.pulse(0.1, 0.55, { freq: (u) => 500 + 700 * u, gain: env.swell(0.1), duty: 0.25 });
    s.noise(0.65, 0.2, { clock: () => 9000, gain: env.attackDecay(0.4, 0.05), short: true });
    s.pulse(0.65, 0.2, { freq: (u) => 1600 - 800 * u, gain: env.decay(0.18, 1.5), duty: 0.25 });
    s.noise(0.95, 0.4, { clock: (u) => 6000 + 2500 * Math.sin(2 * Math.PI * 11 * u), gain: env.attackDecay(0.35, 0.05), short: true });
    s.pulse(0.95, 0.3, { freq: (u) => 1800 - 1200 * u, gain: env.decay(0.2, 1.5), duty: 0.25 });
    s.thud(0.95, 0.3, 0.3);
    return s;
  },

  /** Spark.play (user crackles 0-0.45 s, light flares 0.25-0.5 s, dashes 0.45-0.6 s, hit 0.6 s, target crackles 0.6-1.0 s): a building electric fizz, a zap and a crackling hit. */
  spark: () => {
    const s = new MoveSfx(1.1, 0x5a2c);
    s.noise(0.0, 0.45, { clock: (u) => 3000 + 3000 * Math.sin(2 * Math.PI * 9 * u), gain: env.swell(0.18) });
    s.pulse(0.25, 0.25, { freq: env.ramp(600, 1800), gain: env.swell(0.12), duty: 0.125 });
    s.whoosh(0.45, 0.15, { from: 2000, to: 8000, gain: 0.25 });
    s.thud(0.6, 0.55, 0.5);
    s.paralyze(0.6, 0.22);
    return s;
  },

  /** ThunderFang.play (jaw snaps shut 0.45 s and grinds, yellow electric ball bursts 0.45-0.97 s, bolts crackle 0.51-1.16 s, sparks scatter to 1.2 s): a fang snap, an electric zap and crackling paralysis. */
  thunderfang: () => {
    const s = new MoveSfx(1.4, 0x7f4a);
    s.noise(0.0, 0.45, { clock: env.ramp(3000, 8000), gain: env.ramp(0.06, 0.2), short: true });
    s.noise(0.45, 0.07, { clock: () => 13000, gain: env.decay(0.4, 1) });
    s.thud(0.45, 0.5, 0.4);
    s.noise(0.5, 0.55, { clock: env.ramp(11000, 3500), gain: env.attackDecay(0.3, 0.06) });
    s.paralyze(0.62, 0.22);
    s.sparkle(0.6, 0.5, 6, { lo: 2600, hi: 5200, gain: 0.12 });
    return s;
  },

  /**
   * FxEffects.playElementalPunch: the fist zooms in (0-0.15 s) and slams the
   * target, then 16 spark bolts burst out and fade (0.15-~1.3 s). Electric
   * punch: whoosh, hard hit with a crack, a crackling spark cloud dying off.
   */
  thunderpunch: () => {
    const s = new MoveSfx(1.35, 0x7f9c);
    s.whoosh(0.0, 0.15, { from: 2500, to: 9000, gain: 0.3 });
    s.thud(0.15, 0.7, 0.7);
    s.noise(0.15, 0.2, { clock: (u) => 20000 - 12000 * u, gain: env.attackDecay(0.45, 0.02) });
    s.noise(0.17, 1.0, { clock: () => 6500, gain: (u) => 0.22 * Math.min(1, u * 10) * Math.pow(1 - u, 1.4), short: true });
    for (let i = 0; i < 10; i++) {
      const at = 0.2 + i * 0.09 + s.random() * 0.03;
      s.pulse(at, 0.04, { freq: (u) => (1800 + s.random() * 1800) * (1 - 0.4 * u), gain: env.decay(0.2 - i * 0.012, 1), duty: 0.125 });
    }
    return s;
  },

  /** Custom (dark 0-0.2 s, a thin bolt flickers down three times 0.2-0.5 s, hit 0.25 s, sparks crackle 0.5-0.9 s, dark lifts 0.9-1.1 s): three sharp zaps, then a fizzing crackle. */
  thundershock: () => {
    const s = new MoveSfx(1.15, 0x75c0);
    for (let i = 0; i < 3; i++) {
      const at = 0.2 + i * 0.1;
      s.noise(at, 0.1, { clock: (u) => 18000 - 10000 * u, gain: env.attackDecay(i ? 0.3 : 0.45, 0.03) });
      s.pulse(at, 0.1, { freq: (u) => 1800 - 1200 * u, gain: env.decay(0.22, 2), duty: 0.25 });
    }
    s.noise(0.5, 0.4, { clock: () => 5500, gain: (u) => 0.14 * (1 - u) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 16 * u)), short: true });
    return s;
  },

  /**
   * ElectricMoveAnimations.playThunderWave: the scene darkens (0-0.3 s),
   * seven electric arcs whirl in round the target (0.3-1.62 s), then the
   * target turns yellow while 14 little bolts crackle (1.66-2.5 s, a shake
   * every 4th), the tint and dark fade (to ~3.0 s). A low hum, a tightening
   * spiral of buzzing zaps, then a crackling paralysis.
   */
  thunderwave: () => {
    const s = new MoveSfx(3.1, 0x7e3a);
    s.pulse(0.0, 0.32, { freq: env.ramp(60, 80), gain: env.ramp(0.02, 0.12), duty: 0.5 });
    // Whirlpool of arcs: a buzz that winds up in pitch and speed.
    s.noise(0.3, 1.32, { clock: env.ramp(3000, 8000), gain: (u) => 0.2 * Math.min(1, u * 4) * (0.6 + 0.4 * Math.sin(2 * Math.PI * (4 + 10 * u) * u)), short: true });
    s.pulse(0.3, 1.32, { freq: (u) => 200 * Math.pow(4, u) * (1 + 0.04 * Math.sin(2 * Math.PI * 30 * u)), gain: (u) => 0.12 * Math.min(1, u * 3), duty: 0.25 });
    for (let i = 0; i < 7; i++) s.pulse(0.3 + i * 0.07, 0.08, { freq: env.ramp(1400, 900), gain: env.decay(0.14, 1), duty: 0.125 });
    // Paralysed: the hold zap, then 14 bolts crackling.
    s.noise(1.62, 0.12, { clock: (u) => 18000 - 9000 * u, gain: env.attackDecay(0.45, 0.03) });
    for (let i = 0; i < 14; i++) {
      const at = 1.66 + i * 0.065;
      const g = i % 4 === 0 ? 0.38 : 0.24;
      s.noise(at, 0.04, { clock: () => 7000 + s.random() * 3000, gain: env.decay(g, 1), short: true });
      s.pulse(at, 0.045, { freq: (u) => (1500 + s.random() * 900) * (1 - 0.4 * u), gain: env.decay(g * 0.6, 1), duty: 0.25 });
    }
    s.noise(1.62, 1.1, { clock: () => 5000, gain: (u) => 0.1 * Math.min(1, u * 8) * Math.pow(1 - u, 1.2), short: true });
    s.pulse(2.6, 0.4, { freq: env.ramp(80, 55), gain: env.decay(0.08, 1.5), duty: 0.5 });
    return s;
  },

  /**
   * VoltSwitch: the scene dims (0-0.25 s), a crackling ball forms on the user
   * (0.25-0.6 s), shoots over (0.6-0.85 s) and bursts into a big spark with
   * bolts flying off (0.85-1.45 s); the scene clears (to ~1.65 s). A swelling
   * crackle, a zip, a bright zap.
   */
  voltswitch: () => {
    const s = new MoveSfx(1.75, 0x7051);
    s.noise(0.25, 0.6, { clock: () => 6000, gain: env.ramp(0.08, 0.22), short: true });
    s.pulse(0.25, 0.6, { freq: (u) => 900 + 900 * u, gain: env.ramp(0.05, 0.15), duty: 0.25 });
    s.whoosh(0.6, 0.25, { from: 2500, to: 8000, gain: 0.15 });
    s.noise(0.85, 0.2, { clock: (u) => 18000 - 12000 * u, gain: env.attackDecay(0.55, 0.03) });
    s.pulse(0.85, 0.25, { freq: (u) => 1800 - 1400 * u, gain: env.decay(0.35, 2), duty: 0.25 });
    s.noise(1.0, 0.45, { clock: () => 7000, gain: env.decay(0.15, 1.5), short: true });
    return s;
  },

  /**
   * ElectricMoveAnimations.playVoltTackle: dark (0-0.3 s), a pulsing electric
   * ball crackles round the user (0.3-1.3 s), the charge (1.3-1.55 s), the hit
   * with sparks on the target (1.55-2.45 s, jolts every 0.22 s), recoil at
   * ~2.75 s. A swelling buzz, a zapping rush, a crackling blast.
   */
  volttackle: () => {
    const s = new MoveSfx(3.1, 0x701a);
    s.noise(0.3, 1.0, { clock: (u) => 5000 + 2500 * Math.sin(2 * Math.PI * 2.5 * u), gain: env.swell(0.2), short: true });
    s.pulse(0.3, 1.0, { freq: (u) => 110 + 25 * Math.sin(2 * Math.PI * 2.5 * u), gain: env.swell(0.16), duty: 0.5 });
    s.noise(1.3, 0.25, { clock: env.ramp(3000, 12000), gain: env.ramp(0.1, 0.4), short: true });
    s.thud(1.55, 0.8, 0.85);
    s.noise(1.55, 0.25, { clock: (u) => 20000 - 14000 * u, gain: env.attackDecay(0.45, 0.02) });
    s.pulse(1.55, 0.3, { freq: (u) => 1600 - 1300 * u, gain: env.decay(0.3, 2), duty: 0.25 });
    s.noise(1.6, 0.85, { clock: () => 6500, gain: env.swell(0.18), short: true });
    for (const at of [1.77, 1.99, 2.21]) s.noise(at, 0.06, { clock: () => 14000, gain: env.decay(0.22, 1.5) });
    s.thud(2.75, 0.3, 0.3);
    s.noise(2.75, 0.25, { clock: () => 6000, gain: env.decay(0.15, 1.5), short: true });
    return s;
  },

  /**
   * WildCharge: sparks crackle round the user (0-0.45 s), a glowing ball swells
   * (0.45-0.8 s), the charge (0.8-1.06 s, hit 0.92 s), lightning crackles over
   * the target (0.92-1.4 s), it blinks dark (1.17-1.57 s), recoil at ~1.7 s.
   * A building crackle, a slam with a zap, a crackling tail, a jolt back.
   */
  wildcharge: () => {
    const s = new MoveSfx(2.0, 0x3e61);
    s.noise(0.0, 0.8, { clock: env.ramp(3000, 9000), gain: env.ramp(0.08, 0.3), short: true });
    s.pulse(0.45, 0.35, { freq: env.ramp(400, 1200), gain: env.ramp(0.04, 0.14), duty: 0.25 });
    s.whoosh(0.8, 0.12, { from: 2000, to: 6000, gain: 0.2 });
    s.thud(0.92, 0.75, 0.8);
    s.noise(0.92, 0.22, { clock: (u) => 20000 - 14000 * u, gain: env.attackDecay(0.45, 0.02) });
    s.pulse(0.92, 0.25, { freq: (u) => 1600 - 1200 * u, gain: env.decay(0.3, 2), duty: 0.25 });
    s.noise(1.05, 0.4, { clock: () => 6000, gain: env.decay(0.2, 1.5), short: true });
    s.thud(1.69, 0.3, 0.3);
    s.noise(1.69, 0.2, { clock: () => 6000, gain: env.decay(0.15, 2), short: true });
    return s;
  },

  /** Generic beam (grows 0.26 s, holds 0.33 s, fades to 0.79 s) + paralysis fleck (~0.82 s): a booming electric cannon shot. */
  zapcannon: () => {
    const s = new MoveSfx(1.3, 0x3e62);
    s.pulse(0.0, 0.26, { freq: env.ramp(150, 700), gain: env.ramp(0.08, 0.3), duty: 0.25 });
    s.thud(0.26, 0.55, 0.9);
    s.noise(0.26, 0.53, { clock: (u) => 7000 + 2000 * Math.sin(2 * Math.PI * 8 * u), gain: (u) => 0.32 * Math.min(1, (1 - u) * 2.5), short: true });
    s.pulse(0.26, 0.53, { freq: (u) => 110 * (1 + 0.06 * Math.sin(2 * Math.PI * 25 * u)), gain: (u) => 0.22 * (1 - u), duty: 0.5 });
    s.paralyze(0.82);
    return s;
  },
};
