import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/** Dark-type move sounds. */
export const DARK = {
  /** Assurance.play (huge hand appears 0-0.25 s, shrinks down onto the target 0.25-0.7 s, burst + orbs scatter 0.7-1.25 s): a falling swoop, a heavy slap, then sparkling scatter. */
  assurance: () => {
    const s = new MoveSfx(1.35, 0xa55a);
    s.whoosh(0.2, 0.5, { from: 2500, to: 700, gain: 0.3 });
    s.thud(0.7, 0.65, 0.6);
    s.noise(0.7, 0.06, { clock: () => 9000, gain: env.decay(0.4, 1), short: true });
    s.sparkle(0.75, 0.45, 6, { lo: 2000, hi: 3800, gain: 0.14 });
    return s;
  },

  /** BeatUp.play (3 blows at 0.15 / 0.45 / 0.75 s, a shadow streaking in before each): swish - thump, three times. */
  beatup: () => {
    const s = new MoveSfx(1.1, 0xbea7);
    for (const [i, at] of [0.15, 0.45, 0.75].entries()) {
      s.whoosh(at - 0.12, 0.12, { from: 1000, to: 4000, gain: 0.22 });
      s.thud(at, 0.6 - i * 0.05, 0.45);
      s.noise(at, 0.05, { clock: () => 3000, gain: env.decay(0.25, 1.5) });
    }
    return s;
  },

  /** DarkMoveAnimations.playBite: jaws open and close (0.45 s), snap with sparks, fade (~0.9 s). */
  bite: () => {
    const s = new MoveSfx(0.9, 0xb17e);
    s.pulse(0.02, 0.43, { freq: env.ramp(120, 240), gain: env.ramp(0.05, 0.2), duty: 0.125 });
    s.noise(0.45, 0.06, { clock: () => 14000, gain: env.decay(0.6, 1) });
    s.pulse(0.45, 0.05, { freq: () => 1400, gain: env.decay(0.35, 1), duty: 0.25 });
    s.pulse(0.5, 0.05, { freq: () => 1100, gain: env.decay(0.3, 1), duty: 0.25 });
    s.thud(0.45, 0.45, 0.3);
    s.sparkle(0.48, 0.25, 5, { gain: 0.14 });
    return s;
  },

  /**
   * DarkMoveAnimations.playCrunch: black (0-0.25 s), purple swirl (0.25-0.55 s), the jaw
   * opens and snaps shut at ~1.0 s, grinds at ~1.25 / ~1.5 s, lets go by ~1.95 s, the
   * backdrop clears by ~2.3 s. A low growl, then sharp fangs crunching down three times.
   */
  crunch: () => {
    const s = new MoveSfx(2.3, 0xc2a7);
    s.noise(0.25, 0.75, { clock: () => 700, gain: env.swell(0.12) });
    s.pulse(0.55, 0.45, { freq: env.ramp(110, 200), gain: env.ramp(0.05, 0.2), duty: 0.125 });
    [[1.0, 0.6], [1.25, 0.45], [1.5, 0.45]].forEach(([at, g]) => {
      s.noise(at, 0.06, { clock: () => 9000, gain: env.decay(g, 1) });
      s.thud(at, g * 0.9, 0.45);
    });
    return s;
  },


  /**
   * DarkMoveAnimations.playDarkPulse: the scene greys out (0.28 s), five dark
   * rings spread every 0.17 s (1 s each), the target is hit as the first waves
   * pass, then the scene clears (to ~2.3 s).
   */
  darkpulse: () => {
    const s = new MoveSfx(2.35, 0xda75);
    s.pulse(0.0, 2.2, { freq: () => 55, gain: (u) => 0.16 * Math.min(1, u * 8) * Math.min(1, (1 - u) * 5), duty: 0.25 });
    for (let i = 0; i < 5; i++) {
      const at = 0.28 + i * 0.17;
      s.pulse(at, 0.3, { freq: (u) => 160 * Math.pow(0.55, u), gain: env.decay(0.35, 1.5), duty: 0.5 });
      s.noise(at, 0.3, { clock: env.ramp(1800, 600), gain: env.swell(0.12) });
    }
    for (const at of [0.55, 0.72, 0.89]) s.thud(at, 0.35, 0.4);
    return s;
  },

  /** DarkVoid.play (curtains 0-0.3 s, hole opens 0.2-0.45 s, target sinks 0.65-1.1 s, curtains darken 0.95-1.3 s, clears to 1.5 s, sleep Zs 1.5-2.3 s): an eerie drone, a sinking sweep, then the drowsy sleep tune. */
  darkvoid: () => {
    const s = new MoveSfx(2.4, 0xd7a1);
    s.wave(0.0, 1.4, { freq: (u) => 110 * (1 + 0.05 * Math.sin(2 * Math.PI * 3 * u)), gain: env.swell(0.24) });
    s.wave(0.2, 0.3, { freq: env.ramp(400, 150), gain: env.decay(0.16, 1) });
    s.whoosh(0.65, 0.45, { from: 1500, to: 300, gain: 0.28 });
    s.rumble(0.95, 0.4, { from: 200, to: 80, gain: 0.25 });
    s.sleep(1.5);
    return s;
  },

  /** Embargo.play (hexagon rows slide onto the target 0-0.65 s, lock + flicker 0.65-1.0 s, drift apart 1.0-1.35 s): a sliding hum, a hard locking clack, a fading buzz. */
  embargo: () => {
    const s = new MoveSfx(1.5, 0xe4b0);
    s.wave(0.0, 0.65, { freq: env.ramp(300, 700), gain: env.ramp(0.06, 0.2) });
    s.thud(0.65, 0.4, 0.3);
    s.pulse(0.65, 0.06, { freq: () => 1200, gain: env.decay(0.3, 1), duty: 0.5 });
    s.pulse(0.7, 0.35, { freq: () => 600, gain: (u) => 0.12 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 12 * u)) * (1 - u), duty: 0.25 });
    s.wave(1.0, 0.35, { freq: env.ramp(700, 300), gain: env.decay(0.1, 1.5) });
    return s;
  },

  /** FakeTears.play (three sobs at 0 / 0.2 / 0.4 s spray tears that splash on the target 0.45-0.95 s, Sp. Def drop from 0.95 s): three sobbing whimpers, drippy splashes, then the stat-down. */
  faketears: () => {
    const s = new MoveSfx(1.9, 0xfa7e);
    for (const at of [0.0, 0.2, 0.4]) {
      s.pulse(at, 0.18, { freq: (u) => (1400 - 500 * u) * (1 + 0.04 * Math.sin(2 * Math.PI * 30 * u)), gain: env.swell(0.22), duty: 0.25 });
    }
    s.bubbles(0.45, 0.5, 5, { lo: 1500, hi: 2500, gain: 0.12 });
    s.statDown(0.95);
    return s;
  },

  /** FeintAttack.play (scene darkens 0-0.25 s, user vanishes 0.2-0.45 s, unseen hit 0.55 s, user fades back 0.8-1.15 s): a sly vanishing zip, a sudden blow, then a shimmer back. */
  feintattack: () => {
    const s = new MoveSfx(1.25, 0xfe1a);
    s.pulse(0.2, 0.25, { freq: env.ramp(400, 1200), gain: env.decay(0.18, 1), duty: 0.125 });
    s.whoosh(0.4, 0.15, { from: 3000, to: 1200, gain: 0.25 });
    s.thud(0.55, 0.6, 0.6);
    s.sparkle(0.55, 0.3, 5, { gain: 0.12 });
    s.pulse(0.8, 0.3, { freq: env.ramp(1200, 400), gain: env.decay(0.12, 1), duty: 0.125 });
    return s;
  },

  /** Flatter.play (confetti rains on the target 0-0.7 s, its Sp. Atk rises 0.7-1.5 s, then birds circle it 1.5-2.4 s): a cheery fanfare with twinkles, the stat-up, then the confusion warble. */
  flatter: () => {
    const s = new MoveSfx(2.4, 0xf1a7);
    s.arpeggio(0.02, [72, 76, 79, 76, 81, 79], 0.1, { gain: 0.26, voice: 'wave', hold: 0.14 });
    s.arpeggio(0.02, [84, 88, 91, 88, 93, 91], 0.1, { gain: 0.07, duty: 0.25, hold: 0.08 });
    s.sparkle(0.1, 0.55, 6, { lo: 3000, hi: 5000, gain: 0.1 });
    s.statUp(0.7);
    s.confusion(1.5, 0.22);
    return s;
  },

  /** Fling.play (item flares 0-0.15 s, flies to the target 0.15-0.55 s, bursts into white puffs at 0.55 s): a quick wind-up, a whizz, a puffy thump. */
  fling: () => {
    const s = new MoveSfx(1.15, 0xf119);
    s.wave(0.0, 0.15, { freq: env.ramp(800, 1600), gain: env.swell(0.14) });
    s.whoosh(0.15, 0.4, { from: 1500, to: 5000, gain: 0.32 });
    s.thud(0.55, 0.6, 0.5);
    s.noise(0.55, 0.4, { clock: () => 3500, gain: env.decay(0.22, 1.2) });
    return s;
  },

  /** Custom (sneak 0-0.3 s, hit 0.3 s with yellow ring to 0.8 s, specks drift 0.6-1.2 s): a sly creep, a sneering sting, falling glints. */
  foulplay: () => {
    const s = new MoveSfx(1.35, 0xf0a1);
    s.pulse(0.0, 0.3, { freq: (u) => 330 - 120 * u, gain: env.ramp(0.08, 0.2), duty: 0.125 });
    s.whoosh(0.1, 0.2, { from: 2500, to: 8000, gain: 0.22 });
    s.thud(0.3, 0.7, 0.7);
    s.pulse(0.3, 0.45, { freq: (u) => 220 * (1 + 0.06 * Math.sin(2 * Math.PI * 7 * u)), gain: env.decay(0.18, 1.5), duty: 0.25 });
    s.pulse(0.3, 0.45, { freq: (u) => 233 * (1 + 0.06 * Math.sin(2 * Math.PI * 7 * u)), gain: env.decay(0.12, 1.5), duty: 0.5 });
    s.sparkle(0.6, 0.6, 5, { lo: 2400, hi: 4000, gain: 0.1 });
    return s;
  },

  /** Custom (scrapes with glints at 0.1 / 0.4 s, orange sparks + stat-up 0.6-1.8 s): two claw scrapes, then the stat-up jingle. */
  honeclaws: () => {
    const s = new MoveSfx(1.9, 0x40c1);
    for (const at of [0.1, 0.4]) {
      s.noise(at, 0.2, { clock: (u) => 9000 + 5000 * u, gain: env.swell(0.28), short: true });
      s.pulse(at, 0.18, { freq: (u) => 2400 + 800 * u, gain: env.decay(0.12, 1.5), duty: 0.125 });
    }
    s.statUp(0.65);
    s.sparkle(0.7, 1.0, 6, { lo: 3000, hi: 5500, gain: 0.08 });
    return s;
  },

  /**
   * Custom (3.8 s): a dark hum as the portals circle the user (0.3-1.0 s), a
   * warping warble as the scene melts (1.0-1.2 s), six heavy blows from the
   * portals (1.48-2.33 s, 0.17 s apart), then the user's Defense drop (2.95 s).
   */
  hyperspacefury: () => {
    const s = new MoveSfx(3.9, 0x4f5f);
    s.pulse(0.3, 0.7, { freq: (u) => 110 + 60 * Math.sin(2 * Math.PI * 4 * u), gain: env.swell(0.2), duty: 0.25 });
    s.whoosh(0.3, 0.7, { from: 800, to: 3000, gain: 0.18 });
    s.wave(1.0, 0.3, { freq: (u) => 400 + 300 * Math.sin(2 * Math.PI * 6 * u), gain: env.swell(0.14) });
    for (let i = 0; i < 6; i++) {
      const at = 1.48 + i * 0.17;
      s.noise(at - 0.1, 0.1, { clock: env.ramp(2000, 6000), gain: env.swell(0.1) });
      s.thud(at, 0.5, 0.6);
    }
    s.rumble(1.5, 1.0, { from: 400, to: 120, gain: 0.2 });
    s.statDown(2.95, 0.24);
    return s;
  },

  /** Memento.play (scene darkens and the user turns to shadow 0-0.4 s, a shadow orb wells up 0.3-0.55 s and drifts over 0.55-1.0 s, the target darkens 1.0-1.25 s, scene clears to 1.45 s, Atk / Sp. Atk drop 1.45-2.35 s): a sinking, fading dirge, a ghostly drift, a hollow sink-in, the stat-down jingle. */
  memento: () => {
    const s = new MoveSfx(2.4, 0xde4d);
    s.wave(0.0, 0.6, { freq: (u) => 330 * Math.pow(0.5, u), gain: env.swell(0.25) });
    s.pulse(0.0, 0.6, { freq: (u) => 220 * Math.pow(0.5, u) * (1 + 0.02 * Math.sin(2 * Math.PI * 6 * u)), gain: env.swell(0.12), duty: 0.25 });
    s.wave(0.5, 0.5, { freq: (u) => 180 * (1 + 0.08 * Math.sin(2 * Math.PI * 5 * u)), gain: env.swell(0.16) });
    s.noise(0.5, 0.5, { clock: () => 1200, gain: env.swell(0.08) });
    s.thud(1.0, 0.4, 0.7);
    s.wave(1.0, 0.3, { freq: (u) => 120 * Math.pow(0.6, u), gain: env.decay(0.22, 1.5) });
    s.statDown(1.45);
    return s;
  },

  /** Custom (smoke puff 0-0.5 s, "?" clouds pop at 0.25 / 0.38 / 0.51 s, idea hand with shine at 1.15 s, orange sparkles 1.75-2.95 s): sly scheming notes, then a bright "aha" ping and a stat jingle. */
  nastyplot: () => {
    const s = new MoveSfx(3.05, 0x9a57);
    s.noise(0.0, 0.4, { clock: env.ramp(1500, 600), gain: env.swell(0.2) });
    for (const at of [0.25, 0.38, 0.51]) s.pulse(at, 0.07, { freq: env.ramp(400, 700), gain: env.decay(0.18, 1), duty: 0.5 });
    s.arpeggio(0.55, [57, 58, 57, 63, 62], 0.12, { gain: 0.2, duty: 0.25, hold: 0.11 });
    s.arpeggio(0.55, [69, 70, 69, 75, 74], 0.12, { gain: 0.07, voice: 'wave', hold: 0.11 });
    s.noise(1.15, 0.2, { clock: env.ramp(2000, 600), gain: env.decay(0.15, 1.5) });
    s.arpeggio(1.2, [84, 91], 0.07, { gain: 0.2, duty: 0.25, hold: 0.2 });
    s.sparkle(1.3, 0.3, 4, { lo: 4000, hi: 7000, gain: 0.1 });
    s.statUp(1.8);
    return s;
  },

  /** Custom (dark ripple rings 0-0.9 s, purple orbs pop round the target 0.2-0.8 s, hit 0.6 s, murky dusk to ~1.8 s): a humming dark ripple, popping orbs, a dull boom fading into gloom. */
  nightdaze: () => {
    const s = new MoveSfx(1.9, 0x7da2);
    s.pulse(0.0, 0.6, { freq: (u) => 70 + 50 * u, gain: env.ramp(0.08, 0.24), duty: 0.25 });
    s.noise(0.0, 0.6, { clock: env.ramp(400, 1300), gain: env.swell(0.16) });
    for (const at of [0.25, 0.38, 0.5]) s.pulse(at, 0.07, { freq: (u) => 500 - 250 * u, gain: env.decay(0.14, 1.5), duty: 0.5 });
    s.thud(0.6, 0.6, 0.8);
    s.noise(0.6, 0.3, { clock: env.ramp(2500, 500), gain: env.attackDecay(0.28, 0.05) });
    s.pulse(0.7, 0.9, { freq: (u) => 90 - 30 * u, gain: env.decay(0.12, 1.2), duty: 0.25 });
    return s;
  },

  /** Custom (dark speed lines 0-0.25 s, three red slashes 0.3 / 0.41 / 0.52 s, red orbs burst, purple swipe 0.65 s, clears to 1.3 s): a dark rush, three keen cuts and a closing swipe. */
  nightslash: () => {
    const s = new MoveSfx(1.4, 0x5a54);
    s.whoosh(0.0, 0.28, { from: 800, to: 4000, gain: 0.25 });
    for (const [at, g] of [[0.3, 0.55], [0.41, 0.45], [0.52, 0.45]]) s.slash(at, g);
    s.pulse(0.3, 0.4, { freq: env.ramp(130, 80), gain: env.decay(0.22, 1.2), duty: 0.125 });
    s.sparkle(0.35, 0.5, 5, { lo: 1800, hi: 3200, gain: 0.1 });
    s.whoosh(0.65, 0.3, { from: 5000, to: 1200, gain: 0.3 });
    s.pulse(0.7, 0.25, { freq: () => 3200, gain: env.decay(0.07, 2), duty: 0.125 });
    return s;
  },

  /**
   * Custom (2.1 s): darkness and bars swoop in (0-0.3 s), the user yells - a
   * rough, jeering shout blasts at the foe (0.3-0.9 s); the scene clears, then
   * the purple cloud rains stat-drop streaks onto the target (1.1-2.1 s).
   */
  partingshot: () => {
    const s = new MoveSfx(2.25, 0xda57);
    s.whoosh(0.0, 0.3, { from: 1500, to: 5000, gain: 0.18 });
    s.pulse(0.3, 0.55, { freq: (u) => (260 - 90 * u) * (1 + 0.06 * Math.sin(2 * Math.PI * 22 * u)), gain: env.attackDecay(0.28, 0.3), duty: 0.25 });
    s.noise(0.3, 0.55, { clock: (u) => 3500 - 1500 * u, gain: env.attackDecay(0.22, 0.3) });
    s.arpeggio(0.35, [67, 64, 67, 64], 0.12, { gain: 0.14, duty: 0.125, hold: 0.1 });
    s.thud(0.9, 0.25, 0.3);
    s.statDown(1.3, 0.24);
    return s;
  },

  /** Payback.play (magenta orbs swell on the caster 0-0.75 s, the energy lashes out 0.75-0.95 s, pink burst + star sparkles on the target 0.95-1.5 s): a dark rising hum, a lashing whoosh, a heavy smack with sparkles. */
  payback: () => {
    const s = new MoveSfx(1.6, 0xdabc);
    s.pulse(0.0, 0.75, { freq: (u) => 70 + 70 * u, gain: env.swell(0.28), duty: 0.25 });
    s.noise(0.0, 0.75, { clock: env.ramp(400, 1200), gain: env.ramp(0.06, 0.18) });
    s.whoosh(0.75, 0.2, { from: 900, to: 5200, gain: 0.3 });
    s.thud(0.95, 0.7, 0.65);
    s.noise(0.95, 0.08, { clock: () => 9000, gain: env.decay(0.4, 1) });
    s.sparkle(1.0, 0.45, 6, { lo: 2200, hi: 4200, gain: 0.14 });
    return s;
  },

  /** Punishment.play (pink crescent appears 0-0.25 s, swings down and hits 0.6 s, pink shards scatter 0.6-1.25 s): a hissing swing, a sharp slash and shattering shards. */
  punishment: () => {
    const s = new MoveSfx(1.35, 0xd9a1);
    s.whoosh(0.25, 0.35, { from: 3000, to: 700, gain: 0.25 });
    s.slash(0.6, 0.5);
    s.thud(0.6, 0.7, 0.55);
    s.noise(0.6, 0.06, { clock: () => 12000, gain: env.decay(0.35, 1) });
    s.sparkle(0.66, 0.5, 7, { lo: 1800, hi: 3600, gain: 0.13 });
    return s;
  },

  /** Pursuit.play (scene darkens 0-0.25 s, jagged ring closes in 0.2-0.6 s, snaps shut with a hit at 0.6 s): a sneaky tightening swish, then a sharp blow. */
  pursuit: () => {
    const s = new MoveSfx(1.15, 0x9055);
    s.pulse(0.2, 0.4, { freq: env.ramp(300, 900), gain: env.swell(0.12), duty: 0.125 });
    s.whoosh(0.3, 0.3, { from: 1500, to: 6000, gain: 0.22 });
    s.thud(0.6, 0.65, 0.6);
    s.noise(0.6, 0.08, { clock: () => 9000, gain: env.decay(0.3, 1.5) });
    s.sparkle(0.62, 0.3, 4, { lo: 3000, hi: 5000, gain: 0.1 });
    return s;
  },

  /** Quash.play (dark weight slams the target down at 0.55 s, held dark to 1.0 s, lifts off to 1.4 s): a heavy sinking slam, then a dark drone that drags down. */
  quash: () => {
    const s = new MoveSfx(1.4, 0xd9a5);
    s.whoosh(0.15, 0.4, { from: 2500, to: 800, gain: 0.25 });
    s.thud(0.55, 0.8, 0.9);
    s.noise(0.55, 0.1, { clock: () => 2500, gain: env.decay(0.25, 1) });
    s.pulse(0.55, 0.5, { freq: (u) => 140 * Math.pow(0.6, u), gain: env.swell(0.2), duty: 0.125 });
    s.wave(0.55, 0.5, { freq: (u) => 220 * Math.pow(0.7, u) * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * u)), gain: env.swell(0.25) });
    return s;
  },

  /** Snarl.play (anger marks 0-0.3 s, roar ring travels 0.3-0.7 s and hits at 0.7 s, closes in to 1.2 s, Sp. Atk drop fleck 1.2-2.1 s): a rough snarling growl that rings out, then the stat-down jingle. */
  snarl: () => {
    const s = new MoveSfx(2.1, 0x5aa1);
    s.pulse(0.0, 0.3, { freq: (u) => (130 + 30 * Math.sin(Math.PI * u)) * (1 + 0.12 * Math.sin(2 * Math.PI * 25 * u)), gain: env.swell(0.35), duty: 0.25 });
    s.noise(0.0, 0.3, { clock: () => 1400, gain: env.swell(0.2) });
    s.wave(0.3, 0.4, { freq: (u) => 500 + 300 * Math.sin(Math.PI * u), gain: env.swell(0.2) });
    s.pulse(0.7, 0.5, { freq: (u) => 400 * Math.pow(0.7, u), gain: env.decay(0.3, 1.5), duty: 0.25 });
    s.noise(0.7, 0.15, { clock: () => 6000, gain: env.decay(0.25, 1) });
    s.statDown(1.2, 0.24);
    return s;
  },

  /** Snatch.play (user slips away 0-0.3 s, lies in wait 0.3-0.6 s, darts back in 0.6-0.85 s, glint 0.85-1.15 s): a sly swish away, a creeping wait, a quick swish back and a bright glint. */
  snatch: () => {
    const s = new MoveSfx(1.3, 0x5a7c);
    s.whoosh(0.0, 0.3, { from: 6000, to: 1500, gain: 0.25 });
    s.arpeggio(0.3, [55, 54, 55], 0.1, { gain: 0.14, voice: 'wave', hold: 0.1 });
    s.whoosh(0.6, 0.25, { from: 2000, to: 9000, gain: 0.3 });
    s.pulse(0.85, 0.08, { freq: () => 1600, gain: env.decay(0.2, 1.5), duty: 0.25 });
    s.sparkle(0.87, 0.25, 3, { lo: 4000, hi: 6500, gain: 0.16 });
    return s;
  },

  /** Custom (priority; user darts 0-0.26 s, pink orb zips in 0.04-0.24 s, hit 0.24 s, specks to ~0.85 s): a sly whoosh, a sudden jab and a sparkly scatter. */
  suckerpunch: () => {
    const s = new MoveSfx(0.95, 0x5c4e);
    s.pulse(0.0, 0.24, { freq: env.ramp(110, 75), gain: env.swell(0.2), duty: 0.25 });
    s.whoosh(0.04, 0.2, { from: 2500, to: 7000, gain: 0.3 });
    s.thud(0.24, 0.75, 0.5);
    s.pulse(0.28, 0.25, { freq: (u) => 140 * Math.pow(0.6, u), gain: env.decay(0.2, 1.5), duty: 0.125 });
    s.sparkle(0.3, 0.45, 5, { lo: 2500, hi: 5000, gain: 0.1 });
    return s;
  },

  /** Custom (scene darkens 0-0.3 s, bags pop up 0.3 s, swap 0.45-1.05 s, land 1.05 s, fade 1.2-1.45 s, clear to 1.75 s): a sly pop, two items whisking past each other, a sneaky chime. */
  switcheroo: () => {
    const s = new MoveSfx(1.6, 0x5c7e);
    s.pulse(0.0, 0.3, { freq: env.ramp(180, 110), gain: env.swell(0.12), duty: 0.25 });
    s.arpeggio(0.3, [62, 69], 0.06, { gain: 0.22, duty: 0.25, hold: 0.08 });
    s.whoosh(0.45, 0.3, { from: 2000, to: 6000, gain: 0.25 });
    s.whoosh(0.75, 0.3, { from: 6000, to: 2000, gain: 0.25 });
    s.arpeggio(1.05, [69, 62], 0.1, { gain: 0.2, voice: 'wave', hold: 0.18 });
    return s;
  },

  /** KnockOff.play (a dark red hand swings down 0-0.3 s, swats the target at 0.3 s, silhouette flash to 0.55 s): a swooping swing and a hard slap. */
  knockoff: () => {
    const s = new MoveSfx(0.8, 0x40cf);
    s.whoosh(0.0, 0.3, { from: 800, to: 4000, gain: 0.3 });
    s.thud(0.3, 0.65, 0.5);
    s.noise(0.3, 0.08, { clock: (u) => 7000 - 3000 * u, gain: env.attackDecay(0.35, 0.05) });
    s.pulse(0.33, 0.3, { freq: (u) => 1400 - 900 * u, gain: env.decay(0.14, 1), duty: 0.125 });
    return s;
  },

  /**
   * DarkMoveAnimations.playTaunt: a smoke puff billows up (0 / 0.2 s), a glove
   * beckons out of it twice (curls at ~0.49 / 0.86 s) and fades (to 1.4 s);
   * an anger mark pops on the target at 1.4 s and again at 1.9 s.
   * A soft poof, two cocky "nyah" blips, two angry buzzes.
   */
  taunt: () => {
    const s = new MoveSfx(2.45, 0x7a07);
    s.noise(0.0, 0.45, { clock: () => 1600, gain: env.attackDecay(0.2, 0.05) });
    s.noise(0.2, 0.4, { clock: () => 1200, gain: env.attackDecay(0.12, 0.05) });
    for (const [at, f] of [[0.42, 660], [0.56, 523], [0.79, 660], [0.93, 494]]) {
      s.pulse(at, 0.14, { freq: (u) => f * (1 + 0.12 * Math.sin(Math.PI * u)), gain: env.attackDecay(0.2, 0.1), duty: 0.5 });
    }
    for (const at of [1.4, 1.9]) {
      s.pulse(at, 0.22, { freq: (u) => 140 + 40 * Math.sin(2 * Math.PI * 18 * u), gain: env.attackDecay(0.24, 0.08), duty: 0.25 });
      s.pulse(at + 0.02, 0.12, { freq: () => 880, gain: env.decay(0.1, 2), duty: 0.125 });
    }
    return s;
  },

  /**
   * Custom (2.1 s): a rising slide whistle as the target floats up under the
   * red grid (0.2-0.7 s), a falling one as everything flips and it drops onto
   * the blue grid (0.9-1.14 s) with a dull thump at 1.14 s, then it settles.
   */
  topsyturvy: () => {
    const s = new MoveSfx(2.1, 0x7095);
    s.wave(0.2, 0.5, { freq: env.ramp(300, 1200), gain: env.swell(0.2) });
    s.wave(0.9, 0.24, { freq: env.ramp(1200, 250), gain: env.swell(0.2) });
    s.thud(1.14, 0.35, 0.4);
    s.pulse(1.5, 0.3, { freq: env.ramp(250, 400), gain: env.swell(0.1), duty: 0.5 });
    return s;
  },

  /** Torment.play (five mocking thought clouds pop up round the user 0.1-0.66 s, drift and fade by ~1.0 s, anger mark throbs on the target 1.05-1.6 s): a dissonant minor-second drone, a needling blip for each cloud, then a harsh buzz as the target fumes. */
  torment: () => {
    const s = new MoveSfx(1.8, 0x7023);
    s.chord(0.05, 1.0, [58, 59], { rate: 0.04, gain: 0.16, voice: 'pulse' });
    s.wave(0.05, 1.0, { freq: (u) => 82 * (1 + 0.03 * Math.sin(2 * Math.PI * 7 * u)), gain: env.swell(0.18) });
    for (let i = 0; i < 5; i++) s.pulse(0.1 + i * 0.14, 0.06, { freq: env.ramp(1500, 1100), gain: env.decay(0.16, 1), duty: 0.125 });
    for (let i = 0; i < 2; i++) s.pulse(1.05 + i * 0.22, 0.18, { freq: (u) => 180 * (1 + 0.1 * Math.sin(2 * Math.PI * 20 * u)), gain: env.attackDecay(0.24, 0.1), duty: 0.5 });
    return s;
  },
};
