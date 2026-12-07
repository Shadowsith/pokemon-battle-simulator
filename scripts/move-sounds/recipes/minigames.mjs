import { MoveSfx } from '../move-sfx.mjs';
import { env } from '../track.mjs';

/**
 * Minigame sounds (docs/minigames-concept.md, section 4), rendered as
 * `mg_<id>` into assets/sounds/misc/free/ and played by
 * `AudioService.playMinigameSfx(id)`. Original GBA-style gestures, no samples.
 */
/** One short cue blip at `freq` (used for the four direction tones). */
function cueTone(freq, seed) {
  const s = new MoveSfx(0.22, seed);
  s.pulse(0, 0.16, { freq: () => freq, gain: env.decay(0.26, 1.4), duty: 0.5 });
  return s;
}

export const MINIGAMES = {
  /** Countdown beep (3, 2, 1). */
  mg_count: () => {
    const s = new MoveSfx(0.25, 0x3c01);
    s.pulse(0, 0.16, { freq: () => 880, gain: env.decay(0.45, 1.2), duty: 0.5 });
    return s;
  },

  /** "Los!": higher, longer beep with a bright chord tail. */
  mg_go: () => {
    const s = new MoveSfx(0.7, 0x3c02);
    s.pulse(0, 0.32, { freq: () => 1760, gain: env.decay(0.45, 0.8), duty: 0.5 });
    s.chord(0.05, 0.55, [84, 88, 91, 96], { rate: 0.03, gain: 0.2, voice: 'pulse' });
    return s;
  },

  /** A rock starts to tumble down: a falling whistle with a little grit. */
  mg_rock_fall: () => {
    const s = new MoveSfx(0.6, 0x3c03);
    s.pulse(0, 0.55, { freq: (u) => 1400 * Math.pow(0.45, u), gain: (u) => 0.16 * Math.min(1, u * 6) * (1 - 0.5 * u), duty: 0.125 });
    s.noise(0, 0.5, { clock: (u) => 3000 - 1500 * u, gain: (u) => 0.06 * Math.sin(Math.PI * u) });
    return s;
  },

  /** Rock bounces off a hardened shell: metallic clonk. */
  mg_block: () => {
    const s = new MoveSfx(0.4, 0x3c04);
    s.noise(0, 0.04, { clock: () => 14000, gain: env.decay(0.4, 1), short: true });
    s.pulse(0, 0.25, { freq: () => 620, gain: env.decay(0.35, 2.5), duty: 0.25 });
    s.pulse(0, 0.2, { freq: () => 1487, gain: env.decay(0.2, 3), duty: 0.125 });
    return s;
  },

  /** Perfect brace: the clonk plus a rising sparkle jingle. */
  mg_perfect: () => {
    const s = new MoveSfx(0.7, 0x3c05);
    s.noise(0, 0.04, { clock: () => 15000, gain: env.decay(0.4, 1), short: true });
    s.pulse(0, 0.22, { freq: () => 700, gain: env.decay(0.3, 2.5), duty: 0.25 });
    s.arpeggio(0.06, [84, 88, 91, 96], 0.05, { gain: 0.24, duty: 0.25 });
    s.sparkle(0.1, 0.45, 6, { lo: 3500, hi: 6500, gain: 0.12 });
    return s;
  },

  /** Rock hits a soft Pokémon: dull thud and a small falling squeak. */
  mg_hit: () => {
    const s = new MoveSfx(0.5, 0x3c06);
    s.thud(0, 0.6, 0.8);
    s.pulse(0.08, 0.2, { freq: (u) => 900 * Math.pow(0.5, u), gain: env.decay(0.18, 1.5), duty: 0.5 });
    return s;
  },

  /** Härte-Leiste empty: a tired descending "bwoop". */
  mg_exhausted: () => {
    const s = new MoveSfx(0.6, 0x3c07);
    s.wave(0, 0.5, { freq: (u) => 520 * Math.pow(0.4, u), gain: env.decay(0.35, 1) });
    return s;
  },

  /** A lamp of the tower lights up: short soft blip. */
  mg_lamp: () => {
    const s = new MoveSfx(0.12, 0x3c08);
    s.pulse(0, 0.07, { freq: () => 1320, gain: env.decay(0.22, 1.5), duty: 0.25 });
    return s;
  },

  /** Top lamp reached: electric zap plus a bright ding. */
  mg_top_lamp: () => {
    const s = new MoveSfx(0.6, 0x3c09);
    s.noise(0, 0.15, { clock: (u) => 8000 + 6000 * Math.sin(40 * u), gain: env.attackDecay(0.25, 0.1) });
    s.pulse(0.02, 0.4, { freq: () => 2093, gain: env.decay(0.3, 1.2), duty: 0.5 });
    s.sparkle(0.02, 0.3, 5, { lo: 3000, hi: 6000, gain: 0.12 });
    return s;
  },

  /** Round over: two-tone referee whistle. */
  mg_whistle: () => {
    const s = new MoveSfx(0.8, 0x3c0a);
    const trill = (u) => 1 + 0.03 * Math.sin(2 * Math.PI * 28 * u);
    s.pulse(0, 0.22, { freq: (u) => 2400 * trill(u), gain: (u) => 0.3 * Math.min(1, u * 10), duty: 0.5 });
    s.pulse(0.26, 0.45, { freq: (u) => 2400 * trill(u), gain: env.decay(0.3, 0.8), duty: 0.5 });
    return s;
  },

  /** A snore hit (tap in the centre window): a soft breathy rumble with a wobble. */
  mg_snore: () => {
    const s = new MoveSfx(0.7, 0x3c0c);
    const wob = (u) => 1 + 0.25 * Math.sin(2 * Math.PI * 5 * u);
    s.noise(0, 0.6, { clock: (u) => 700 * wob(u), gain: (u) => 0.12 * Math.sin(Math.PI * u) });
    s.wave(0, 0.6, { freq: (u) => 130 * wob(u), gain: (u) => 0.2 * Math.sin(Math.PI * u) * (1 - 0.3 * u) });
    return s;
  },

  /** A Pokémon falls asleep: two soft descending lullaby blips. */
  mg_sleep: () => {
    const s = new MoveSfx(0.6, 0x3c0d);
    s.pulse(0, 0.18, { freq: () => 660, gain: env.decay(0.25, 1.2), duty: 0.5 });
    s.pulse(0.2, 0.32, { freq: (u) => 520 * Math.pow(0.75, u), gain: env.decay(0.28, 1), duty: 0.5 });
    return s;
  },

  /** A sleeping Pokémon wakes up (mashing worked): a rising chirp with sparkle. */
  mg_wake: () => {
    const s = new MoveSfx(0.45, 0x3c0e);
    s.pulse(0, 0.28, { freq: (u) => 400 * Math.pow(2.4, u), gain: env.decay(0.22, 1.4), duty: 0.5 });
    s.sparkle(0.06, 0.22, 4, { lo: 2500, hi: 5000, gain: 0.1 });
    return s;
  },

  /** A log slides past the lane: a soft rising whoosh. */
  mg_slide: () => {
    const s = new MoveSfx(0.5, 0x3c0f);
    s.noise(0, 0.45, { clock: (u) => 2500 + 3500 * u, gain: (u) => 0.09 * Math.sin(Math.PI * u) });
    return s;
  },

  /** A chop at the mark: sharp whoosh plus a woody knock. */
  mg_slash: () => {
    const s = new MoveSfx(0.4, 0x3c10);
    s.noise(0, 0.16, { clock: (u) => 12000 - 8000 * u, gain: env.attackDecay(0.28, 0.03) });
    s.pulse(0.02, 0.14, { freq: (u) => 340 - 120 * u, gain: env.decay(0.24, 1.6), duty: 0.25 });
    return s;
  },

  /** Sequence cue tones for "Nachmacher", one pitch per direction symbol. */
  mg_cue0: () => cueTone(660, 0x3c11),
  mg_cue1: () => cueTone(880, 0x3c12),
  mg_cue2: () => cueTone(990, 0x3c13),
  mg_cue3: () => cueTone(1320, 0x3c14),

  /** A cover lifts: a soft metallic clink rising. */
  mg_lift: () => {
    const s = new MoveSfx(0.35, 0x3c15);
    s.noise(0, 0.08, { clock: () => 9000, gain: env.attackDecay(0.2, 0.02), short: true });
    s.pulse(0.02, 0.22, { freq: (u) => 900 + 700 * u, gain: env.decay(0.16, 1.6), duty: 0.25 });
    return s;
  },

  /** A berry is grabbed: a happy little munch. */
  mg_grab: () => {
    const s = new MoveSfx(0.35, 0x3c16);
    s.pulse(0, 0.08, { freq: () => 520, gain: env.decay(0.25, 1.5), duty: 0.5 });
    s.pulse(0.1, 0.1, { freq: () => 780, gain: env.decay(0.25, 1.5), duty: 0.5 });
    s.sparkle(0.12, 0.18, 3, { lo: 2800, hi: 4500, gain: 0.09 });
    return s;
  },

  /** Grabbing the decoy: an electric zap. */
  mg_zap: () => {
    const s = new MoveSfx(0.45, 0x3c17);
    s.noise(0, 0.2, { clock: (u) => 9000 + 7000 * Math.sin(50 * u), gain: env.attackDecay(0.3, 0.08) });
    s.pulse(0, 0.3, { freq: (u) => 1800 * Math.pow(0.25, u), gain: env.decay(0.22, 1.8), duty: 0.125 });
    return s;
  },

  /** A parade member marches in: a soft two-beat drum step. */
  mg_march: () => {
    const s = new MoveSfx(0.4, 0x3c18);
    s.thud(0, 0.25, 0.5);
    s.noise(0.14, 0.05, { clock: () => 7000, gain: env.attackDecay(0.2, 0.02), short: true });
    s.pulse(0.16, 0.12, { freq: () => 240, gain: env.decay(0.22, 1.5), duty: 0.25 });
    return s;
  },

  /** Podium: a short original victory phrase. */
  mg_fanfare: () => {
    const s = new MoveSfx(1.6, 0x3c0b);
    s.arpeggio(0, [72, 76, 79], 0.11, { gain: 0.3, duty: 0.5 });
    s.arpeggio(0.36, [84], 0.6, { gain: 0.32, duty: 0.5, hold: 0.6 });
    s.chord(0.36, 1.1, [72, 76, 79, 84], { rate: 0.035, gain: 0.18, voice: 'wave' });
    s.arpeggio(0.36, [48], 0.8, { gain: 0.25, duty: 0.5, voice: 'wave', hold: 0.8 });
    return s;
  },
};
