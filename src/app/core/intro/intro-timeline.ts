/**
 * The opening intro's clock and data (see .omc/plans/opening-intro.md). Pure,
 * Angular-free. The picture is laid on the bar grid of the `intro_clash` theme
 * (scripts/free-music/recipes/app.py): 8 bars at 160 BPM = 12.0 s.
 */

/** Tempo of the intro theme; must match `intro_clash.json`. */
export const INTRO_BPM = 160;

/** Length of the intro in bars (4/4, 16 steps per bar). */
export const INTRO_BARS = 8;

/** Steps (16th notes) per bar, as in the free-music engine. */
export const STEPS_PER_BAR = 16;

const BEAT_MS = 60_000 / INTRO_BPM;

/** Milliseconds from the intro's start to `beat` (0-3) of `bar` (both 0-based). */
export function barMs(bar: number, beat = 0): number {
  return (bar * 4 + beat) * BEAT_MS;
}

/** The picture beats, in order. */
export type IntroBeat = 'iris' | 'wide' | 'faceoff' | 'shoulder' | 'lunge' | 'flash' | 'logo';

/** Each picture beat with its start bar (0-based). */
export const INTRO_TIMELINE: readonly { beat: IntroBeat; bar: number }[] = [
  { beat: 'iris', bar: 0 },
  { beat: 'wide', bar: 1 },
  { beat: 'faceoff', bar: 2 },
  { beat: 'shoulder', bar: 3 },
  { beat: 'lunge', bar: 5 },
  { beat: 'flash', bar: 6 },
  { beat: 'logo', bar: 7 },
];

/** One-shot events of the intro. */
export type IntroCueId = 'cryA' | 'cryB' | 'move' | 'shake' | 'flash' | 'logo' | 'end';

/** Every cue with its time in ms, in order. */
export const INTRO_CUES: readonly { id: IntroCueId; at: number }[] = [
  { id: 'cryA', at: barMs(2) },
  { id: 'cryB', at: barMs(2, 2) },
  { id: 'move', at: barMs(5, 2) },
  { id: 'shake', at: barMs(5, 2) },
  { id: 'flash', at: barMs(6) },
  { id: 'logo', at: barMs(7) },
  { id: 'end', at: barMs(INTRO_BARS) },
];

/** Total length of the intro in ms (12 000). */
export const INTRO_END_MS = barMs(INTRO_BARS);

/** Where the reduced-motion version starts (the flash hit): only the last 3 s play. */
export const INTRO_REDUCED_START_MS = barMs(6);

/** The picture beat active at `ms` (clamped to the first / last beat). */
export function beatAt(ms: number): IntroBeat {
  let current = INTRO_TIMELINE[0].beat;
  for (const entry of INTRO_TIMELINE) {
    if (ms >= barMs(entry.bar)) current = entry.beat;
  }
  return current;
}

/** A Pokémon of an intro pair: dex number, German name and types (@pkmn/sim type names). */
export interface IntroMon {
  readonly id: number;
  readonly name: string;
  readonly types: readonly string[];
}

/** Two rivals facing off; `a` is the one seen from behind (over the shoulder). */
export interface IntroPair {
  readonly a: IntroMon;
  readonly b: IntroMon;
}

const mon = (id: number, name: string, ...types: string[]): IntroMon => ({ id, name, types });

/** Rival pairs (Gen 1-6). Each id has a front and a back Showdown sprite. */
export const INTRO_PAIRS: readonly IntroPair[] = [
  { a: mon(335, 'Sengo', 'Normal'), b: mon(336, 'Vipitis', 'Poison') },
  { a: mon(6, 'Glurak', 'Fire', 'Flying'), b: mon(9, 'Turtok', 'Water') },
  { a: mon(382, 'Kyogre', 'Water'), b: mon(383, 'Groudon', 'Ground') },
  { a: mon(483, 'Dialga', 'Steel', 'Dragon'), b: mon(484, 'Palkia', 'Water', 'Dragon') },
  { a: mon(643, 'Reshiram', 'Dragon', 'Fire'), b: mon(644, 'Zekrom', 'Dragon', 'Electric') },
  { a: mon(716, 'Xerneas', 'Fairy'), b: mon(717, 'Yveltal', 'Dark', 'Flying') },
  { a: mon(631, 'Furnifraß', 'Fire'), b: mon(632, 'Fermicula', 'Bug', 'Steel') },
  { a: mon(448, 'Lucario', 'Fighting', 'Steel'), b: mon(571, 'Zoroark', 'Dark') },
  { a: mon(106, 'Kicklee', 'Fighting'), b: mon(107, 'Nockchan', 'Fighting') },
  { a: mon(150, 'Mewtu', 'Psychic'), b: mon(151, 'Mew', 'Psychic') },
  { a: mon(249, 'Lugia', 'Psychic', 'Flying'), b: mon(250, 'Ho-Oh', 'Fire', 'Flying') },
  { a: mon(212, 'Scherox', 'Bug', 'Steel'), b: mon(214, 'Skaraborn', 'Bug', 'Fighting') },
  { a: mon(248, 'Despotar', 'Rock', 'Dark'), b: mon(373, 'Brutalanda', 'Dragon', 'Flying') },
  { a: mon(254, 'Gewaldro', 'Grass'), b: mon(257, 'Lohgock', 'Fire', 'Fighting') },
];

/** A random pair, randomly swapped, so either rival can be the one seen from behind. */
export function pickIntroPair(rand: () => number = Math.random): IntroPair {
  const pair = INTRO_PAIRS[Math.min(INTRO_PAIRS.length - 1, Math.floor(rand() * INTRO_PAIRS.length))];
  return rand() < 0.5 ? pair : { a: pair.b, b: pair.a };
}
