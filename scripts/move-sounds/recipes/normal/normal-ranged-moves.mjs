import { MoveSfx } from '../../move-sfx.mjs';
import { env } from '../../track.mjs';

/** Normal-type non-contact attacks (projectiles, beams, sound waves, explosions). */
export const NORMAL_RANGED = {
  /**
   * NormalRangedMoveAnimations.playBarrage: one orb arcs to the target
   * (0.62 s), bursts with a flash, the ground shakes (0.74 s), hold to ~1.2 s.
   */
  barrage: () => {
    const s = new MoveSfx(1.3, 0xba77);
    s.pulse(0.0, 0.62, { freq: (u) => 600 + 500 * Math.sin(Math.PI * Math.min(1, u * 1.2)), gain: env.ramp(0.1, 0.2), duty: 0.25 });
    s.thud(0.62, 0.6, 0.6);
    s.sparkle(0.62, 0.2, 5, { gain: 0.15 });
    s.rumble(0.74, 0.45, { from: 400, to: 150, gain: 0.3 });
    return s;
  },

  /**
   * NormalSoundMoveAnimations.playBoomburst (1.9 s): a rising roar with
   * crackles as the user rears up (0-0.65 s), then five booming shockwaves
   * 0.12 s apart from 0.6 s, hitting the target at 0.95 s, and a fading rumble.
   */
  boomburst: () => {
    const s = new MoveSfx(2.0, 0xb00b);
    s.noise(0.0, 0.6, { clock: env.ramp(3000, 8000), gain: env.swell(0.22) });
    for (let i = 0; i < 5; i++) s.noise(0.15 + i * 0.06, 0.03, { clock: () => 10000, gain: env.decay(0.18, 1), short: true });
    for (let i = 0; i < 5; i++) {
      const at = 0.6 + i * 0.12;
      s.pulse(at, 0.25, { freq: (u) => 180 * Math.pow(0.6, u), gain: env.decay(0.42, 1.5), duty: 0.5 });
      s.pulse(at, 0.2, { freq: () => 360 + i * 45, gain: env.decay(0.16, 1.5), duty: 0.25 });
    }
    s.thud(0.95, 0.8, 1);
    s.rumble(0.97, 0.9, { from: 500, to: 150, gain: 0.3 });
    return s;
  },

  /** EchoedVoice.play (white rings travel 0.15-0.7 s, hit at 0.7 s, orange rings close in to 1.15 s): a song that echoes back louder and louder. */
  echoedvoice: () => {
    const s = new MoveSfx(1.15, 0xec0e);
    [0.6, 0.75, 0.9, 1.0].forEach((g, i) => {
      s.pulse(0.15 + i * 0.13, 0.14, { freq: (u) => 880 * (1 + 0.03 * Math.sin(2 * Math.PI * 3 * u)), gain: env.decay(0.25 * g, 1.5), duty: 0.25 });
      s.wave(0.15 + i * 0.13, 0.18, { freq: () => 1320, gain: env.decay(0.15 * g, 2) });
    });
    s.pulse(0.7, 0.4, { freq: () => 880, gain: env.decay(0.3, 2), duty: 0.5 });
    s.wave(0.72, 0.4, { freq: () => 1320, gain: env.decay(0.18, 2) });
    return s;
  },

  /**
   * NormalRangedMoveAnimations.playEggBomb: an egg arcs high (0.7 s, spinning)
   * and explodes in a red fire cloud on the target (~0.9 s, field shakes).
   */
  eggbomb: () => {
    const s = new MoveSfx(1.75, 0xe9b0);
    s.pulse(0.0, 0.7, { freq: (u) => 700 + 600 * (1 - u), gain: (u) => 0.15 * (0.5 + 0.5 * Math.abs(Math.sin(2 * Math.PI * 4 * u))), duty: 0.25 });
    s.whoosh(0.0, 0.7, { from: 2000, to: 5000, gain: 0.15 });
    s.noise(0.7, 0.05, { clock: () => 12000, gain: env.decay(0.4, 1) });
    s.noise(0.7, 0.95, { clock: (u) => 3500 - 3000 * u, gain: env.attackDecay(0.75, 0.03) });
    s.thud(0.7, 0.6, 1);
    s.pulse(0.7, 0.5, { freq: env.ramp(90, 40), gain: env.decay(0.35, 1.5), duty: 0.5 });
    return s;
  },

  /**
   * NormalRangedMoveAnimations.playExplosion: sparks gather on the glowing
   * caster (0-0.9 s), then a huge blast with white flash and rays (0.9 s),
   * the target is hit (1.15 s), fireball and rays fade (~2.3 s).
   */
  explosion: () => {
    const s = new MoveSfx(2.5, 0xe8a1);
    s.pulse(0.0, 0.9, { freq: (u) => 200 * Math.pow(4, u), gain: env.ramp(0.03, 0.18), duty: 0.25 });
    s.noise(0.0, 0.9, { clock: env.ramp(1500, 8000), gain: env.ramp(0.03, 0.2) });
    s.noise(0.9, 1.5, { clock: (u) => 6000 * Math.pow(0.05, u) + 150, gain: env.attackDecay(0.8, 0.02) });
    s.pulse(0.9, 1.0, { freq: (u) => 120 * Math.pow(0.25, u), gain: env.decay(0.6, 1.5), duty: 0.5 });
    s.thud(1.15, 0.5, 1);
    s.rumble(1.2, 1.2, { from: 400, to: 120, gain: 0.3 });
    return s;
  },

  /** Feint.play (fist looms in and swings onto the target 0-0.55 s, hit at 0.55 s, pink sparkles to 1.0 s): a quick swoop, a smack, a twinkle. */
  feint: () => {
    const s = new MoveSfx(1.05, 0xfe17);
    s.whoosh(0.1, 0.45, { from: 1200, to: 4500, gain: 0.32 });
    s.thud(0.55, 0.55, 0.45);
    s.noise(0.55, 0.06, { clock: () => 10000, gain: env.decay(0.35, 1), short: true });
    s.sparkle(0.6, 0.35, 5, { lo: 3000, hi: 5200, gain: 0.12 });
    return s;
  },

  /** HiddenPower.play (orbs gather 0.15-0.75 s, user flares 0.75-0.9 s, green orbs fly 0.85 s on and land at 1.1 s): a rising shimmering chord, a flash, a burst and popping hits. */
  hiddenpower: () => {
    const s = new MoveSfx(1.6, 0x41dd);
    s.chord(0.15, 0.6, [67, 71, 74, 79], { rate: 0.06, gain: 0.18, voice: 'pulse' });
    s.wave(0.15, 0.6, { freq: env.ramp(300, 900), gain: env.swell(0.12) });
    s.pulse(0.75, 0.12, { freq: () => 2093, gain: env.decay(0.18, 1.5), duty: 0.5 });
    s.whoosh(0.85, 0.25, { from: 1500, to: 5000, gain: 0.2 });
    s.thud(1.1, 0.5, 0.4);
    s.sparkle(1.1, 0.35, 7, { gain: 0.15 });
    return s;
  },

  /**
   * NormalRangedMoveAnimations.playHyperBeam: dim + green backdrop (0-0.85 s), the beam grows
   * (0.85-1.07 s), pummels the target with 5 gold flashes (1.07-1.91 s), fades (~2.35 s),
   * final sparkle burst and the backdrop fades (~2.7 s). A charging hum into a roaring blast.
   */
  hyperbeam: () => {
    const s = new MoveSfx(2.85, 0x4b3a);
    s.pulse(0.05, 0.8, { freq: (u) => 110 + 330 * u * u, gain: env.ramp(0.05, 0.22), duty: 0.5 });
    s.noise(0.3, 0.55, { clock: env.ramp(1000, 6000), gain: env.ramp(0.0, 0.2) });
    s.noise(0.85, 1.5, { clock: (u) => 3500 + 800 * Math.sin(2 * Math.PI * 9 * u), gain: (u) => 0.32 * Math.min(1, u * 8) * (u > 0.85 ? (1 - u) / 0.15 : 1) });
    s.pulse(0.85, 1.5, { freq: (u) => 220 * (1 + 0.04 * Math.sin(2 * Math.PI * 40 * u)), gain: (u) => 0.2 * Math.min(1, u * 8) * (u > 0.85 ? (1 - u) / 0.15 : 1), duty: 0.25 });
    for (let i = 0; i < 5; i++) s.thud(1.07 + i * 0.21, 0.4, 0.6);
    s.sparkle(2.33, 0.3, 8, { lo: 2500, hi: 5000, gain: 0.18 });
    s.noise(2.35, 0.45, { clock: env.ramp(3000, 600), gain: env.decay(0.18, 2) });
    return s;
  },

  /**
   * NormalRangedMoveAnimations.playHyperVoice: three sound rings fly out
   * (0 / 0.16 / 0.32 s) and hit the target (0.5 / 0.66 / 0.82 s).
   */
  hypervoice: () => {
    const s = new MoveSfx(1.3, 0x4f0c);
    for (let i = 0; i < 3; i++) {
      const at = i * 0.16;
      s.pulse(at, 0.45, { freq: (u) => 740 - 160 * u, gain: env.attackDecay(0.22, 0.1), duty: 0.5 });
      s.pulse(at, 0.45, { freq: (u) => 1110 - 240 * u, gain: env.attackDecay(0.1, 0.1), duty: 0.25 });
      s.noise(at + 0.5, 0.18, { clock: env.ramp(8000, 3000), gain: env.attackDecay(0.26, 0.05) });
      s.pulse(at + 0.5, 0.2, { freq: () => 620, gain: env.decay(0.18, 1.5), duty: 0.5 });
    }
    return s;
  },

  /** NaturalGift.play (green sparkles rise + light orb swells on the user 0-0.65 s, green rings spread over the field 0.65-1.3 s, target hit at 1.05 s): a leafy twinkle, a rising swell, throbbing pulses and a hit. */
  naturalgift: () => {
    const s = new MoveSfx(1.45, 0x3a7f);
    s.sparkle(0.0, 0.6, 7, { lo: 2500, hi: 4500, gain: 0.14 });
    s.wave(0.1, 0.55, { freq: env.ramp(400, 900), gain: env.ramp(0.04, 0.2) });
    for (let i = 0; i < 4; i++) s.wave(0.65 + i * 0.11, 0.25, { freq: (u) => 600 * (1 - 0.3 * u), gain: env.decay(0.16, 1.5) });
    s.thud(1.05, 0.45, 0.4);
    return s;
  },

  /** PayDay.play (coin arcs over 0-0.43 s, strikes at 0.43 s, coin shower lands 1.0-1.25 s): a coin flicked at the foe, a bright clink, then coins jingling down to the ground. */
  payday: () => {
    const s = new MoveSfx(1.45, 0x9ad4);
    s.pulse(0.02, 0.05, { freq: () => 2600, gain: env.decay(0.25, 1), duty: 0.125 });
    s.pulse(0.03, 0.38, { freq: (u) => 3200 + 400 * Math.sin(2 * Math.PI * 12 * u), gain: (u) => 0.06 * (1 - 0.5 * u), duty: 0.125 });
    s.thud(0.43, 0.35, 0.2);
    s.pulse(0.43, 0.15, { freq: () => 4700, gain: env.decay(0.22, 1.5), duty: 0.125 });
    for (const [at, f] of [[0.5, 3950], [0.6, 4400], [1.0, 3500], [1.06, 4200], [1.12, 3700], [1.18, 4400], [1.24, 3950]]) {
      s.pulse(at, 0.12, { freq: () => f, gain: env.decay(0.2, 1.5), duty: 0.125 });
      s.pulse(at + 0.01, 0.1, { freq: () => f * 1.5, gain: env.decay(0.09, 1.5), duty: 0.25 });
    }
    return s;
  },

  /** Present.play (gift tossed 0-0.6 s, bounces 0.6-0.75 s, bursts at 0.75 s, pink stars to ~1.4 s): a cheerful toss, a bounce, a pop and a festive twinkle. */
  present: () => {
    const s = new MoveSfx(1.5, 0x9e5e);
    s.whoosh(0.0, 0.3, { from: 1500, to: 4000, gain: 0.18 });
    s.arpeggio(0.05, [72, 76, 79], 0.1, { gain: 0.14, voice: 'pulse', duty: 0.25 });
    s.thud(0.6, 0.3, 0.3);
    s.thud(0.75, 0.6, 0.5);
    s.noise(0.75, 0.15, { clock: () => 5000, gain: env.decay(0.3, 1.5) });
    s.sparkle(0.8, 0.55, 8, { lo: 3000, hi: 6000, gain: 0.14 });
    return s;
  },

  /**
   * Two-turn move, plays on both turns with custom animations:
   * turn 1 NormalRangedMoveAnimations.playRazorWhirlwind (rings spin up for
   * ~1.4-1.76 s), turn 2 playRazorBlades (five blades 0.12 s apart from 0,
   * hits at +0.08 s, done ~0.8 s). Swirling wind cut by quick blade swishes,
   * the wind tailing off for the longer whirlwind.
   */
  razorwind: () => {
    const s = new MoveSfx(1.6, 0x7a2d);
    s.noise(0.0, 1.5, { clock: (u) => 3000 + 2000 * Math.sin(2 * Math.PI * 4 * u), gain: (u) => 0.2 * Math.min(1, u * 8) * Math.pow(1 - u, 1.3) });
    for (let i = 0; i < 5; i++) {
      const at = i * 0.12;
      s.noise(at, 0.09, { clock: (u) => 16000 - 8000 * u, gain: env.attackDecay(0.35, 0.2) });
      s.pulse(at + 0.06, 0.07, { freq: (u) => (2400 - 200 * i) * (1 - 0.4 * u), gain: env.decay(0.16, 1.5), duty: 0.125 });
    }
    return s;
  },

  /** Custom (pale rings pulse round the user 0-0.6 s, music notes float to the target 0.5-1.2 s, hit 1.1 s, yellow rings and notes twinkle to ~1.7 s): a shimmering hum, an ancient, haunting melody drifting over, a soft chime on arrival. */
  relicsong: () => {
    const s = new MoveSfx(1.85, 0x7e15);
    s.wave(0.0, 0.6, { freq: (u) => 660 * (1 + 0.02 * Math.sin(2 * Math.PI * 6 * u)), gain: env.swell(0.12) });
    [76, 79, 83, 81, 76, 79].forEach((n, i) => {
      const f = 440 * Math.pow(2, (n - 69) / 12);
      s.wave(0.5 + i * 0.11, 0.18, { freq: (u) => f * (1 + 0.015 * Math.sin(2 * Math.PI * 4 * u)), gain: env.swell(0.28) });
      s.pulse(0.5 + i * 0.11, 0.12, { freq: () => f * 2, gain: env.decay(0.05, 1.5), duty: 0.25 });
    });
    s.noise(1.1, 0.06, { clock: () => 5000, gain: env.decay(0.15, 1) });
    s.sparkle(1.12, 0.5, 6, { lo: 2600, hi: 4800, gain: 0.1 });
    return s;
  },

  /** Round.play (song rings pulse out 0.15-0.7 s, notes fly along, hit at 0.7 s, colored rings wrap the target to 1.2 s): a little melody that rings out at the target. */
  round: () => {
    const s = new MoveSfx(1.2, 0x50d0);
    [72, 76, 79, 84].forEach((n, i) => {
      const f = 440 * Math.pow(2, (n - 69) / 12);
      s.pulse(0.15 + i * 0.11, 0.14, { freq: (u) => f * (1 + 0.015 * Math.sin(2 * Math.PI * 5 * u)), gain: env.decay(0.25, 1), duty: 0.5 });
      s.wave(0.17 + i * 0.11, 0.16, { freq: () => f / 2, gain: env.decay(0.15, 1) });
    });
    s.chord(0.7, 0.45, [72, 76, 79], { rate: 0.035, gain: 0.2, vibrato: 0.01 });
    s.thud(0.7, 0.25, 0.2);
    return s;
  },

  /**
   * NormalRangedMoveAnimations.playSecretPower: the user hops (0-0.35 s), a
   * star flashes low on the target and orbs burst out (0.45 s), the orbs
   * drop to the ground (to ~1.1 s) while dust puffs spread (0.55-1.4 s).
   */
  secretpower: () => {
    const s = new MoveSfx(1.45, 0x5ec9);
    s.pulse(0.0, 0.3, { freq: (u) => 300 + 500 * Math.sin(Math.PI * u), gain: env.swell(0.14), duty: 0.25 });
    s.thud(0.33, 0.25, 0.3);
    s.thud(0.45, 0.55, 0.5);
    s.noise(0.45, 0.15, { clock: (u) => 9000 - 5000 * u, gain: env.attackDecay(0.25, 0.01) });
    s.arpeggio(0.47, [84, 88, 91], 0.04, { gain: 0.12, duty: 0.25, hold: 0.06 });
    s.sparkle(0.5, 0.6, 8, { lo: 3500, hi: 6500, gain: 0.12 });
    s.noise(0.55, 0.85, { clock: () => 700, gain: env.swell(0.14) });
    return s;
  },

  /** NormalRangedMoveAnimations.playSelfDestruct: dark 0.3 s, eight booms 0.4-1.17 s, target hit 1.0 s, glare fades to 1.8 s. */
  selfdestruct: () => {
    const s = new MoveSfx(2.0, 0x5e1f);
    s.noise(0.0, 0.35, { clock: env.ramp(200, 900), gain: env.ramp(0.0, 0.25) });
    for (let i = 0; i < 8; i++) {
      const at = 0.4 + i * 0.11;
      s.noise(at, 0.2, { clock: (u) => 2500 - 2000 * u, gain: env.attackDecay(0.3 + 0.02 * i, 0.04) });
      s.pulse(at, 0.12, { freq: (u) => 140 * Math.pow(0.4, u), gain: env.decay(0.25, 2), duty: 0.5 });
    }
    s.thud(1.0, 0.6, 1);
    s.rumble(1.0, 0.8, { from: 700, to: 150, gain: 0.4 });
    return s;
  },

  /** Snore.play (Zs float up 0-0.6 s, three sound rings burst out at 0.65 / 0.8 / 0.95 s, landing 0.26 s later): a slow sleepy breath, then three loud, buzzy snorts. */
  snore: () => {
    const s = new MoveSfx(1.4, 0x5a0e);
    s.noise(0.0, 0.55, { clock: env.ramp(400, 900), gain: env.swell(0.12) });
    for (const at of [0.65, 0.8, 0.95]) {
      s.pulse(at, 0.15, { freq: (u) => 90 + 40 * Math.sin(2 * Math.PI * 30 * u), gain: env.attackDecay(0.3, 0.02), duty: 0.25 });
      s.noise(at, 0.15, { clock: () => 500, gain: env.decay(0.2, 1) });
      s.thud(at + 0.26, 0.3, 0.3);
    }
    return s;
  },

  /** Custom (six crescent waves fly 0-0.73 s, 0.08 s apart; bursts on the target from the hit at 0.33 s to ~0.9 s): a rising whistle and a run of sharp cracks. */
  sonicboom: () => {
    const s = new MoveSfx(1.1, 0x50b0);
    s.whoosh(0.0, 0.75, { from: 2000, to: 8000, gain: 0.2 });
    for (let i = 0; i < 6; i++) {
      s.pulse(i * 0.08, 0.3, { freq: (u) => 800 + 2000 * u, gain: env.ramp(0.05, 0.12), duty: 0.125 });
      s.noise(0.33 + i * 0.08, 0.12, { clock: env.ramp(8000, 1500), gain: env.attackDecay(0.3, 0.05) });
    }
    s.thud(0.33, 0.45, 0.6);
    return s;
  },

  /**
   * SpikeCannon (custom), 3 hits: a spike is fired every 0.4 s and lands 0.24 s later
   * (0.24 / 0.64 / 1.04 s), the target blacks out and shards scatter. A pop, a whizz, a clank.
   */
  spikecannon: () => {
    const s = new MoveSfx(1.45, 0x5c4a);
    for (let hit = 0; hit < 3; hit++) {
      const at = hit * 0.4;
      s.pulse(at, 0.04, { freq: (u) => 900 + 900 * u, gain: env.decay(0.2, 1), duty: 0.25 });
      s.whoosh(at, 0.24, { from: 2500, to: 7000, gain: 0.15 });
      s.noise(at + 0.24, 0.05, { clock: () => 14000, gain: env.decay(0.3, 1) });
      s.thud(at + 0.24, 0.45, 0.35);
    }
    return s;
  },

  /** SpitUp.play (user swells 0-0.35 s, six orbs spat 0.06 s apart from 0.35 s, popping on the target 0.65-0.95 s, stars to 1.25 s): a heaving gurgle, a gush, then a quick run of pops. */
  spitup: () => {
    const s = new MoveSfx(1.4, 0x5917);
    s.pulse(0.0, 0.35, { freq: (u) => (110 + 60 * u) * (1 + 0.08 * Math.sin(2 * Math.PI * 14 * u)), gain: env.swell(0.3), duty: 0.25 });
    s.noise(0.32, 0.4, { clock: env.ramp(1500, 4500), gain: env.swell(0.25) });
    for (let i = 0; i < 6; i++) {
      s.thud(0.65 + i * 0.06, 0.3, 0.3);
      s.pulse(0.65 + i * 0.06, 0.05, { freq: env.ramp(900 + i * 60, 500), gain: env.decay(0.2, 1), duty: 0.5 });
    }
    s.sparkle(0.95, 0.3, 4, { gain: 0.12 });
    return s;
  },

  /** Custom (dark 0-0.2 s, eight stars stream over 0.2-1.02 s, bursting on the target from 0.6 s, ring sparkles to ~1.3 s, dark lifts 1.3-1.5 s): a twinkling whoosh, a run of star pops. */
  swift: () => {
    const s = new MoveSfx(1.55, 0x5f17);
    s.whoosh(0.2, 0.8, { from: 3000, to: 8000, gain: 0.16 });
    s.arpeggio(0.2, [84, 88, 91, 96, 91, 88, 91, 96], 0.06, { gain: 0.16, duty: 0.25, hold: 0.08 });
    s.sparkle(0.25, 1.0, 12, { lo: 3000, hi: 6000, gain: 0.14 });
    for (let i = 0; i < 8; i++) s.noise(0.6 + i * 0.06, 0.05, { clock: () => 8000, gain: env.decay(0.2, 1) });
    return s;
  },

  /** Custom (pale 0-0.3 s, dark orbs gather 0.3-0.8 s, streaks flash 0.8-1.25 s, black burst 1.25 s to ~1.65 s): a solemn gathering chord, a rising charge, a divine blast. */
  judgment: () => {
    const s = new MoveSfx(2.1, 0x10d6);
    s.chord(0.0, 0.8, [60, 67, 72, 76], { rate: 0.04, gain: 0.26 });
    s.sparkle(0.3, 0.5, 6, { lo: 2500, hi: 4500, gain: 0.08 });
    s.wave(0.8, 0.45, { freq: (u) => 523 * Math.pow(2, u), gain: env.ramp(0.08, 0.22) });
    s.noise(0.8, 0.45, { clock: env.ramp(3000, 12000), gain: env.ramp(0.04, 0.16), short: true });
    s.thud(1.25, 0.65, 0.8);
    s.noise(1.25, 0.35, { clock: (u) => 14000 - 9000 * u, gain: env.attackDecay(0.4, 0.03) });
    s.rumble(1.27, 0.6, { from: 400, to: 150, gain: 0.22 });
    return s;
  },

  /**
   * TechnoBlast: the user glows cyan while a white orb swells (0-0.7 s), the orb
   * shoots over (0.7-0.95 s), hits (0.95 s) and bursts into twinkling sparkles
   * (to ~1.6 s). A rising synth whine, a zip, a hard energy burst with a falling
   * laser tone, then a glittery tail.
   */
  technoblast: () => {
    const s = new MoveSfx(1.8, 0x7ecb);
    s.pulse(0.0, 0.7, { freq: (u) => 300 * Math.pow(5, u), gain: env.ramp(0.05, 0.18), duty: 0.125 });
    s.pulse(0.0, 0.7, { freq: (u) => 302 * Math.pow(5, u), gain: env.ramp(0.03, 0.1), duty: 0.5 });
    s.noise(0.3, 0.4, { clock: env.ramp(2000, 8000), gain: env.ramp(0.04, 0.16), short: true });
    s.whoosh(0.7, 0.25, { from: 3000, to: 9000, gain: 0.2 });
    s.thud(0.95, 0.8, 0.8);
    s.noise(0.95, 0.35, { clock: (u) => 18000 - 12000 * u, gain: env.attackDecay(0.4, 0.03) });
    s.pulse(0.95, 0.45, { freq: (u) => 1600 * Math.pow(0.2, u), gain: env.decay(0.25, 1.5), duty: 0.25 });
    s.sparkle(1.05, 0.55, 7, { lo: 4000, hi: 8000, gain: 0.14 });
    return s;
  },

  /**
   * NormalRangedMoveAnimations.playTriAttack: field goes black (0-0.3 s), three orbs circle
   * the caster twice (0.3-1.3 s), then fly at the target (impacts 1.6 / 1.77 / 1.94 s) and burst
   * into sparks, ice and fire (to ~2.75 s); the dark fades by ~3.05 s. Hum, swirl, then zap/clink/roar.
   */
  triattack: () => {
    const s = new MoveSfx(3.15, 0x7a1a);
    s.pulse(0.02, 0.3, { freq: env.ramp(80, 120), gain: env.ramp(0.02, 0.15), duty: 0.5 });
    // The orbit: a three-note GB shimmer that whirls round twice.
    s.chord(0.3, 1.0, [76, 80, 83], { rate: 0.042, gain: 0.2, voice: 'pulse' });
    s.wave(0.3, 1.0, { freq: (u) => 300 * (1 + 0.15 * Math.sin(2 * Math.PI * 2 * u)), gain: env.swell(0.15) });
    s.whoosh(1.3, 0.3, { from: 2000, to: 8000, gain: 0.2 });
    // Electric burst.
    s.thud(1.6, 0.45, 0.3);
    s.noise(1.6, 0.3, { clock: () => 7000, gain: env.decay(0.3, 1.5), short: true });
    s.pulse(1.6, 0.2, { freq: (u) => 1800 - 1200 * u, gain: env.decay(0.25, 2), duty: 0.25 });
    // Ice burst.
    s.thud(1.77, 0.4, 0.3);
    s.sparkle(1.77, 0.3, 6, { lo: 3500, hi: 6000, gain: 0.2 });
    s.wave(1.77, 0.35, { freq: (u) => 1760 * Math.pow(0.6, u), gain: env.decay(0.2, 1.5) });
    // Fire burst: warm roar while the puffs flare.
    s.thud(1.94, 0.5, 0.5);
    s.noise(1.94, 0.8, { clock: (u) => 1600 - 900 * u, gain: env.attackDecay(0.4, 0.1) });
    s.pulse(1.94, 0.5, { freq: (u) => 120 * Math.pow(0.5, u), gain: env.decay(0.25, 1.5), duty: 0.5 });
    return s;
  },

  /** TrumpCard.play (six pastel cards pop and spin round the caster 0-0.7 s, fling at the target 0.7-0.95 s, star flash + confetti 0.95-1.55 s): card flicks, a whooshing fan and a bright slap with scattering confetti. */
  trumpcard: () => {
    const s = new MoveSfx(1.7, 0x7c4d);
    s.arpeggio(0.02, [76, 79, 83], 0.06, { gain: 0.16, duty: 0.25, hold: 0.08 });
    s.noise(0.3, 0.4, { clock: env.ramp(4000, 9000), gain: env.swell(0.12), short: true });
    s.whoosh(0.7, 0.25, { from: 2200, to: 9000, gain: 0.24 });
    s.thud(0.95, 0.6, 0.45);
    s.pulse(0.95, 0.2, { freq: () => 1318, gain: env.decay(0.16, 1.5), duty: 0.25 });
    s.sparkle(1.0, 0.45, 6, { gain: 0.13 });
    return s;
  },

  /**
   * NormalRangedMoveAnimations.playUproar: three noisy rounds at 0 / 0.85 /
   * 1.7 s - rings swell and noise symbols scatter (~0.85 s each), the target
   * winces 0.3 s into each; ends at ~2.6 s. Three raucous, rattling blares.
   */
  uproar: () => {
    const s = new MoveSfx(2.7, 0x0b2a);
    for (let r = 0; r < 3; r++) {
      const at = r * 0.85;
      const lift = 1 + r * 0.06;
      s.pulse(at, 0.75, { freq: (u) => (330 + 60 * Math.sin(2 * Math.PI * 9 * u)) * lift, gain: (u) => 0.22 * Math.min(1, u * 10) * Math.pow(1 - u, 0.8), duty: 0.25 });
      s.pulse(at, 0.75, { freq: (u) => (495 + 80 * Math.sin(2 * Math.PI * 9 * u + 1)) * lift, gain: (u) => 0.12 * Math.min(1, u * 10) * Math.pow(1 - u, 0.8), duty: 0.5 });
      for (let i = 0; i < 3; i++) s.noise(at + i * 0.11, 0.08, { clock: () => 6000, gain: env.decay(0.2, 1.5) });
      s.thud(at + 0.3, 0.35, 0.4);
    }
    return s;
  },

  /** WeatherBall.play (orbs gather round the user 0-0.5 s, ball shoots up 0.5-0.8 s, drops onto the target 0.95-1.2 s, bursts into orbs 1.2-1.6 s): a gathering shimmer, a rising zip, a falling whistle and a bright pop. */
  weatherball: () => {
    const s = new MoveSfx(1.8, 0x3eba);
    s.sparkle(0.0, 0.45, 6, { gain: 0.12 });
    s.wave(0.0, 0.5, { freq: (u) => 400 + 200 * u, gain: env.swell(0.14) });
    s.wave(0.45, 0.35, { freq: (u) => 500 + 1100 * u, gain: env.ramp(0.18, 0.05) });
    s.wave(0.95, 0.25, { freq: (u) => 1400 - 800 * u, gain: env.ramp(0.05, 0.2) });
    s.thud(1.2, 0.55, 0.5);
    s.noise(1.2, 0.18, { clock: (u) => 14000 - 8000 * u, gain: env.attackDecay(0.35, 0.03) });
    s.sparkle(1.24, 0.35, 6, { gain: 0.14 });
    return s;
  },
};
