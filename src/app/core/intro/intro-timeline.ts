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
export type IntroCueId = 'cryA' | 'cryB' | 'attackA' | 'attackB' | 'shake' | 'flash' | 'logo' | 'end';

/**
 * Every cue with its time in ms, in order. `attackA` is the attack of the
 * Pokémon seen from behind, `attackB` the opponent's answer on the lunge bar.
 */
export const INTRO_CUES: readonly { id: IntroCueId; at: number }[] = [
  { id: 'cryA', at: barMs(2) },
  { id: 'cryB', at: barMs(2, 2) },
  { id: 'attackA', at: barMs(3, 2) },
  { id: 'attackB', at: barMs(5) },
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

/** A Pokémon of an intro pair: dex number, German name, types (@pkmn/sim type names) and the move it attacks with. */
export interface IntroMon {
  readonly id: number;
  readonly name: string;
  readonly types: readonly string[];
  /**
   * Showdown id of the move this Pokémon attacks with in the intro: a strong
   * (base power >= 80) damaging move of its primary type (`types[0]`) that it
   * can learn and that has a hand-made battle animation, played on the intro's
   * stage. `intro-timeline.spec.ts` checks every entry against the dex.
   */
  readonly attack: string;
}

/** Two rivals facing off; `a` is the one seen from behind (over the shoulder). */
export interface IntroPair {
  readonly a: IntroMon;
  readonly b: IntroMon;
}

const mon = (id: number, name: string, attack: string, ...types: string[]): IntroMon => ({
  id,
  name,
  types,
  attack,
});

/** Rival pairs (Gen 1-6). Each id has a front and a back Showdown sprite. */
export const INTRO_PAIRS: readonly IntroPair[] = [
  { a: mon(335, 'Sengo', 'hyperbeam', 'Normal'), b: mon(336, 'Vipitis', 'gunkshot', 'Poison') },
  { a: mon(6, 'Glurak', 'fireblast', 'Fire', 'Flying'), b: mon(9, 'Turtok', 'hydropump', 'Water') },
  {
    a: mon(382, 'Kyogre', 'originpulse', 'Water'),
    b: mon(383, 'Groudon', 'precipiceblades', 'Ground'),
  },
  {
    a: mon(483, 'Dialga', 'flashcannon', 'Steel', 'Dragon'),
    b: mon(484, 'Palkia', 'hydropump', 'Water', 'Dragon'),
  },
  {
    a: mon(643, 'Reshiram', 'dracometeor', 'Dragon', 'Fire'),
    b: mon(644, 'Zekrom', 'dragonpulse', 'Dragon', 'Electric'),
  },
  {
    a: mon(716, 'Xerneas', 'moonblast', 'Fairy'),
    b: mon(717, 'Yveltal', 'darkpulse', 'Dark', 'Flying'),
  },
  {
    a: mon(631, 'Furnifraß', 'inferno', 'Fire'),
    b: mon(632, 'Fermicula', 'xscissor', 'Bug', 'Steel'),
  },
  {
    a: mon(448, 'Lucario', 'focusblast', 'Fighting', 'Steel'),
    b: mon(571, 'Zoroark', 'nightdaze', 'Dark'),
  },
  {
    a: mon(106, 'Kicklee', 'highjumpkick', 'Fighting'),
    b: mon(107, 'Nockchan', 'focusblast', 'Fighting'),
  },
  { a: mon(150, 'Mewtu', 'psystrike', 'Psychic'), b: mon(151, 'Mew', 'psychic', 'Psychic') },
  {
    a: mon(249, 'Lugia', 'psychoboost', 'Psychic', 'Flying'),
    b: mon(250, 'Ho-Oh', 'sacredfire', 'Fire', 'Flying'),
  },
  {
    a: mon(212, 'Scherox', 'bugbuzz', 'Bug', 'Steel'),
    b: mon(214, 'Skaraborn', 'megahorn', 'Bug', 'Fighting'),
  },
  {
    a: mon(248, 'Despotar', 'stoneedge', 'Rock', 'Dark'),
    b: mon(373, 'Brutalanda', 'dracometeor', 'Dragon', 'Flying'),
  },
  {
    a: mon(254, 'Gewaldro', 'leafstorm', 'Grass'),
    b: mon(257, 'Lohgock', 'overheat', 'Fire', 'Fighting'),
  },
];

/** A random pair, randomly swapped, so either rival can be the one seen from behind. */
export function pickIntroPair(rand: () => number = Math.random): IntroPair {
  const pair = INTRO_PAIRS[Math.min(INTRO_PAIRS.length - 1, Math.floor(rand() * INTRO_PAIRS.length))];
  return rand() < 0.5 ? pair : { a: pair.b, b: pair.a };
}
