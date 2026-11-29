import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/** Dragon-type move sounds: deep roars, raw draconic energy. */
export const DRAGON = {
  /** Custom (night 0-0.3 s, streaks 0.3-0.8 s, meteor hits 1.06 / 1.24 / 1.42 / 1.6 / 1.78 s, Sp. Atk drop from 2.35 s): falling stars, then five meteor crashes. */
  dracometeor: () => {
    const s = new MoveSfx(3.35, 0xd2ac);
    s.pulse(0.0, 0.35, { freq: (u) => 110 * (1 + 0.1 * Math.sin(2 * Math.PI * 12 * u)), gain: env.swell(0.22), duty: 0.25 });
    for (let i = 0; i < 5; i++) {
      s.pulse(0.3 + s.random() * 0.4, 0.12, { freq: (u) => 3200 - 1800 * u, gain: env.decay(0.08, 1), duty: 0.125 });
    }
    for (const at of [1.06, 1.24, 1.42, 1.6, 1.78]) {
      s.pulse(at - 0.26, 0.26, { freq: (u) => 1800 - 1300 * u, gain: env.ramp(0.04, 0.13), duty: 0.125 });
      s.thud(at, 0.65, 0.9);
      s.noise(at, 0.3, { clock: (u) => 8000 - 6500 * u, gain: env.attackDecay(0.35, 0.03) });
    }
    s.rumble(1.8, 0.55, { from: 450, to: 120, gain: 0.35 });
    s.statDown(2.38);
    return s;
  },

  /** DragonBreath.play (pink dragon fire gushes 0-0.68 s, first puff lands 0.3 s, target glows red 0.68-1.13 s): a roaring breath, a hit, a hot crackle. */
  dragonbreath: () => {
    const s = new MoveSfx(1.25, 0xd2b2);
    s.noise(0.0, 0.7, { clock: env.ramp(400, 1400), gain: env.swell(0.45) });
    s.pulse(0.0, 0.65, { freq: (u) => 90 + 30 * u, gain: env.swell(0.2), duty: 0.25 });
    s.thud(0.3, 0.45, 0.5);
    s.noise(0.68, 0.4, { clock: env.ramp(1500, 600), gain: env.decay(0.2, 1.5) });
    return s;
  },

  /** Custom (power-up 0-0.75 s, claw rakes hit at 0.92 / 1.27 s): a low growl as it powers up, then sharp claws. */
  dragonclaw: () => {
    const s = new MoveSfx(1.7, 0xd2c1);
    s.pulse(0.0, 0.7, { freq: (u) => 100 * (1 + 0.1 * Math.sin(2 * Math.PI * 10 * u)), gain: env.swell(0.25), duty: 0.25 });
    s.whoosh(0.05, 0.6, { from: 800, to: 4000, gain: 0.15 });
    s.sparkle(0.1, 0.55, 6, { lo: 3000, hi: 5500, gain: 0.1 });
    for (const at of [0.92, 1.27]) {
      s.whoosh(at - 0.12, 0.13, { from: 2000, to: 9000, gain: 0.3 });
      s.slash(at, 0.6);
      s.thud(at, 0.4, 0.5);
    }
    return s;
  },

  /** Custom (red storm 0-1.5 s, stat sparkles from 1.55 s): a mystic, swirling dance with crackles. */
  dragondance: () => {
    const s = new MoveSfx(2.3, 0xd2dd);
    s.arpeggio(0.02, [57, 60, 64, 67, 69, 72, 76, 79], 0.15, { gain: 0.2, voice: 'wave', hold: 0.2 });
    s.noise(0.02, 1.45, { clock: (u) => 2000 + 1500 * Math.sin(2 * Math.PI * 4 * u), gain: env.swell(0.17) });
    // Little electric crackles through the storm.
    for (let i = 0; i < 9; i++) {
      s.noise(0.25 + s.random() * 1.0, 0.05, { clock: () => 12000, gain: env.decay(0.18, 1), short: true });
    }
    s.statUp(1.55);
    return s;
  },

  /** Custom (dark 0-0.25 s, orb swells 0.25-0.75 s, shock stream 0.75-1.6 s, hits 1.09 / 1.31 s): a growling orb, then a roaring blast. */
  dragonpulse: () => {
    const s = new MoveSfx(2.0, 0xd2be);
    s.pulse(0.0, 0.75, { freq: (u) => 82 * (1 + 0.08 * Math.sin(2 * Math.PI * 14 * u)), gain: env.ramp(0.08, 0.28), duty: 0.25 });
    s.wave(0.25, 0.5, { freq: (u) => 220 + 260 * u, gain: env.ramp(0.08, 0.22) });
    s.noise(0.75, 0.85, { clock: (u) => 1800 + 2500 * Math.sin(Math.PI * u), gain: env.swell(0.35) });
    for (let i = 0; i < 8; i++) s.pulse(0.75 + i * 0.11, 0.1, { freq: env.ramp(330, 200), gain: env.decay(0.14, 1), duty: 0.5 });
    s.thud(1.09, 0.75, 0.9);
    s.noise(1.09, 0.3, { clock: (u) => 8000 - 6000 * u, gain: env.attackDecay(0.3, 0.03) });
    s.thud(1.31, 0.45, 0.6);
    return s;
  },

  /**
   * DragonMoveAnimations.playDragonRage: flame stream pours onto the target (0-0.8 s,
   * hit at 0.36 s), violet flames billow up over it (0.4-1.5 s). A rushing roar of
   * fire, a heavy hit, then a seething flame rumble that dies away.
   */
  dragonrage: () => {
    const s = new MoveSfx(1.65, 0xd2a9);
    s.noise(0.0, 0.8, { clock: env.ramp(300, 900), gain: env.ramp(0.15, 0.35) });
    s.pulse(0.0, 0.36, { freq: (u) => 70 + 50 * u, gain: env.ramp(0.1, 0.3), duty: 0.25 });
    s.thud(0.36, 0.75, 0.8);
    s.noise(0.4, 1.1, { clock: (u) => 1200 - 700 * u, gain: env.decay(0.3, 1.2) });
    s.rumble(0.4, 1.0, { from: 400, to: 120, gain: 0.25 });
    return s;
  },

  /** Custom (crescent swipe, hit 0.15 s; dust tremors 0.3 / 0.52 / 0.74 s, rocks to ~1.45 s): a slash, then crashing earth and clattering rocks. */
  dragonrush: () => {
    const s = new MoveSfx(1.6, 0xd2a7);
    s.whoosh(0.0, 0.15, { from: 2000, to: 9000, gain: 0.3 });
    s.slash(0.15, 0.55);
    s.thud(0.15, 0.6, 0.7);
    for (const at of [0.3, 0.52, 0.74]) {
      s.thud(at, 0.7, 1);
      s.noise(at, 0.3, { clock: (u) => 2500 - 1800 * u, gain: env.attackDecay(0.35, 0.05) });
    }
    for (let i = 0; i < 6; i++) {
      s.noise(0.55 + s.random() * 0.75, 0.05, { clock: () => 3500, gain: env.decay(0.18, 1), short: true });
    }
    s.rumble(0.3, 0.9, { from: 300, to: 100, gain: 0.3 });
    return s;
  },

  /** DragonTail.play (tail swipe, hit 0.5 s, target flung back 0.55-0.85 s, Poké Ball flash, slide home to 1.2 s): a wide whoosh, a heavy thud, a fling and a suck-in. */
  dragontail: () => {
    const s = new MoveSfx(1.2, 0xd27a);
    s.whoosh(0.05, 0.4, { from: 1000, to: 5000, gain: 0.35 });
    s.thud(0.5, 0.7, 0.8);
    s.noise(0.5, 0.06, { clock: () => 12000, gain: env.decay(0.3, 1) });
    s.whoosh(0.55, 0.3, { from: 6000, to: 1500, gain: 0.25 });
    s.pulse(0.9, 0.25, { freq: (u) => 1200 * Math.pow(0.5, u), gain: env.decay(0.2, 1.5), duty: 0.5 });
    return s;
  },

  /** DualChop.play (dart in 0-0.25 s, chops at 0.38 / 0.62 s, bursts to ~1.0 s): two quick dark chops, each with a spiky crack. */
  dualchop: () => {
    const s = new MoveSfx(1.0, 0xd0a1);
    s.whoosh(0.1, 0.15, { from: 2000, to: 7000, gain: 0.2 });
    for (const at of [0.38, 0.62]) {
      s.whoosh(at - 0.1, 0.12, { from: 2500, to: 9000, gain: 0.25 });
      s.thud(at, 0.55, 0.5);
      s.noise(at, 0.05, { clock: () => 12000, gain: env.decay(0.3, 1) });
    }
    return s;
  },

  /** Generic melee hit (impact 0.17 s), bp 120, no fleck: a raging growl, a crushing blow and a furious echo. */
  outrage: () => {
    const s = new MoveSfx(0.95, 0x0a7e);
    s.pulse(0.0, 0.2, { freq: (u) => (90 + 60 * u) * (1 + 0.06 * Math.sin(2 * Math.PI * 25 * u)), gain: env.ramp(0.1, 0.3), duty: 0.25 });
    s.noise(0.0, 0.18, { clock: env.ramp(800, 2500), gain: env.swell(0.2) });
    s.thud(0.17, 0.8, 1);
    s.noise(0.17, 0.3, { clock: (u) => 6000 - 4500 * u, gain: env.attackDecay(0.35, 0.03) });
    s.pulse(0.22, 0.5, { freq: (u) => 110 * (1 - 0.3 * u) * (1 + 0.05 * Math.sin(2 * Math.PI * 18 * u)), gain: env.decay(0.25, 1.2), duty: 0.25 });
    return s;
  },

  /** Custom (specks gather 0.1-0.55 s, sparkling ring bursts 0.55 s, blue time-warp rays 0.8-1.2 s, pale flash 1.2 s, rolling blasts 1.32-2.17 s with the hit at 1.67 s, clears to 2.47 s): time bends - a warped rising chord, then a rolling, echoing barrage. */
  roaroftime: () => {
    const s = new MoveSfx(2.7, 0xd1a1);
    s.wave(0.1, 0.45, { freq: env.ramp(600, 1600), gain: env.swell(0.12) });
    s.thud(0.55, 0.5, 0.8);
    s.sparkle(0.55, 0.4, 6, { lo: 4000, hi: 7000, gain: 0.12 });
    s.pulse(0.75, 0.5, { freq: (u) => (110 + 110 * u) * (1 + 0.05 * Math.sin(2 * Math.PI * 9 * u)), gain: env.swell(0.22), duty: 0.25 });
    s.wave(0.75, 0.5, { freq: (u) => (165 + 165 * u) * (1 - 0.05 * Math.sin(2 * Math.PI * 9 * u)), gain: env.swell(0.18) });
    s.noise(1.2, 0.1, { clock: () => 12000, gain: env.decay(0.25, 1) });
    for (let i = 0; i < 6; i++) s.noise(1.32 + i * 0.13, 0.25, { clock: (u) => 2500 - 1500 * u, gain: env.attackDecay(0.22, 0.1) });
    s.thud(1.67, 0.9, 1);
    s.rumble(1.67, 0.8, { from: 600, to: 110, gain: 0.35 });
    for (const [d, g] of [[0, 0.22], [0.2, 0.14], [0.4, 0.08]]) s.pulse(1.75 + d, 0.4, { freq: (u) => 147 * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * u)), gain: env.decay(g, 1.5), duty: 0.5 });
    return s;
  },

  /** Custom (dark 0-0.25 s, rift swirls round the user 0.25-0.85 s, blackout 0.85 s, black holes tear on the target, hits 1.05 / 1.37 s, clears to 2.1 s): warped space swirls, then rips open twice with a roar. */
  spacialrend: () => {
    const s = new MoveSfx(2.3, 0x5ace);
    s.wave(0.25, 0.6, { freq: (u) => 200 + 300 * Math.sin(Math.PI * u) + 40 * Math.sin(2 * Math.PI * 12 * u), gain: env.swell(0.22) });
    s.noise(0.25, 0.6, { clock: (u) => 1500 + 2500 * Math.sin(Math.PI * u), gain: env.swell(0.15) });
    for (const [at, g] of [[1.05, 0.9], [1.37, 0.65]]) {
      s.slash(at - 0.02, 0.45 * g);
      s.thud(at, 0.6 * g, 0.9);
      s.pulse(at, 0.4, { freq: (u) => 900 * Math.pow(0.3, u) * (1 + 0.05 * Math.sin(2 * Math.PI * 20 * u)), gain: env.decay(0.25 * g, 1.2), duty: 0.25 });
    }
    return s;
  },

  /** Twister.play (twister rises 0-0.4 s, whirls to 1.1 s buffeting the target at 0.3 / 0.6 / 0.9 s, fades to ~1.35 s): a howling, swirling wind with three gusting hits. */
  twister: () => {
    const s = new MoveSfx(1.45, 0x7015);
    s.noise(0.0, 1.3, { clock: (u) => 1500 + 1200 * Math.sin(2 * Math.PI * 4 * u), gain: (u) => 0.28 * Math.min(u * 4, 1) * (u > 0.82 ? (1 - u) / 0.18 : 1) });
    s.wave(0.0, 1.2, { freq: (u) => 500 + 200 * Math.sin(2 * Math.PI * 3 * u), gain: env.swell(0.08) });
    for (const at of [0.3, 0.6, 0.9]) s.thud(at, 0.35, 0.4);
    return s;
  },
};
