import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/** Psychic-type move sounds: warbling, shimmering tones. */
export const PSYCHIC = {
  /**
   * PsychicStatusMoveAnimations.playAgility: speed lines rush by for 1.4 s while the
   * caster runs two quick laps (0.18-1.08 s).
   */
  agility: () => {
    const s = new MoveSfx(1.5, 0xa911);
    s.noise(0.0, 1.4, { clock: () => 4000, gain: env.swell(0.15) });
    s.whoosh(0.18, 0.45, { from: 2000, to: 9000, gain: 0.35 });
    s.whoosh(0.63, 0.45, { from: 2500, to: 11000, gain: 0.35 });
    s.pulse(0.18, 0.9, {
      freq: (u) => (400 + 1200 * u) * (1 + 0.04 * Math.sin(2 * Math.PI * 12 * u)),
      gain: env.swell(0.12),
      duty: 0.125,
    });
    return s;
  },

  /** AllySwitch.play (violet swirl gathers 0-0.4 s, user slides aside with an afterimage 0.45-1.1 s): a rising psychic whir, a swapping sweep and sparkles. */
  allyswitch: () => {
    const s = new MoveSfx(1.2, 0xa115);
    s.pulse(0.02, 0.4, { freq: (u) => 300 * Math.pow(4, u), gain: env.swell(0.22), duty: 0.25 });
    s.whoosh(0.45, 0.3, { from: 1200, to: 5200, gain: 0.24 });
    s.wave(0.5, 0.45, { freq: (u) => 880 * (1 + 0.05 * Math.sin(2 * Math.PI * 7 * u)), gain: env.swell(0.18) });
    s.sparkle(0.5, 0.5, 6, { gain: 0.13 });
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playAmnesia: the scene dims (0-0.3 s), a cloud pops
   * up (0.15 s), its "?" wobbles (0.65-1.35 s), the cloud puffs away
   * (1.2-1.65 s) and the scene clears (to ~2.07 s).
   */
  amnesia: () => {
    const s = new MoveSfx(2.1, 0xa3e5);
    s.wave(0.0, 0.45, { freq: () => 110, gain: env.swell(0.15) });
    s.noise(0.15, 0.2, { clock: env.ramp(1500, 600), gain: env.attackDecay(0.3, 0.1) });
    s.pulse(0.15, 0.15, { freq: env.ramp(400, 700), gain: env.decay(0.2, 1), duty: 0.5 });
    // The question mark: a wobbly, confused tone.
    s.wave(0.65, 0.7, { freq: (u) => 520 * (1 + 0.12 * Math.sin(2 * Math.PI * 4 * u)), gain: env.swell(0.32) });
    s.noise(1.2, 0.45, { clock: env.ramp(2000, 500), gain: env.swell(0.25) });
    s.wave(1.6, 0.45, { freq: () => 110, gain: env.decay(0.1, 1) });
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playBarrier: a glass panel appears for 1.7 s, a band
   * of light sweeps across it (0.28-0.93 s) and sparkles twinkle (0.3-1.2 s).
   */
  barrier: () => {
    const s = new MoveSfx(1.8, 0xba21);
    s.chord(0.02, 1.6, [84, 88, 91], { rate: 0.04, gain: 0.2, vibrato: 0.005 });
    s.pulse(0.05, 0.4, { freq: () => 2093, gain: env.decay(0.12, 2), duty: 0.5 });
    s.whoosh(0.28, 0.65, { from: 6000, to: 12000, gain: 0.15 });
    s.sparkle(0.3, 0.9, 9, { lo: 3500, hi: 6000, gain: 0.14 });
    return s;
  },

  /** Custom (dark 0-0.28 s, rings close in 0.38-1.53 s, stat sparkles from 1.85 s): a calm, focused hum, then the stat-up jingle. */
  calmmind: () => {
    const s = new MoveSfx(2.5, 0xca1a);
    s.wave(0.25, 1.3, { freq: () => 220, gain: env.swell(0.25) });
    s.wave(0.25, 1.3, { freq: () => 330, gain: env.swell(0.16) });
    // A soft falling tone as each ring closes in.
    for (let i = 0; i < 3; i++) {
      s.wave(0.45 + i * 0.25, 0.6, { freq: (u) => 880 - 300 * u, gain: env.swell(0.08) });
    }
    s.sparkle(0.4, 1.1, 7, { lo: 2500, hi: 4000, gain: 0.1 });
    s.statUp(1.85);
    return s;
  },

  /** Custom (starry sky 0-0.35 s, stars stream up 0.35-1.75 s, stat sparkles from 2.1 s): starry cosmic shimmer over a deep drone. */
  cosmicpower: () => {
    const s = new MoveSfx(2.7, 0xc05a);
    s.wave(0.02, 1.9, { freq: () => 73.4, gain: env.swell(0.25) });
    s.chord(0.3, 1.5, [84, 91, 96], { rate: 0.035, gain: 0.18, vibrato: 0.006 });
    // Twinkles rising in pitch as the stars stream up.
    for (let i = 0; i < 18; i++) {
      const at = 0.4 + (i / 18) * 1.3 + s.random() * 0.05;
      const f = 3000 + (i / 18) * 3500 + s.random() * 600;
      s.pulse(at, 0.04, { freq: (u) => f * (1 - 0.2 * u), gain: env.decay(0.1, 1), duty: 0.125 });
    }
    s.statUp(2.1);
    return s;
  },

  /**
   * PsychicAttackMoveAnimations.playConfusion: dark (0-0.28 s), the target trembles and glows
   * while three rings close in (0.28-1.1 s, hit at 0.53 s), the scene clears by 1.4 s.
   * A warbling psychic wave with a chirp per ring.
   */
  confusion: () => {
    const s = new MoveSfx(1.55, 0xc0f5);
    s.pulse(0.28, 0.8, { freq: (u) => (500 + 300 * u) * (1 + 0.1 * Math.sin(2 * Math.PI * 9 * u)), gain: env.swell(0.18), duty: 0.25 });
    for (let i = 0; i < 3; i++) s.wave(0.45 + i * 0.16, 0.18, { freq: (u) => (1100 + i * 150) * Math.pow(0.6, u), gain: env.decay(0.22, 1.5) });
    s.thud(0.53, 0.35, 0.3);
    return s;
  },

  /**
   * PsychicAttackMoveAnimations.playDreamEater: darkness (0.3 s), 16 dream orbs float
   * from the target to the caster (arrivals ~1.3-2.2 s), the caster glows with
   * sparkles (to ~3 s), the darkness lifts.
   */
  dreameater: () => {
    const s = new MoveSfx(3.2, 0xd2ea);
    s.wave(0.0, 3.0, { freq: (u) => 220 * (1 + 0.02 * Math.sin(2 * Math.PI * 4 * u)), gain: (u) => 0.12 * Math.min(1, u * 10) * Math.min(1, (1 - u) * 5) });
    const scale = [72, 74, 76, 79, 81, 84];
    for (let i = 0; i < 16; i++) {
      const note = scale[Math.floor(s.random() * scale.length)];
      s.arpeggio(1.3 + i * 0.056, [note], 0.1, { gain: 0.16, voice: 'wave', hold: 0.14 });
    }
    s.chord(2.1, 0.9, [76, 79, 84], { rate: 0.04, gain: 0.2, vibrato: 0.01 });
    s.sparkle(2.1, 0.5, 8, { lo: 3000, hi: 5500, gain: 0.12 });
    return s;
  },

  /**
   * PsychicAttackMoveAnimations.playExtrasensory: the scene dims (0-0.28 s), four
   * red rings burst out of the user 0.12 s apart (0.28-1.06 s), then the
   * target shudders fast (1.06-1.6 s).
   */
  extrasensory: () => {
    const s = new MoveSfx(1.9, 0xe755);
    s.wave(0.0, 0.28, { freq: (u) => 300 + 200 * u, gain: env.ramp(0.0, 0.12) });
    for (let i = 0; i < 4; i++) {
      const at = 0.28 + i * 0.12;
      s.wave(at, 0.4, { freq: (u) => (700 + 90 * i) * Math.pow(1.7, u) * (1 + 0.06 * Math.sin(2 * Math.PI * 14 * u)), gain: env.decay(0.22, 1.6) });
      s.pulse(at, 0.25, { freq: (u) => (1050 + 130 * i) * Math.pow(1.7, u), gain: env.decay(0.07, 2), duty: 0.125 });
    }
    s.noise(1.06, 0.08, { clock: () => 8000, gain: env.decay(0.3, 1) });
    s.wave(1.06, 0.54, { freq: (u) => 1100 * (1 + 0.12 * Math.sin(2 * Math.PI * 22 * u)), gain: env.decay(0.3, 1.2) });
    s.pulse(1.06, 0.54, { freq: () => 140, gain: (u) => 0.1 * (1 - u) * (Math.sin(2 * Math.PI * 22 * u) > 0 ? 1 : 0.3), duty: 0.25 });
    return s;
  },

  /** Generic projectile (impact at 0.43 s; the hit lands two turns later): a warbling glimpse of the future that fades into the distance. */
  futuresight: () => {
    const s = new MoveSfx(1.1, 0xf075);
    s.wave(0.0, 0.5, { freq: (u) => 500 + 500 * u + 60 * Math.sin(2 * Math.PI * 10 * u), gain: env.ramp(0.1, 0.25) });
    s.wave(0.0, 0.5, { freq: (u) => 750 + 750 * u + 80 * Math.sin(2 * Math.PI * 8 * u), gain: env.ramp(0.05, 0.12) });
    s.chord(0.43, 0.6, [79, 83, 86, 91], { rate: 0.035, gain: 0.2, vibrato: 0.02 });
    s.wave(0.45, 0.6, { freq: (u) => 1500 - 900 * u, gain: env.decay(0.12, 1.5) });
    return s;
  },

  /** Gravity.play (scene turns murky 0-0.25 s, vortex at the user's feet 0.2-1.3 s, both Pokémon squashed 0.25-1.3 s, spring back + clear 1.3-1.6 s): a deep pressing drone sinking lower, then a springy release. */
  gravity: () => {
    const s = new MoveSfx(1.75, 0x6a71);
    s.wave(0.0, 1.3, { freq: env.ramp(160, 70), gain: env.swell(0.3) });
    s.rumble(0.25, 1.05, { from: 180, to: 60, gain: 0.3 });
    s.whoosh(0.2, 1.0, { from: 900, to: 250, gain: 0.18 });
    s.wave(1.3, 0.25, { freq: env.ramp(200, 500), gain: env.decay(0.18, 1.5) });
    return s;
  },

  /** GuardSplit.play (dim 0-0.3 s, cyan orb pulses up between both 0.3-0.65 s, both flash cyan at 0.65 s, aura to 1.2 s, clears to 1.55 s): two warbling tones meet and settle on one shared note. */
  guardsplit: () => {
    const s = new MoveSfx(1.55, 0x65b1);
    s.wave(0.3, 0.35, { freq: (u) => (300 + 140 * Math.min(1, u * 1.5)) * (1 + 0.02 * Math.sin(2 * Math.PI * 12 * u)), gain: env.swell(0.18) });
    s.wave(0.3, 0.35, { freq: (u) => (600 - 160 * Math.min(1, u * 1.5)) * (1 + 0.02 * Math.sin(2 * Math.PI * 12 * u)), gain: env.swell(0.14) });
    s.pulse(0.65, 0.3, { freq: () => 880, gain: env.decay(0.14, 1.5), duty: 0.25 });
    s.sparkle(0.65, 0.5, 5, { lo: 3500, hi: 6000, gain: 0.1 });
    return s;
  },

  /** SkillSwap.play with GUARD (pale blue orbs cross between user and target 0.05-0.8 s, both flash blue 0.8-1.1 s): two cool warbling tones swap places, then a soft chime. */
  guardswap: () => {
    const s = new MoveSfx(1.3, 0x6a55);
    s.wave(0.05, 0.75, { freq: (u) => (350 + 400 * u) * (1 + 0.03 * Math.sin(2 * Math.PI * 6 * u)), gain: env.swell(0.24) });
    s.wave(0.05, 0.75, { freq: (u) => (750 - 400 * u) * (1 + 0.03 * Math.sin(2 * Math.PI * 6 * u + 2)), gain: env.swell(0.12) });
    s.arpeggio(0.8, [76, 81], 0.07, { gain: 0.16, voice: 'wave', hold: 0.14 });
    return s;
  },

  /** HealBlock.play (golden sparkles twinkle 0-0.9 s, scene dims 0.45-0.7 s, target darkens 0.5-1.35 s, clears to 1.6 s): a twinkle of sparkles, then a dull sealing tone fading out. */
  healblock: () => {
    const s = new MoveSfx(1.75, 0x6eb1);
    s.sparkle(0.0, 0.9, 10, { lo: 2800, hi: 5200, gain: 0.16 });
    s.wave(0.45, 0.9, { freq: env.ramp(500, 220), gain: env.decay(0.22, 1.2) });
    s.pulse(0.5, 0.2, { freq: () => 180, gain: env.decay(0.18, 1.5), duty: 0.125 });
    return s;
  },

  /** Custom (dark 0-0.3 s, cyan sphere and twinkles 0.3-1.1 s, user flares white and a sparkle rises 1.1-1.85 s, clears to ~2.15 s): a hushed wish, a shimmering glow, a sparkle drifting away. */
  healingwish: () => {
    const s = new MoveSfx(2.3, 0x4e15);
    s.chord(0.3, 0.85, [72, 76, 79, 84], { rate: 0.05, gain: 0.2, vibrato: 0.01 });
    s.wave(0.3, 0.8, { freq: (u) => 400 + 300 * u, gain: env.swell(0.12) });
    s.sparkle(0.4, 0.7, 8, { lo: 4000, hi: 7000, gain: 0.1 });
    s.wave(1.1, 0.4, { freq: (u) => 700 + 700 * u, gain: env.swell(0.12) });
    s.arpeggio(1.45, [84, 88, 91, 96], 0.09, { gain: 0.15, voice: 'wave', hold: 0.3 });
    s.sparkle(1.5, 0.5, 6, { lo: 5000, hi: 8000, gain: 0.08 });
    return s;
  },

  /** HealPulse.play (orange pulse rings on the target, hit 0.5 s, green heal sparkles and streaks 0.5-1.5 s): a warm pulse, then a gentle healing shimmer. */
  healpulse: () => {
    const s = new MoveSfx(1.5, 0x4e9c);
    for (let i = 0; i < 3; i++) {
      s.wave(i * 0.09, 0.4, { freq: (u) => (523 + i * 65) * (1 + 0.25 * u), gain: env.swell(0.2) });
      s.pulse(i * 0.09, 0.3, { freq: (u) => (1046 + i * 130) * (1 + 0.25 * u), gain: env.swell(0.06), duty: 0.25 });
    }
    s.pulse(0.5, 0.3, { freq: (u) => 880 * (1 + 0.2 * u), gain: env.decay(0.16, 1.5), duty: 0.5 });
    s.sparkle(0.55, 0.8, 10, { lo: 3200, hi: 6400, gain: 0.14 });
    s.arpeggio(1.0, [79, 84, 88], 0.07, { gain: 0.14, voice: 'wave', hold: 0.15 });
    return s;
  },

  /** HeartStamp.play (user darts in 0-0.3 s, pink heart slams the target at 0.6 s, orange specks to 1.2 s): a cute heart twinkle, a rush, then a stamping smack. */
  heartstamp: () => {
    const s = new MoveSfx(1.2, 0x4e57);
    s.arpeggio(0.1, [84, 88], 0.06, { gain: 0.16, voice: 'wave', hold: 0.1 });
    s.whoosh(0.25, 0.3, { from: 2500, to: 8000, gain: 0.22 });
    s.thud(0.6, 0.75, 0.7);
    s.wave(0.6, 0.3, { freq: (u) => 700 + 300 * Math.sin(2 * Math.PI * 4 * u), gain: env.decay(0.16, 1.5) });
    s.noise(0.6, 0.06, { clock: () => 10000, gain: env.decay(0.25, 1) });
    return s;
  },

  /** HeartSwap.play (orbs fly to the target 0.1-0.55 s and back 0.55-1.0 s, both glow with orbit rings 1.0-1.5 s): a rising then falling shimmer, then a warm chime. */
  heartswap: () => {
    const s = new MoveSfx(1.65, 0x6e55);
    s.wave(0.1, 0.45, { freq: env.ramp(500, 1000), gain: env.swell(0.22) });
    s.wave(0.55, 0.45, { freq: env.ramp(1000, 500), gain: env.swell(0.22) });
    s.chord(1.0, 0.5, [72, 76, 79], { gain: 0.16, vibrato: 0.01 });
    s.sparkle(1.0, 0.45, 6, { lo: 3000, hi: 5000, gain: 0.12 });
    return s;
  },

  /**
   * Custom (2.9 s): a soft whoosh into white (0-0.3 s), a woozy downward
   * warble as the user sinks into the hole (0.3-1.1 s), a rising warp as it
   * reappears under the target (1.35-1.85 s), the strike crack at 1.85 s with
   * a sinking rift tone, then a soft return.
   */
  hyperspacehole: () => {
    const s = new MoveSfx(3.0, 0x4d50);
    s.whoosh(0.0, 0.3, { from: 3000, to: 6000, gain: 0.14 });
    s.wave(0.3, 0.8, { freq: (u) => (700 - 450 * u) * (1 + 0.06 * Math.sin(2 * Math.PI * 8 * u)), gain: env.swell(0.22) });
    s.chord(0.3, 0.8, [72, 78], { rate: 0.04, gain: 0.08, voice: 'pulse' });
    s.wave(1.35, 0.5, { freq: (u) => (300 + 600 * u) * (1 + 0.05 * Math.sin(2 * Math.PI * 10 * u)), gain: env.ramp(0.1, 0.24) });
    s.noise(1.85, 0.2, { clock: env.ramp(9000, 2000), gain: env.attackDecay(0.4, 0.04) });
    s.thud(1.85, 0.4, 0.5);
    s.wave(1.85, 0.6, { freq: (u) => 900 * Math.pow(0.25, u) * (1 + 0.05 * Math.sin(2 * Math.PI * 10 * u)), gain: env.decay(0.28, 1.2) });
    s.whoosh(2.4, 0.4, { from: 5000, to: 2000, gain: 0.1 });
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playHypnosis: yellow rings float over (0-0.85 s), pink rings
   * close in (0.55-1.1 s), Zs rise (0.9-2.85 s). Hypnotic swaying waves, then a sleepy lull.
   */
  hypnosis: () => {
    const s = new MoveSfx(2.9, 0x4e9b);
    s.wave(0.0, 1.0, { freq: (u) => 440 + 110 * Math.sin(2 * Math.PI * 3 * u), gain: env.swell(0.22) });
    s.wave(0.05, 0.95, { freq: (u) => 660 - 110 * Math.sin(2 * Math.PI * 3 * u), gain: env.swell(0.12) });
    s.sleep(0.9, 0.22);
    s.sleep(1.6, 0.14);
    return s;
  },

  /** Imprison.play (scene darkens 0-0.25 s, a red seal drops in 0.2-0.55 s, stamps onto the user at 0.55 s with puffs, sparkles 0.63-1.1 s, fades to 1.5 s): a low warbling hum while it falls, a heavy clack-thud, a sealing chime and twinkles. */
  imprison: () => {
    const s = new MoveSfx(1.6, 0x1a95);
    s.wave(0.0, 0.55, { freq: (u) => 330 * (1 - 0.3 * u) * (1 + 0.04 * Math.sin(2 * Math.PI * 7 * u)), gain: env.ramp(0.08, 0.22) });
    s.whoosh(0.25, 0.3, { from: 3000, to: 800, gain: 0.18 });
    s.noise(0.55, 0.05, { clock: () => 6000, gain: env.decay(0.3, 1), short: true });
    s.thud(0.55, 0.6, 0.6);
    s.pulse(0.55, 0.3, { freq: () => 196, gain: env.decay(0.25, 2), duty: 0.5 });
    s.chord(0.62, 0.55, [57, 60, 63], { rate: 0.05, gain: 0.12, voice: 'pulse', vibrato: 0.01 });
    s.sparkle(0.65, 0.45, 5, { lo: 3000, hi: 5500, gain: 0.1 });
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playScreen (LIGHT_SCREEN): a screen of light opens (0-0.25 s),
   * a sheen sweeps it (0.28-0.98 s), sparkles twinkle 0.2-1.72 s, fade by 1.7 s.
   */
  lightscreen: () => {
    const s = new MoveSfx(1.95, 0x115c);
    s.wave(0.0, 0.25, { freq: env.ramp(400, 1200), gain: env.ramp(0.1, 0.26) });
    s.pulse(0.0, 0.25, { freq: env.ramp(800, 2400), gain: env.ramp(0.04, 0.1), duty: 0.125 });
    // Humming screen with a bright sheen swell.
    s.wave(0.2, 1.5, { freq: (u) => 1046 * (1 + 0.012 * Math.sin(2 * Math.PI * 7 * u)), gain: (u) => 0.13 * Math.min(1, u * 8) * Math.pow(1 - u, 1.2) });
    s.noise(0.28, 0.7, { clock: env.ramp(5000, 11000), gain: env.swell(0.1) });
    s.chord(0.28, 0.7, [84, 88, 91], { rate: 0.04, gain: 0.1, voice: 'pulse' });
    s.sparkle(0.2, 1.5, 14, { lo: 3000, hi: 5500, gain: 0.12 });
    return s;
  },

  /** LunarDance.play (scene darkens + moon rises 0-0.4 s, pink rings swirl up from a golden glow and sparkles twinkle 0.35-1.45 s, clears to 1.8 s): a soft night chord, a rising shimmer of sparkles, a gentle lullaby turn. */
  lunardance: () => {
    const s = new MoveSfx(1.95, 0x1d4c);
    s.chord(0.0, 0.5, [64, 68, 71], { gain: 0.14, vibrato: 0.01 });
    s.wave(0.35, 1.1, { freq: env.ramp(500, 1100), gain: env.swell(0.16) });
    s.sparkle(0.4, 1.0, 12, { lo: 3000, hi: 6000, gain: 0.14 });
    s.arpeggio(1.0, [76, 79, 83, 88], 0.1, { gain: 0.14, voice: 'wave', hold: 0.2 });
    return s;
  },

  /**
   * PsychicAttackMoveAnimations.playLusterPurge: the scene turns white (0-0.25 s),
   * the user shines in a burst of light (0.25-1.1 s), six quick black hits
   * strike the target (1.2-1.65 s), it blinks, the scene clears (~1.95-2.27 s).
   */
  lusterpurge: () => {
    const s = new MoveSfx(2.3, 0x105e);
    s.wave(0.1, 1.0, { freq: (u) => (600 + 600 * u) * (1 + 0.04 * Math.sin(2 * Math.PI * 10 * u)), gain: env.swell(0.24) });
    s.pulse(0.25, 0.85, { freq: (u) => 1200 + 1200 * u, gain: env.swell(0.07), duty: 0.125 });
    s.sparkle(0.3, 0.7, 8, { lo: 3000, hi: 6000, gain: 0.12 });
    for (let i = 0; i < 6; i++) {
      const at = 1.2 + i * 0.09;
      s.thud(at, 0.35, 0.3);
      s.noise(at, 0.06, { clock: () => 9000, gain: env.decay(0.26, 1), short: true });
    }
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playMagicCoat: a magenta sphere swells (0-0.3 s), a
   * white card snaps in (0.2-0.45 s), a sheen sweeps it (0.5-1.15 s) amid
   * sparkles, everything fades (~1.4-1.7 s).
   */
  magiccoat: () => {
    const s = new MoveSfx(1.8, 0x3ac0);
    s.pulse(0.0, 0.3, { freq: (u) => 600 * Math.pow(3, u), gain: env.swell(0.18), duty: 0.25 });
    s.pulse(0.3, 0.06, { freq: () => 2637, gain: env.decay(0.15, 1.5), duty: 0.25 });
    s.chord(0.35, 1.1, [84, 88, 91, 96], { rate: 0.03, gain: 0.18, vibrato: 0.01 });
    s.wave(0.5, 0.65, { freq: (u) => 1320 * (1 + 0.03 * Math.sin(2 * Math.PI * 8 * u)), gain: env.swell(0.14) });
    s.sparkle(0.35, 1.0, 10, { lo: 3500, hi: 6500, gain: 0.12 });
    return s;
  },

  /** MagicRoom.play (black 0-0.25 s, wavy-line room ripples in 0.25-0.6 s, warps 0.6-1.4 s, collapses 1.4-1.8 s): a bizarre, detuned wobble that bends up and down. */
  magicroom: () => {
    const s = new MoveSfx(1.8, 0x3a90);
    s.wave(0.25, 1.15, { freq: (u) => 330 * (1 + 0.25 * Math.sin(2 * Math.PI * 3 * u)), gain: env.swell(0.26) });
    s.wave(0.25, 1.15, { freq: (u) => 349 * (1 - 0.25 * Math.sin(2 * Math.PI * 3 * u)), gain: env.swell(0.18) });
    s.pulse(0.25, 1.15, { freq: (u) => 660 * (1 + 0.08 * Math.sin(2 * Math.PI * 11 * u)), gain: env.swell(0.1), duty: 0.125 });
    s.arpeggio(1.3, [79, 74, 80, 73], 0.08, { gain: 0.12, voice: 'wave', hold: 0.12 });
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playMeditate: dark (0-0.28 s), the user sinks into a silhouette
   * (0.28-0.7 s) and flares orange (0.7-1.25 s), the scene clears (1.25-1.57 s), stat-up aura
   * (1.57-2.37 s). A calm drone, a rising glow chord, the stat-up jingle.
   */
  meditate: () => {
    const s = new MoveSfx(2.6, 0x3ed1);
    s.wave(0.0, 1.25, { freq: (u) => 220 * (1 + 0.02 * Math.sin(2 * Math.PI * 4 * u)), gain: env.swell(0.24) });
    s.wave(0.28, 0.45, { freq: () => 330, gain: env.swell(0.12) });
    s.chord(0.7, 0.55, [76, 83, 88], { rate: 0.06, gain: 0.12 });
    s.statUp(1.57);
    return s;
  },

  /** MiracleEye.play (scene darkens 0-0.25 s, the eye opens 0.2-0.45 s and stares to 1.3 s, coloured rays burst off the flashing target 0.65-1.2 s, clears to 1.55 s): a mystic opening tone, then a bright revealing shimmer. */
  miracleeye: () => {
    const s = new MoveSfx(1.7, 0x31ce);
    s.wave(0.2, 0.3, { freq: env.ramp(300, 900), gain: env.swell(0.2) });
    s.wave(0.45, 0.85, { freq: (u) => 900 * (1 + 0.04 * Math.sin(2 * Math.PI * 5 * u)), gain: env.swell(0.1) });
    s.noise(0.65, 0.4, { clock: env.ramp(4000, 12000), gain: env.attackDecay(0.2, 0.05) });
    s.sparkle(0.65, 0.55, 8, { lo: 3500, hi: 6500, gain: 0.14 });
    return s;
  },

  /** MirrorCoat.play (glass panel grows 0-0.3 s, glint 0.33-0.73 s, flash + reflected streak 0.75-0.95 s, hit 0.95 s): a glassy shimmer, a bright ring as it flings the blow back, a hit. */
  mirrorcoat: () => {
    const s = new MoveSfx(1.3, 0x3c0a);
    s.wave(0.0, 0.3, { freq: env.ramp(800, 1600), gain: env.swell(0.12) });
    s.sparkle(0.3, 0.45, 5, { lo: 3500, hi: 6500, gain: 0.12 });
    s.wave(0.75, 0.4, { freq: () => 2093, gain: env.decay(0.2, 1.5) });
    s.wave(0.75, 0.4, { freq: () => 3136, gain: env.decay(0.1, 1.5) });
    s.whoosh(0.75, 0.2, { from: 3000, to: 9000, gain: 0.22 });
    s.thud(0.95, 0.5, 0.4);
    return s;
  },

  /** MistBall.play (blue sky fades in 0-0.3 s, a glassy mist ball floats over 0.3-0.75 s, bursts on the target at 0.75 s, mist billows 0.75-1.6 s, sky fades to 1.9 s): a soft breeze, a hazy warbling float, a soft burst and a long misty hiss. */
  mistball: () => {
    const s = new MoveSfx(1.95, 0x3b0b);
    s.noise(0.0, 1.9, { clock: () => 1800, gain: env.swell(0.06) });
    s.wave(0.3, 0.45, { freq: (u) => 330 * (1 + 0.06 * Math.sin(2 * Math.PI * 7 * u)) * (1 + 0.4 * u), gain: env.ramp(0.14, 0.3) });
    s.noise(0.75, 0.85, { clock: (u) => 5000 - 3500 * u, gain: env.attackDecay(0.35, 0.05) });
    s.thud(0.75, 0.4, 0.4);
    s.chord(0.8, 0.7, [72, 76, 79], { rate: 0.04, gain: 0.08 });
    return s;
  },

  /** PowerSplit.play (dim + brown haze 0-0.3 s, orange orbs well up 0.3-0.7 s, both flash orange at 0.7 s, aura with dark wisps to 1.3 s, clears to 1.65 s): two warm tones meet and settle on one pitch. */
  powersplit: () => {
    const s = new MoveSfx(1.65, 0x95b1);
    s.wave(0.3, 0.4, { freq: (u) => (u < 0.6 ? 330 + 110 * (u / 0.6) : 440) * (1 + 0.03 * Math.sin(2 * Math.PI * 12 * u)), gain: env.swell(0.3) });
    s.wave(0.3, 0.4, { freq: (u) => (u < 0.6 ? 660 - 220 * (u / 0.6) : 440) * (1 + 0.03 * Math.sin(2 * Math.PI * 9 * u)), gain: env.swell(0.25) });
    s.pulse(0.7, 0.5, { freq: () => 880, gain: env.decay(0.14, 1.5), duty: 0.25 });
    s.sparkle(0.7, 0.5, 5, { lo: 3000, hi: 5500, gain: 0.1 });
    return s;
  },

  /** SkillSwap.play with the POWER style (orange orbs cross 0.05-0.8 s, both Pokémon flash 0.8-1.05 s): two warm tones glide past each other and land with a chime. */
  powerswap: () => {
    const s = new MoveSfx(1.2, 0x95a9);
    s.wave(0.05, 0.75, { freq: (u) => (360 + 480 * u) * (1 + 0.03 * Math.sin(2 * Math.PI * 8 * u)), gain: env.swell(0.28) });
    s.wave(0.05, 0.75, { freq: (u) => (720 - 480 * u) * (1 + 0.03 * Math.sin(2 * Math.PI * 7 * u + 2)), gain: env.swell(0.22) });
    s.arpeggio(0.8, [79, 76], 0.08, { gain: 0.16, voice: 'wave', hold: 0.14 });
    s.sparkle(0.84, 0.25, 4, { gain: 0.1 });
    return s;
  },

  /** PowerTrick.play (pink/green ring spins in and tightens 0-0.8 s, white flare on the user 0.82 s, orange stat sparkles 1.2-2.0 s): a spinning psychic whir, a flip-over flash, then a stat-up chime. */
  powertrick: () => {
    const s = new MoveSfx(2.1, 0x9571);
    s.wave(0.0, 0.8, { freq: (u) => (240 + 420 * u) * (1 + 0.05 * Math.sin(2 * Math.PI * 11 * u)), gain: env.swell(0.3) });
    s.pulse(0.0, 0.8, { freq: (u) => 480 + 840 * u, gain: env.swell(0.1), duty: 0.125 });
    s.pulse(0.82, 0.1, { freq: () => 1400, gain: env.decay(0.22, 1.5), duty: 0.25 });
    s.statUp(1.2, 0.26);
    s.sparkle(1.25, 0.6, 6, { lo: 2000, hi: 4000, gain: 0.12 });
    return s;
  },

  /** PsychicAttackMoveAnimations.playPsybeam (rings pour out 0-1.0 s, first ring hits at 0.35 s, target purple and trembling to ~1.2 s): a wobbling rainbow ray that keeps buzzing on the target. */
  psybeam: () => {
    const s = new MoveSfx(1.4, 0x9b3a);
    s.pulse(0.0, 1.0, { freq: (u) => (500 + 500 * Math.min(u * 3, 1)) * (1 + 0.1 * Math.sin(2 * Math.PI * 16 * u)), gain: env.attackDecay(0.2, 0.3), duty: 0.25 });
    s.wave(0.0, 1.0, { freq: (u) => (750 + 600 * Math.min(u * 3, 1)) * (1 + 0.08 * Math.sin(2 * Math.PI * 12 * u)), gain: env.swell(0.22) });
    s.noise(0.35, 0.12, { clock: (u) => 8000 - 5000 * u, gain: env.attackDecay(0.3, 0.05) });
    s.wave(0.35, 0.85, { freq: (u) => 600 * (1 + 0.1 * Math.sin(2 * Math.PI * 14 * u)) * Math.pow(0.6, u), gain: env.decay(0.22, 1.2) });
    return s;
  },

  /**
   * PsychicAttackMoveAnimations.playPsychic: the scene dims (0-0.3 s), the wave
   * pattern fades in (0.3-0.6 s), the target warps for 1.1 s with four
   * flashes (0.6 / 0.86 / 1.12 / 1.38 s), the dim fades (1.7-2.08 s).
   * A rising, warbling psychic tone that pulses with each flash.
   */
  psychic: () => {
    const s = new MoveSfx(2.15, 0x95c1);
    s.wave(0.0, 0.6, { freq: (u) => 220 + 220 * u, gain: env.ramp(0.05, 0.25) });
    s.wave(0.6, 1.1, { freq: (u) => 440 * (1 + 0.12 * Math.sin(2 * Math.PI * 9 * u)), gain: (u) => 0.28 * Math.min(1, (1 - u) * 6 + 0.3) });
    s.pulse(0.3, 1.4, { freq: (u) => 660 * (1 + 0.08 * Math.sin(2 * Math.PI * 12 * u)), gain: (u) => 0.12 * Math.sin(Math.PI * u), duty: 0.125 });
    for (const at of [0.6, 0.86, 1.12, 1.38]) {
      s.wave(at, 0.2, { freq: (u) => 1320 * Math.pow(0.6, u), gain: env.decay(0.22, 1.5) });
      s.noise(at, 0.08, { clock: () => 3000, gain: env.decay(0.12, 1) });
    }
    s.wave(1.7, 0.4, { freq: (u) => 440 * Math.pow(0.5, u), gain: env.decay(0.18, 1.5) });
    return s;
  },

  /**
   * PsychicAttackMoveAnimations.playPsychoBoost: magenta glow swells with sparks
   * (0-0.9 s), turns white-hot (0.9-1.3 s), white swirls spin out as the
   * scene goes black (1.3-2.0 s), a pink bubble grows on the target
   * (2.0-2.3 s), red ray burst with popping rings (2.3-3.2 s, shakes at
   * 2.3 / 2.55 / 2.8 s), black and back (3.2-3.8 s), stat-down (3.5 s).
   */
  psychoboost: () => {
    const s = new MoveSfx(4.2, 0x9b05);
    s.wave(0.0, 1.3, { freq: (u) => (250 + 900 * u) * (1 + 0.08 * Math.sin(2 * Math.PI * 12 * u)), gain: env.ramp(0.06, 0.26) });
    s.pulse(0.0, 1.3, { freq: (u) => 120 + 380 * u, gain: env.ramp(0.03, 0.14), duty: 0.5 });
    s.sparkle(0.15, 1.0, 10, { lo: 4500, hi: 8000, gain: 0.1 });
    s.chord(0.9, 0.45, [84, 88, 91], { rate: 0.03, gain: 0.14 });
    s.whoosh(1.3, 0.7, { from: 6000, to: 900, gain: 0.25 });
    s.wave(2.0, 0.3, { freq: env.ramp(500, 1200), gain: env.swell(0.15) });
    s.thud(2.3, 0.8, 0.9);
    s.noise(2.3, 0.35, { clock: (u) => 10000 - 7000 * u, gain: env.attackDecay(0.35, 0.03) });
    s.chord(2.32, 0.85, [76, 83, 88], { rate: 0.035, gain: 0.2, vibrato: 0.02 });
    s.rumble(2.35, 0.85, { from: 500, to: 150, gain: 0.25 });
    for (const at of [2.55, 2.8]) s.thud(at, 0.35, 0.5);
    s.statDown(3.5);
    return s;
  },

  /** Custom (purple swirl 0-0.5 s, blade forms 0.3-0.5 s, flies 0.5-0.8 s, cuts at 0.8 s, arc fades to 1.15 s): a warbling psychic swirl, a whirring blade flight and a keen slice. */
  psychocut: () => {
    const s = new MoveSfx(1.3, 0x9c07);
    s.wave(0.0, 0.5, { freq: (u) => 500 * (1 + 0.15 * Math.sin(2 * Math.PI * 10 * u)) * (1 + 0.4 * u), gain: env.swell(0.2) });
    s.wave(0.3, 0.2, { freq: env.ramp(900, 1400), gain: env.swell(0.16) });
    s.whoosh(0.5, 0.3, { from: 3000, to: 11000, gain: 0.25 });
    s.slash(0.8, 0.6);
    s.wave(0.82, 0.3, { freq: (u) => 1400 * Math.pow(0.6, u), gain: env.decay(0.18, 1.5) });
    return s;
  },

  /** PsychoShift.play (pink orb swells on the target 0-0.6 s, arcs to the user 0.6-1.0 s, violet burst + sparkles on the user 1.0-1.5 s): a swelling ailment tone that flies over and lands with a violet pop. */
  psychoshift: () => {
    const s = new MoveSfx(1.6, 0x95f7);
    s.wave(0.0, 0.6, { freq: (u) => (520 + 380 * u) * (1 + 0.08 * Math.sin(2 * Math.PI * 7 * u)), gain: env.swell(0.3) });
    s.whoosh(0.6, 0.4, { from: 2600, to: 900, gain: 0.22 });
    s.pulse(1.0, 0.12, { freq: (u) => 900 - 500 * u, gain: env.decay(0.26, 1.5), duty: 0.25 });
    s.thud(1.0, 0.4, 0.4);
    s.sparkle(1.06, 0.4, 6, { lo: 1800, hi: 3800, gain: 0.13 });
    return s;
  },

  /** Custom (orbs circle the target and close in 0-0.9 s, hit 0.9 s, blue squares flicker up 0.9-1.5 s): a wavering psychic whirl, then crackling psychic blocks. */
  psyshock: () => {
    const s = new MoveSfx(1.6, 0x95b0);
    s.wave(0.0, 0.9, { freq: (u) => (500 + 600 * u) * (1 + 0.08 * Math.sin(2 * Math.PI * 9 * u)), gain: env.swell(0.22) });
    for (const at of [0.9, 1.0, 1.1]) {
      s.noise(at, 0.06, { clock: () => 6000, gain: env.decay(0.4, 1), short: true });
      s.pulse(at, 0.08, { freq: (u) => 900 * Math.pow(0.5, u), gain: env.decay(0.3, 1.5), duty: 0.5 });
    }
    s.wave(1.1, 0.35, { freq: (u) => 660 * Math.pow(0.6, u), gain: env.decay(0.15, 1.5) });
    return s;
  },

  /** Custom (crimson ripples 0-0.7 s, black 0.5 s, magenta orbs gather 0.75-1.45 s, hit 1.45 s with bursting stars, squares flicker to 2.2 s, clears to ~2.5 s): a deep throbbing build-up that crashes into a strong psychic blast. */
  psystrike: () => {
    const s = new MoveSfx(2.6, 0x9571);
    s.wave(0.0, 0.7, { freq: (u) => 180 * (1 + 0.1 * Math.sin(2 * Math.PI * 7 * u)), gain: env.swell(0.22) });
    s.wave(0.75, 0.7, { freq: (u) => (200 + 700 * u) * (1 + 0.1 * Math.sin(2 * Math.PI * 7 * u)), gain: env.ramp(0.08, 0.28) });
    s.pulse(0.75, 0.7, { freq: (u) => (400 + 1000 * u) * (1 + 0.06 * Math.sin(2 * Math.PI * 11 * u)), gain: env.swell(0.12), duty: 0.125 });
    s.thud(1.45, 0.5, 0.8);
    s.noise(1.45, 0.25, { clock: (u) => 7000 - 4000 * u, gain: env.attackDecay(0.28, 0.04) });
    s.sparkle(1.5, 0.4, 5, { lo: 2500, hi: 5000, gain: 0.12 });
    s.wave(1.5, 0.9, { freq: (u) => 330 * (1 + 0.1 * Math.sin(2 * Math.PI * 6 * u)) * Math.pow(0.7, u), gain: env.decay(0.22, 1.2) });
    return s;
  },

  /** PsychicAttackMoveAnimations.playPsywave (glow 0-0.3 s, wavy ribbon 0.15-1.0 s, hits at 0.6 s, rings ripple at 0.6 / 0.77 / 0.94 s to ~1.4 s): wavering energy with an unsteady pitch, then pulsing ripples. */
  psywave: () => {
    const s = new MoveSfx(1.6, 0x95a3);
    s.wave(0.0, 0.6, { freq: (u) => 600 * (1 + 0.25 * Math.sin(2 * Math.PI * 4 * u)), gain: env.swell(0.28) });
    s.pulse(0.15, 0.45, { freq: (u) => 900 * (1 + 0.2 * Math.sin(2 * Math.PI * 4 * u + 1.5)), gain: env.swell(0.12), duty: 0.25 });
    s.noise(0.6, 0.1, { clock: () => 4500, gain: env.decay(0.28, 1) });
    for (const at of [0.6, 0.77, 0.94]) {
      s.wave(at, 0.4, { freq: (u) => 520 * (1 + 0.15 * Math.sin(2 * Math.PI * 4 * u)) * Math.pow(0.6, u), gain: env.decay(0.22, 1.5) });
    }
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playScreen (Reflect): a violet panel pops up
   * (0-0.25 s) and stays for 1.7 s, a sheen sweeps it (0.28-0.98 s) while
   * sparkles twinkle (0.2-1.7 s). A hard, glassy panel tone.
   */
  reflect: () => {
    const s = new MoveSfx(1.8, 0x7ef1);
    s.pulse(0.02, 0.2, { freq: (u) => 600 + 1200 * u, gain: env.attackDecay(0.22, 0.4), duty: 0.25 });
    s.chord(0.15, 1.5, [79, 86, 91], { rate: 0.035, gain: 0.2, voice: 'pulse', vibrato: 0.004 });
    s.whoosh(0.28, 0.7, { from: 5000, to: 11000, gain: 0.14 });
    s.sparkle(0.2, 1.4, 10, { lo: 3000, hi: 5500, gain: 0.12 });
    return s;
  },

  /** PsychicStatusMoveAnimations.playRest: sleep bubble breathes twice (peaks 0.34 / 1.1 s, pops 1.7 s) while 4 Zs float up (0–1.94 s), then heal sparkles (1.94–3.04 s). A drowsy lullaby with snoring breaths and a soft healing glitter. */
  rest: () => {
    const s = new MoveSfx(3.2, 0x7e57);
    for (const [at, d] of [[0.0, 0.68], [0.68, 0.77]]) {
      s.noise(at, d, { clock: (u) => 500 + 900 * Math.sin(Math.PI * u), gain: (u) => 0.16 * Math.sin(Math.PI * u) });
      s.wave(at, d, { freq: (u) => 150 + 60 * Math.sin(Math.PI * u), gain: (u) => 0.22 * Math.sin(Math.PI * u) });
    }
    s.arpeggio(0.05, [79, 76, 72, 67], 0.28, { gain: 0.2, voice: 'wave', hold: 0.4 });
    s.pulse(1.7, 0.06, { freq: (u) => 1400 * (1 + u), gain: env.decay(0.25, 1), duty: 0.25 });
    s.arpeggio(1.95, [72, 76, 79, 84, 88], 0.09, { gain: 0.2, voice: 'wave', hold: 0.18 });
    s.sparkle(2.0, 0.9, 10, { lo: 2500, hi: 5000, gain: 0.14 });
    s.wave(2.3, 0.75, { freq: () => 1047, gain: env.decay(0.12, 1.5) });
    return s;
  },

  /** RolePlay.play (dark 0-0.25 s, target lights up white at 0.25 / 0.57 s, motes stream to the user 0.5-0.95 s, user turns white 0.95-1.25 s, scene clears to 1.45 s): a low hum, two shimmering tones, a gliding twinkle, then the same phrase copied higher. */
  roleplay: () => {
    const s = new MoveSfx(1.65, 0x901e);
    const note = (n) => 440 * Math.pow(2, (n - 69) / 12);
    s.pulse(0.0, 1.4, { freq: (u) => 220 * (1 + 0.04 * Math.sin(2 * Math.PI * 5 * u)), gain: env.swell(0.08), duty: 0.25 });
    [76, 79].forEach((n, i) => s.wave(0.25 + i * 0.32, 0.22, { freq: (u) => note(n) * (1 + 0.03 * Math.sin(2 * Math.PI * 8 * u)), gain: env.decay(0.24, 1) }));
    s.wave(0.5, 0.45, { freq: (u) => 900 - 400 * u, gain: env.swell(0.1) });
    s.sparkle(0.5, 0.45, 5, { gain: 0.1 });
    [76, 79].forEach((n, i) => s.wave(0.95 + i * 0.13, 0.2, { freq: (u) => note(n) * 1.5 * (1 + 0.03 * Math.sin(2 * Math.PI * 8 * u)), gain: env.decay(0.22, 1) }));
    return s;
  },

  /** SkillSwap.play (orbs cross between user and target 0.05-0.8 s, both flash yellow 0.8-1.1 s): two warbling tones swap places - one rises while the other falls - then a bright two-note chime. */
  skillswap: () => {
    const s = new MoveSfx(1.3, 0x5c55);
    s.wave(0.05, 0.75, { freq: (u) => (400 + 500 * u) * (1 + 0.03 * Math.sin(2 * Math.PI * 7 * u)), gain: env.swell(0.26) });
    s.pulse(0.05, 0.75, { freq: (u) => (900 - 500 * u) * (1 + 0.03 * Math.sin(2 * Math.PI * 7 * u + 2)), gain: env.swell(0.1), duty: 0.25 });
    s.arpeggio(0.8, [79, 84], 0.07, { gain: 0.18, voice: 'wave', hold: 0.14 });
    s.sparkle(0.82, 0.25, 4, { gain: 0.1 });
    return s;
  },

  /** StoredPower.play (user glows magenta 0-0.5 s, orb swells 0.5-0.8 s, burst of orbs hits the target at 0.8 s, sparks to 1.5 s): pent-up power swells as a warbling orb, then bursts. */
  storedpower: () => {
    const s = new MoveSfx(1.5, 0x5704);
    s.wave(0.0, 0.8, { freq: (u) => (400 + 600 * u) * (1 + 0.05 * Math.sin(2 * Math.PI * 12 * u)), gain: env.swell(0.25) });
    s.pulse(0.0, 0.8, { freq: (u) => 800 + 1200 * u, gain: env.swell(0.08), duty: 0.125 });
    s.noise(0.8, 0.2, { clock: env.ramp(9000, 3000), gain: env.attackDecay(0.35, 0.05) });
    s.wave(0.8, 0.35, { freq: (u) => 1000 * Math.pow(0.5, u), gain: env.decay(0.25, 1.5) });
    s.sparkle(0.85, 0.4, 6, { gain: 0.12 });
    return s;
  },

  /** Custom (dark 0-0.3 s, rainbow ground ripples with yellow sparks 0.3-1.35 s, hit 1.0 s, white rings pulse and small rings drift up 1.0-1.9 s, clears to ~2.15 s): eerie synchronised shockwaves pulse outward, then ring round the target. */
  synchronoise: () => {
    const s = new MoveSfx(2.2, 0x5c40);
    // One pulse per ripple ring: three colours 0.09 s apart, a second round 0.26 s later.
    for (const at of [0.3, 0.39, 0.48, 0.56, 0.65, 0.74]) {
      s.wave(at, 0.2, { freq: (u) => 700 * (1 + 0.3 * u), gain: env.attackDecay(0.24, 0.15) });
      s.wave(at, 0.2, { freq: (u) => 707 * (1 + 0.3 * u), gain: env.attackDecay(0.17, 0.15) });
    }
    s.noise(0.3, 1.0, { clock: (u) => 3000 + 2000 * Math.sin(2 * Math.PI * 6 * u), gain: env.swell(0.18) });
    s.sparkle(0.35, 0.6, 6, { lo: 3500, hi: 6000, gain: 0.08 });
    s.thud(1.0, 0.35, 0.4);
    for (const at of [1.0, 1.06, 1.12, 1.18]) s.wave(at, 0.25, { freq: () => 1046, gain: env.decay(0.1, 1.5) });
    s.sparkle(1.2, 0.5, 5, { lo: 2500, hi: 4500, gain: 0.07 });
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playKinesis: the spoon appears (0-0.25 s) and wobbles while a ring
   * pulses (0.25-0.85 s), its bowl bends (0.8-1.05 s), fades by 1.25 s, then the target's blue
   * stat drop (1.25-2.15 s). A wavering hum, a bending creak, the stat-down jingle.
   */
  kinesis: () => {
    const s = new MoveSfx(2.4, 0x4135);
    s.wave(0.05, 0.75, { freq: (u) => 600 * (1 - 0.3 * Math.sin(2 * Math.PI * 2 * u)), gain: env.swell(0.26) });
    s.wave(0.8, 0.25, { freq: (u) => 640 * (1 - 0.45 * u), gain: env.attackDecay(0.26, 0.2) });
    s.pulse(1.02, 0.15, { freq: () => 1760, gain: env.decay(0.15, 1.5), duty: 0.25 });
    s.statDown(1.25);
    return s;
  },

  /** Telekinesis.play (psychic swirl wraps the target at 0.5 s, it floats up 0.5-1.5 s with twirling rings and sparkles, drops back to 1.8 s): a warbling tone that floats upward. */
  telekinesis: () => {
    const s = new MoveSfx(1.8, 0x7e1e);
    s.wave(0.2, 1.3, { freq: (u) => 330 * Math.pow(2, u) * (1 + 0.05 * Math.sin(2 * Math.PI * 7 * u)), gain: env.swell(0.26) });
    s.pulse(0.2, 1.3, { freq: (u) => 495 * Math.pow(2, u) * (1 + 0.05 * Math.sin(2 * Math.PI * 7 * u + 1)), gain: env.swell(0.1), duty: 0.125 });
    s.sparkle(0.5, 0.8, 6, { lo: 2500, hi: 4500, gain: 0.1 });
    return s;
  },

  /** Custom (dark 0-0.25 s, user narrows to a streak 0.25-0.5 s with sparkles 0.4-0.75 s, shoots up 0.55-0.8 s, drops back in 1.1-1.4 s, dark lifts 1.4-1.65 s): a shimmering rise, a zip away, a soft return. */
  teleport: () => {
    const s = new MoveSfx(1.7, 0x7e1f);
    s.chord(0.1, 0.65, [72, 79, 84], { rate: 0.025, gain: 0.14, vibrato: 0.01 });
    s.sparkle(0.4, 0.35, 4, { lo: 3500, hi: 6000, gain: 0.12 });
    s.wave(0.55, 0.25, { freq: (u) => 440 * Math.pow(8, u), gain: env.attackDecay(0.22, 0.3) });
    s.noise(0.55, 0.25, { clock: env.ramp(3000, 12000), gain: env.decay(0.1, 1) });
    s.wave(1.1, 0.3, { freq: (u) => 1400 * Math.pow(0.4, u), gain: env.decay(0.16, 1) });
    return s;
  },

  /**
   * PsychicStatusMoveAnimations.playTrick: the scene dims (0-0.3 s), two bags
   * pop up (0.3 s) and swap places three times round an oval (0.45-2.05 s,
   * one swap per ~0.53 s), settle and fade (2.25-2.6 s).
   * A sly crossing warble per swap and a pop at the end.
   */
  trick: () => {
    const s = new MoveSfx(2.9, 0x7c1c);
    s.noise(0.0, 0.3, { clock: () => 500, gain: env.swell(0.06) });
    for (const at of [0.3, 0.33]) s.pulse(at, 0.06, { freq: () => 1175, gain: env.decay(0.14, 1.5), duty: 0.25 });
    for (let k = 0; k < 3; k++) {
      const at = 0.45 + k * 0.53;
      s.wave(at, 0.53, { freq: (u) => (k % 2 ? 880 * Math.pow(0.5, u) : 440 * Math.pow(2, u)) * (1 + 0.03 * Math.sin(2 * Math.PI * 10 * u)), gain: env.swell(0.17) });
      s.wave(at, 0.53, { freq: (u) => (k % 2 ? 440 * Math.pow(2, u) : 880 * Math.pow(0.5, u)) * (1 + 0.03 * Math.sin(2 * Math.PI * 10 * u)), gain: env.swell(0.14) });
    }
    s.pulse(2.1, 0.05, { freq: () => 1568, gain: env.decay(0.2, 1), duty: 0.25 });
    s.pulse(2.17, 0.1, { freq: () => 2093, gain: env.decay(0.2, 1.5), duty: 0.25 });
    s.sparkle(2.15, 0.35, 4, { gain: 0.12 });
    return s;
  },

  /** Custom (white flash 0-0.3 s, grid room 0.15-0.45 s, drift and pulse 0.45-1.25 s, flicker out 1.25-1.8 s): a bright shimmer, a twisting warble, a stuttering low hum. */
  trickroom: () => {
    const s = new MoveSfx(2.0, 0x7c00);
    s.noise(0.0, 0.3, { clock: env.ramp(9000, 4000), gain: env.decay(0.2, 2), short: true });
    s.sparkle(0.0, 0.3, 5, { lo: 3000, hi: 6000, gain: 0.12 });
    s.wave(0.15, 1.1, { freq: (u) => (u < 0.5 ? 300 + 600 * u * 2 : 900 - 600 * (u - 0.5) * 2) * (1 + 0.04 * Math.sin(2 * Math.PI * 12 * u)), gain: env.swell(0.25) });
    s.pulse(0.15, 1.1, { freq: (u) => (u < 0.5 ? 900 - 600 * u * 2 : 300 + 600 * (u - 0.5) * 2), gain: env.swell(0.09), duty: 0.125 });
    for (const at of [1.25, 1.36, 1.47]) s.pulse(at, 0.06, { freq: () => 220, gain: env.decay(0.16, 1.5), duty: 0.25 });
    s.pulse(1.58, 0.3, { freq: () => 220, gain: env.decay(0.16, 1.5), duty: 0.25 });
    s.pulse(1.58, 0.3, { freq: () => 233, gain: env.decay(0.12, 1.5), duty: 0.25 });
    return s;
  },

  /** WonderRoom.play (blue wash 0-0.25 s, wavy grid room warps in 0.25-0.6 s, swells and ripples 0.6-1.4 s, collapses 1.4-1.8 s): space bends into a strange room - a warbling, twisting hum. */
  wonderroom: () => {
    const s = new MoveSfx(1.8, 0x3f50);
    s.wave(0.25, 1.15, { freq: (u) => 330 * (1 + 0.1 * Math.sin(2 * Math.PI * 4 * u)), gain: env.swell(0.3) });
    s.wave(0.25, 1.15, { freq: (u) => 494 * (1 - 0.1 * Math.sin(2 * Math.PI * 4 * u)), gain: env.swell(0.16) });
    s.pulse(0.25, 1.15, { freq: (u) => 165 * (1 + 0.04 * Math.sin(2 * Math.PI * 9 * u)), gain: env.swell(0.12), duty: 0.25 });
    s.arpeggio(1.4, [76, 72], 0.08, { gain: 0.15, voice: 'wave', hold: 0.18 });
    return s;
  },

  /** Custom (dim 0-0.25 s, energy gathers 0.25-0.8 s, ram 0.8 s, hit 0.95 s, sparkles to ~1.75 s, clear to 2.05 s): a rising psychic warble, a ringing head-butt, a sparkly scatter. */
  zenheadbutt: () => {
    const s = new MoveSfx(2.15, 0x2e4b);
    s.wave(0.25, 0.55, { freq: (u) => (400 + 500 * u) * (1 + 0.06 * Math.sin(2 * Math.PI * 8 * u)), gain: env.ramp(0.08, 0.3) });
    s.sparkle(0.25, 0.5, 5, { lo: 2500, hi: 4500, gain: 0.08 });
    s.whoosh(0.8, 0.15, { from: 1500, to: 6000, gain: 0.25 });
    s.thud(0.95, 0.6, 0.6);
    s.wave(0.95, 0.35, { freq: (u) => 900 * Math.pow(0.6, u), gain: env.decay(0.25, 1.5) });
    s.sparkle(1.05, 0.7, 8, { lo: 2500, hi: 5000, gain: 0.1 });
    return s;
  },
};
