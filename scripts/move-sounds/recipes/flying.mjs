import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/**
 * Flying-type move sounds: wind and blades. Generic melee: lunge 0-0.17 s,
 * impact at 0.17 s. Generic projectile: travels 0.43 s to the target.
 */
export const FLYING = {
  /** Acrobatics.play (user leaps in a high arc 0-0.5 s, green ring + burst lands 0.5-0.9 s, hops home to 0.95 s): a flipping whoosh, a bright landing smack and sparkles. */
  acrobatics: () => {
    const s = new MoveSfx(1.1, 0xac70);
    s.whoosh(0.0, 0.45, { from: 1800, to: 8200, gain: 0.3 });
    s.thud(0.5, 0.65, 0.45);
    s.noise(0.5, 0.08, { clock: () => 12000, gain: env.decay(0.28, 1) });
    s.sparkle(0.55, 0.4, 6, { lo: 2400, hi: 4600, gain: 0.12 });
    s.whoosh(0.6, 0.3, { from: 7000, to: 1600, gain: 0.16 });
    return s;
  },

  /** AerialAce.play (dark scene, user darts as an afterimage 0-0.3 s, streak slashes the target at 0.25 s, orbs scatter to 0.65 s): a quick dash whoosh, then a sharp slash with a ringing glint. */
  aerialace: () => {
    const s = new MoveSfx(0.8, 0xae1a);
    s.whoosh(0.0, 0.25, { from: 2000, to: 12000, gain: 0.45 });
    s.slash(0.25, 0.6);
    s.pulse(0.27, 0.25, { freq: () => 3100, gain: env.decay(0.12, 2), duty: 0.5 });
    s.sparkle(0.3, 0.3, 4, { lo: 3000, hi: 5000, gain: 0.08 });
    return s;
  },

  /**
   * FlyingMoveAnimations.playAeroblast: cyan vortex fades in (0-0.3 s), air gathers into
   * the orb (0.3-1.2 s), the ring beam fires (1.2-~2.07 s, first ring hits ~1.5 s), flash
   * at ~2.07 s, vortex fades by ~2.6 s. A swirling intake, then a roaring blast of air.
   */
  aeroblast: () => {
    const s = new MoveSfx(2.6, 0xae2b);
    s.noise(0.0, 1.2, { clock: (u) => 1500 + 3500 * u + 800 * Math.sin(2 * Math.PI * 5 * u), gain: (u) => 0.28 * Math.min(1, u * 2) });
    s.wave(0.3, 0.9, { freq: env.ramp(300, 900), gain: env.swell(0.12) });
    s.whoosh(1.2, 0.4, { from: 1500, to: 11000, gain: 0.5 });
    s.noise(1.2, 0.9, { clock: (u) => 9000 + 2000 * Math.sin(2 * Math.PI * 8 * u), gain: (u) => 0.3 * Math.min(1, u * 6) * Math.pow(1 - u, 0.4) });
    s.thud(1.5, 0.6, 0.7);
    s.noise(2.07, 0.4, { clock: env.ramp(9000, 1500), gain: env.attackDecay(0.4, 0.03) });
    s.thud(2.07, 0.5, 0.6);
    return s;
  },


  /** AirCutter.play (wind lines rush 0-1.0 s, two blades cut the target at 0.3 / 0.55 s): a rushing wind with two whirling slashes. */
  aircutter: () => {
    const s = new MoveSfx(1.05, 0xa1c7);
    s.noise(0.0, 1.0, { clock: () => 5000, gain: env.swell(0.1) });
    s.whoosh(0.15, 0.2, { from: 2000, to: 9000, gain: 0.3 });
    s.slash(0.3, 0.5);
    s.whoosh(0.4, 0.2, { from: 2000, to: 9000, gain: 0.28 });
    s.slash(0.55, 0.45);
    s.whoosh(0.6, 0.4, { from: 6000, to: 1500, gain: 0.18 });
    return s;
  },

  /** Custom (1.0 s): the blade whistles to the target (0-0.3 s), then a flurry of cuts flickers over it (hit flashes at 0.3 / 0.48 / 0.66 s). */
  airslash: () => {
    const s = new MoveSfx(1.15, 0xa15a);
    s.whoosh(0.0, 0.3, { from: 3000, to: 10000, gain: 0.35 });
    s.pulse(0.0, 0.3, { freq: env.ramp(1800, 3200), gain: env.ramp(0.06, 0.14), duty: 0.125 });
    for (const at of [0.3, 0.48, 0.66]) s.slash(at, 0.45);
    for (let i = 0; i < 8; i++) {
      s.noise(0.32 + i * 0.07 + s.random() * 0.03, 0.04, { clock: () => 9000, gain: env.decay(0.12, 1), short: true });
    }
    return s;
  },

  /**
   * Two-turn move (plays on both turns): springs high up, drops back down
   * and lands on the target, then a paralysis fleck.
   */
  bounce: () => {
    const s = new MoveSfx(1.15, 0xb0c3);
    s.pulse(0.02, 0.3, { freq: (u) => (200 + 700 * u) * (1 + 0.08 * Math.sin(2 * Math.PI * 9 * u)), gain: env.decay(0.3, 0.8), duty: 0.5 });
    s.whoosh(0.05, 0.3, { from: 1500, to: 6000, gain: 0.2 });
    s.pulse(0.38, 0.28, { freq: (u) => 1400 - 900 * u, gain: env.ramp(0.05, 0.15), duty: 0.125 });
    s.thud(0.65, 0.65, 0.7);
    s.paralyze(0.85, 0.15);
    return s;
  },

  /**
   * Custom (1.65 s): the user winds up (0-0.25 s), dives with a shriek
   * (0.35-0.6 s), hits at 0.6 s with a sparkle burst, then takes recoil at 1.4 s.
   */
  bravebird: () => {
    const s = new MoveSfx(1.7, 0xb2b1);
    s.whoosh(0.0, 0.25, { from: 800, to: 2000, gain: 0.15 });
    s.pulse(0.3, 0.3, { freq: env.ramp(1200, 2600), gain: env.ramp(0.08, 0.22), duty: 0.125 });
    s.whoosh(0.3, 0.3, { from: 2000, to: 10000, gain: 0.4 });
    s.thud(0.6, 0.85, 1);
    s.noise(0.6, 0.2, { clock: (u) => 12000 - 8000 * u, gain: env.attackDecay(0.5, 0.03) });
    s.sparkle(0.62, 0.4, 6, { gain: 0.15 });
    s.thud(1.4, 0.3, 0.4);
    return s;
  },

  /** Chatter.play (six coloured rings pulse out of the user every 0.16 s while it bobs, note bubble 0.3-1.3 s, target shakes at 1.0 s): rapid chirpy squawks, a little melody, a hit. */
  chatter: () => {
    const s = new MoveSfx(1.45, 0xc4a7);
    for (let i = 0; i < 6; i++) s.pulse(i * 0.16, 0.09, { freq: (u) => (1400 + (i % 3) * 300) * (1 + 0.4 * Math.sin(Math.PI * u)), gain: env.decay(0.22, 1.2), duty: 0.25 });
    s.arpeggio(0.55, [79, 83, 86, 83], 0.12, { gain: 0.16, voice: 'wave', hold: 0.1 });
    s.thud(1.0, 0.35, 0.3);
    return s;
  },

  /** Custom (2.45 s): fog rolls in and a long gust blows through it (0-1.55 s), then the target's evasion drops (1.55 s). */
  defog: () => {
    const s = new MoveSfx(2.5, 0xdef9);
    s.noise(0.02, 1.5, { clock: (u) => 1800 + 4500 * Math.sin(Math.PI * u), gain: env.swell(0.45) });
    s.wave(0.2, 1.1, { freq: (u) => 500 + 250 * Math.sin(Math.PI * u), gain: env.swell(0.08) });
    s.statDown(1.55);
    return s;
  },

  /**
   * Custom (3.8 s): a rising roar as the user glows (0.25-0.6 s) and blasts
   * off (0.6-0.9 s), a distant whistle across the nebula (1.05-1.45 s), a star
   * flash ping (1.45 s), the comet's dive (1.87 s) and the crushing blast at
   * 2.12 s, then the Defense / Sp. Def drop (2.97 s).
   */
  dragonascent: () => {
    const s = new MoveSfx(3.9, 0xd2a5);
    s.pulse(0.25, 0.35, { freq: env.ramp(120, 260), gain: env.swell(0.2), duty: 0.25 });
    s.whoosh(0.6, 0.3, { from: 1500, to: 11000, gain: 0.4 });
    s.wave(1.05, 0.4, { freq: env.ramp(1800, 2600), gain: env.swell(0.08) });
    s.sparkle(1.45, 0.3, 4, { lo: 4000, hi: 7000, gain: 0.16 });
    s.whoosh(1.87, 0.25, { from: 2000, to: 10000, gain: 0.4 });
    s.thud(2.12, 0.9, 1);
    s.noise(2.12, 0.6, { clock: env.ramp(6000, 1200), gain: env.decay(0.32, 1.5) });
    s.statDown(2.97, 0.24);
    return s;
  },

  /** FlyingMoveAnimations.playDrillPeck: steps in (0.2 s), nine pecks every 75 ms, steps back (~1.25 s). */
  drillpeck: () => {
    const s = new MoveSfx(1.3, 0xd21b);
    s.pulse(0.2, 0.7, { freq: (u) => 900 * (1 + 0.05 * Math.sin(2 * Math.PI * 30 * u)), gain: env.swell(0.1), duty: 0.125 });
    for (let i = 0; i < 9; i++) {
      const at = 0.2 + i * 0.075;
      s.noise(at, 0.03, { clock: () => 12000, gain: env.decay(0.35, 1) });
      s.thud(at, 0.25, 0.1);
    }
    s.whoosh(1.0, 0.25, { from: 4000, to: 1500, gain: 0.15 });
    return s;
  },

  /** FeatherDance.play (feathers swirl down round the target 0-1.0 s, Attack drop from 1.0 s): soft feathery rustles drifting down, then the stat-down. */
  featherdance: () => {
    const s = new MoveSfx(1.95, 0xfeda);
    for (let i = 0; i < 7; i++) {
      const at = 0.02 + i * 0.13;
      s.noise(at, 0.14, { clock: () => 3000 + s.random() * 2000, gain: env.swell(0.2) });
      s.wave(at, 0.12, { freq: env.ramp(1200 - i * 60, 900 - i * 60), gain: env.swell(0.12) });
    }
    s.whoosh(0.0, 1.0, { from: 4000, to: 1500, gain: 0.12 });
    s.statDown(1.0);
    return s;
  },

  /**
   * Two-turn move, plays on both turns. FlyingMoveAnimations.playFlyUp (turn 1):
   * sky backdrop fades in (0-0.25 s), the user is wrapped in a bubble (to 0.57 s)
   * that shoots upward (0.72-1.27 s). playFlyDown (turn 2): sky fades in, a white
   * orb dives onto the target (0.4-0.72 s, hit with sparks), the sky clears.
   * A rushing wind with a swooping gust that lands as a soft airy whump.
   */
  fly: () => {
    const s = new MoveSfx(1.55, 0xf1f1);
    s.noise(0.0, 1.5, { clock: (u) => 3000 + 2500 * Math.sin(Math.PI * u), gain: env.swell(0.16) });
    s.pulse(0.3, 0.42, { freq: (u) => 600 + 900 * u * u, gain: env.ramp(0.04, 0.16), duty: 0.125 });
    s.whoosh(0.45, 0.28, { from: 2000, to: 9000, gain: 0.3 });
    s.thud(0.72, 0.55, 0.5);
    s.sparkle(0.75, 0.35, 5, { lo: 2600, hi: 4200, gain: 0.12 });
    s.whoosh(0.8, 0.55, { from: 8000, to: 2000, gain: 0.18 });
    return s;
  },

  /** FlyingMoveAnimations.playGust: dust whirl sweeps round the target (0-1.1 s, hit 0.3 s), blows apart by ~1.3 s. A swirling, buffeting wind. */
  gust: () => {
    const s = new MoveSfx(1.35, 0x6057);
    s.whoosh(0.0, 0.5, { from: 900, to: 3800, gain: 0.3 });
    s.whoosh(0.4, 0.45, { from: 3800, to: 1500, gain: 0.22 });
    s.whoosh(0.75, 0.45, { from: 1200, to: 3500, gain: 0.16 });
    s.noise(0.3, 0.3, { clock: (u) => 4000 - 2500 * u, gain: env.attackDecay(0.28, 0.05) });
    s.thud(0.3, 0.3, 0.2);
    return s;
  },

  /** Custom (wing beats 0-0.45 s, sky backdrop 0.35 s, whirlwind round the target 0.6-1.9 s, hit 0.75 s, fades to 2.2 s): two wing flaps, then a howling vortex that spins up and dies away. */
  hurricane: () => {
    const s = new MoveSfx(2.35, 0x4cc4);
    for (const at of [0.05, 0.27]) s.whoosh(at, 0.16, { from: 800, to: 2500, gain: 0.22 });
    s.noise(0.4, 1.6, { clock: (u) => 2000 + 2500 * Math.sin(Math.PI * u) + 1200 * Math.sin(2 * Math.PI * 9 * u), gain: env.swell(0.3) });
    s.wave(0.55, 1.35, { freq: (u) => 450 + 350 * Math.sin(Math.PI * u) + 120 * Math.sin(2 * Math.PI * 9 * u), gain: env.swell(0.14) });
    s.thud(0.75, 0.4, 0.4);
    s.noise(0.75, 0.3, { clock: env.ramp(7000, 1500), gain: env.attackDecay(0.28, 0.05) });
    return s;
  },

  /**
   * FlyingMoveAnimations.playMirrorMove: dark (0-0.28 s), a ring of glints wheels in round the
   * target (0.28-1.2 s), white flash at 1.2 s, the scene clears by 1.5 s.
   * A shimmering phrase mirrored back, then a bright chime.
   */
  mirrormove: () => {
    const s = new MoveSfx(1.65, 0x3133);
    s.whoosh(0.28, 0.45, { from: 2000, to: 6000, gain: 0.18 });
    s.arpeggio(0.3, [79, 83, 86], 0.1, { gain: 0.22, duty: 0.25, hold: 0.12 });
    s.whoosh(0.75, 0.45, { from: 6000, to: 2000, gain: 0.16 });
    s.arpeggio(0.75, [86, 83, 79], 0.1, { gain: 0.2, voice: 'wave', hold: 0.15 });
    s.sparkle(0.3, 0.9, 8, { lo: 4000, hi: 7000, gain: 0.08 });
    s.pulse(1.2, 0.3, { freq: () => 1976, gain: env.decay(0.14, 2), duty: 0.5 });
    return s;
  },

  /**
   * Custom (3.55 s): the dark scene and bars swoop in, a crimson hum swells
   * with the sphere (0.25-0.85 s), the beam rips down from the sky (1.0 s,
   * hit 1.15 s) with crashing rubble, the life energy drains back
   * (1.75-2.65 s) and the user is healed (from 2.65 s).
   */
  oblivionwing: () => {
    const s = new MoveSfx(3.6, 0x0b17);
    s.whoosh(0.0, 0.25, { from: 1500, to: 4000, gain: 0.15 });
    s.pulse(0.25, 0.6, { freq: (u) => (120 + 60 * u) * (1 + 0.05 * Math.sin(2 * Math.PI * 20 * u)), gain: env.swell(0.2), duty: 0.25 });
    s.pulse(0.25, 0.6, { freq: env.ramp(400, 1200), gain: env.ramp(0.04, 0.14), duty: 0.125 });
    s.whoosh(1.0, 0.2, { from: 9000, to: 2000, gain: 0.35 });
    s.noise(1.15, 0.5, { clock: (u) => 12000 - 9000 * u, gain: env.attackDecay(0.45, 0.03) });
    s.thud(1.15, 0.6, 0.8);
    for (let i = 0; i < 4; i++) s.thud(1.35 + i * 0.09, 0.15, 0.3);
    s.drain(1.75);
    s.chord(2.65, 0.8, [72, 76, 79], { rate: 0.05, gain: 0.12 });
    s.sparkle(2.7, 0.7, 6, { lo: 3000, hi: 5500, gain: 0.12 });
    return s;
  },

  /** FlyingMoveAnimations.playPeck (lunge 0-0.15 s, pecks at 0.17 / 0.31 s): two sharp little beak jabs. */
  peck: () => {
    const s = new MoveSfx(0.7, 0xbec4);
    s.whoosh(0.0, 0.15, { from: 2500, to: 8000, gain: 0.2 });
    for (const at of [0.17, 0.31]) {
      s.pulse(at, 0.05, { freq: (u) => 2200 - 1000 * u, gain: env.decay(0.32, 1.5), duty: 0.25 });
      s.thud(at, 0.4, 0.2);
    }
    return s;
  },

  /** Pluck.play (user darts in and pecks at 0.32 s, yellow crumbs drift back 0.32-0.85 s, user glows as it eats 0.85-1.4 s, heal sparkles 1.0-1.9 s): a wing whoosh, a peck, crumb ticks, then a gulp and a healing chime. */
  pluck: () => {
    const s = new MoveSfx(2.0, 0x91c4);
    s.whoosh(0.08, 0.24, { from: 2500, to: 8000, gain: 0.22 });
    s.thud(0.32, 0.5, 0.3);
    s.pulse(0.32, 0.06, { freq: (u) => 2100 - 900 * u, gain: env.decay(0.28, 1.5), duty: 0.25 });
    s.sparkle(0.4, 0.4, 5, { lo: 2600, hi: 4200, gain: 0.1 });
    s.pulse(0.9, 0.12, { freq: () => 620, gain: env.decay(0.2, 1.2), duty: 0.5 });
    s.arpeggio(1.05, [76, 79, 84], 0.07, { gain: 0.18, voice: 'wave', hold: 0.14 });
    s.sparkle(1.15, 0.6, 6, { lo: 2400, hi: 4600, gain: 0.12 });
    return s;
  },

  /** Custom (feathers burst and flutter down 0-0.85 s, white star shines 0.75-1.1 s, heal sparkles 1.1-2.0 s): soft wing flaps, a bright glint and a gentle healing chime. */
  roost: () => {
    const s = new MoveSfx(2.2, 0x9005);
    for (let i = 0; i < 3; i++) s.whoosh(i * 0.18, 0.16, { from: 1500, to: 4000, gain: 0.25 - i * 0.05 });
    s.pulse(0.8, 0.15, { freq: () => 2637, gain: env.decay(0.14, 1.5), duty: 0.125 });
    s.arpeggio(1.1, [72, 76, 79, 84], 0.08, { gain: 0.2, voice: 'wave', hold: 0.2 });
    s.sparkle(1.2, 0.7, 7, { lo: 2500, hi: 4500, gain: 0.12 });
    return s;
  },

  /**
   * CHARGE, played on both turns. Turn 1 (playSkyAttackCharge): dark 0.3 s, blue lights twinkle to ~1.75 s, white glow
   * to ~2.2 s. Turn 2 (playSkyAttack): sky 0.25 s, light cloud flies 0.5-0.97 s, black-out burst on the target ~0.97-1.75 s.
   * Sound: rising airy twinkles, a rushing dive and a bright, booming blue burst.
   */
  skyattack: () => {
    const s = new MoveSfx(2.0, 0x5ca7);
    s.noise(0.0, 0.5, { clock: env.ramp(1000, 3000), gain: env.swell(0.15) });
    s.sparkle(0.25, 0.75, 9, { lo: 2500, hi: 5000, gain: 0.14 });
    s.wave(0.25, 0.7, { freq: env.ramp(500, 1000), gain: env.swell(0.12) });
    s.whoosh(0.5, 0.47, { from: 2000, to: 11000, gain: 0.4 });
    s.thud(0.97, 0.75, 0.9);
    s.noise(0.97, 0.5, { clock: env.ramp(7000, 1000), gain: env.attackDecay(0.35, 0.05) });
    s.sparkle(1.0, 0.6, 8, { lo: 3500, hi: 6500, gain: 0.14 });
    s.wave(1.0, 0.7, { freq: () => 1318, gain: env.decay(0.12, 1.5) });
    return s;
  },

  /**
   * SkyDrop.lift / SkyDrop.drop (two-turn, played on both turns): turn 1 the user grabs the
   * foe and both shoot up out of view (0-0.85 s); turn 2 the sky returns and the bubble dives
   * onto the target, bursting at 0.65 s with dust and sparks (to ~1.15 s), both drop back in (to ~1.5 s).
   * Sound: a gust that lifts off, a plunging dive whistle, a heavy drop impact.
   */
  skydrop: () => {
    const s = new MoveSfx(1.5, 0x5d70);
    s.whoosh(0.0, 0.5, { from: 1500, to: 7000, gain: 0.35 });
    s.noise(0.15, 0.5, { clock: env.ramp(8000, 2000), gain: env.ramp(0.12, 0.3) });
    s.pulse(0.2, 0.45, { freq: env.ramp(1600, 400), gain: env.swell(0.14), duty: 0.25 });
    s.thud(0.65, 0.8, 1);
    s.rumble(0.65, 0.4, { from: 500, to: 150, gain: 0.3 });
    s.sparkle(0.7, 0.35, 5, { lo: 2600, hi: 4200, gain: 0.12 });
    return s;
  },

  /** Custom (pale scene 0-0.25 s, wind streaks 0.1-1.3 s, gust sways at 0.55 s and 1.1 s, clear to 1.55 s): a long, breathy gale with two gusts. */
  tailwind: () => {
    const s = new MoveSfx(1.75, 0x7a17);
    s.noise(0.0, 1.5, { clock: (u) => 2500 + 3500 * Math.sin(Math.PI * u) + 800 * Math.sin(2 * Math.PI * 6 * u), gain: env.swell(0.4) });
    s.whoosh(0.3, 0.4, { from: 3000, to: 9000, gain: 0.2 });
    s.whoosh(0.85, 0.45, { from: 9000, to: 3500, gain: 0.18 });
    s.wave(0.05, 1.35, { freq: (u) => 700 + 250 * Math.sin(2 * Math.PI * 2 * u), gain: env.swell(0.08) });
    return s;
  },

  /** WingAttack.play (dart 0-0.26 s, wing bursts at 0.12 / 0.24 s, feathers flutter down 0.25-1.25 s): two wing beats striking, then soft fluttering. */
  wingattack: () => {
    const s = new MoveSfx(1.3, 0x3f17);
    s.whoosh(0.0, 0.1, { from: 1200, to: 4000, gain: 0.3 });
    s.slash(0.12, 0.5);
    s.thud(0.12, 0.35, 0.3);
    s.slash(0.24, 0.45);
    s.thud(0.24, 0.3, 0.25);
    for (const t of [0.35, 0.55, 0.75, 0.95]) s.whoosh(t, 0.14, { from: 2500, to: 1500, gain: 0.08 });
    return s;
  },
};
