// Suno style descriptions per battle theme (style field: at most 1000 characters).
// Tempo, key, harmony and form follow the analysis of the original tracks (as
// recorded in scripts/free-music/recipes); the original melody and the source
// game are never named. The elite4_gen1/gen2 originals are the gym leader
// tracks, so their styles describe a darker minor counterpart like the recipes.

const MAX_STYLE = 1000;

// Sound palette of each hardware era, taken from the original rips.
const ERA = {
  1: 'early-2000s handheld console sampled sound chip (16-bit GBA style), square-wave pulse leads, lo-fi 32 kHz sampler, dry and punchy',
  2: 'late-2000s handheld DS-era remake sound, sampled orchestra over chiptune roots, echoing square-wave lead with delay repeats, crisp and bright',
  3: '16-bit GBA handheld sampled sound chip, sampled trumpet doubled by square-wave lead, lo-fi 32 kHz sampler, dry and punchy',
  4: 'mid-2000s DS handheld sampled orchestra, synth brass, string section, punchy sampled drums, compact dry mix',
  5: 'late-2000s DS handheld sampled orchestra with a modern synth edge, staccato violins, synth lead and horns, tight drums',
  6: '2010s 3DS-era hybrid orchestral rock, real-sounding brass and strings, electric bass, rock drum kit with big kick, wide polished mix',
};

const FORMS = {
  battle:
    'starts instantly with a fast chromatic sixteenth-note run-in and syncopated band hits, driving catchy main theme with offbeat chord stabs, ' +
    'contrasting lifting B section with rapid arpeggios, relentless ostinato riff, tense bridge with held notes over a snare roll, ' +
    'theme returns harmonised in thirds, climbing turnaround, seamless loop',
  arena:
    'opens with a bold brass fanfare, heroic soaring main theme, offbeat stabs, uplifting B section, sixteenth-note riff, ' +
    'triumphant bridge building over a snare roll, theme returns bigger, punchy band hits turnaround, seamless loop',
  elite4:
    'opens with an alarm-like semitone motif over a pedal, menacing main theme, chromatic minor harmony, relentless sixteenth riff, ' +
    'brooding dark section with held notes and arpeggios, climactic return of the theme, climbing turnaround, seamless loop',
};

const MOOD = {
  battle: 'urgent, determined, adventurous, constant high energy from the first second',
  arena: 'heroic, confident, triumphant, a tough rival battle, constant high energy from the first second',
  elite4: 'dark, intimidating, epic final challenge, high tension, constant high energy from the first second',
};

class SunoStyle {
  constructor(kind, gen, bpm, key, harmony, extra, duration = 100) {
    this.duration = duration;
    this.style =
      `Instrumental video game ${kind === 'elite4' ? 'final boss' : kind === 'arena' ? 'gym leader' : 'trainer'} battle theme, ` +
      `${bpm} BPM, 4/4, ${key} (${harmony}). ${FORMS[kind]}. ${extra}. ${ERA[gen]}. ${MOOD[kind]}, retro video game music.`;
    if (this.style.length > MAX_STYLE) {
      throw new Error(`Suno style too long (${this.style.length} > ${MAX_STYLE}): ${kind} gen ${gen}`);
    }
  }
}

export const SUNO_STYLES = {
  battle_gen1: {
    duration: 100,
    style:
      'Instrumental 16-bit handheld RPG trainer battle theme, early-2000s portable console sampled sound chip, ' +
      '171 BPM, 4/4, A minor with chromatic Phrygian colour (Am F G E, Dm E Am), ' +
      'starts instantly with a fast descending chromatic sixteenth run over a pounding pedal and syncopated hits, ' +
      'driving heroic catchy lead melody, offbeat chord stabs, rapid sixteenth arpeggios, relentless ostinato riff, ' +
      'tense bridge with held notes over snare roll, theme returns in parallel thirds, galloping riff, seamless loop. ' +
      'Bright synth brass lead doubled by square-wave pulse lead, string stabs, fast octave-jumping synth bass, ' +
      'tight punchy drums, crash on section starts, tom fills, timpani, orchestra hits. ' +
      'Urgent, determined, constant high energy. Lo-fi 32 kHz sampler, dry, punchy, retro video game music.',
  },
  arena_gen1: new SunoStyle('arena', 1, 186, 'D major', 'I-bVII-IV-V rock idiom: D C G A, Bm G A',
    'Bright synth brass lead, octave-jumping synth bass, string stabs, punchy drums with crashes'),
  elite4_gen1: new SunoStyle('elite4', 1, 186, 'E minor', 'Em C D B7, Em F semitone clash',
    'Square-wave lead with synth brass, pounding octave bass, timpani, crash cymbals, tom fills'),

  battle_gen2: new SunoStyle('battle', 2, 186, 'G minor', 'Gm Eb F D, Cm D Gm',
    'Bright echoing lead, fast octave bass, sixteenth arpeggios, punchy drums, trills in the riff', 120),
  arena_gen2: new SunoStyle('arena', 2, 190, 'C major', 'C Bb F G, Am F G, bVI-bVII-V climb',
    'Bright brass and echoing square lead, galloping bass, string stabs, crisp drums', 120),
  elite4_gen2: new SunoStyle('elite4', 2, 190, 'C minor', 'Cm Ab Bb G, Cm Db semitone clash',
    'Echoing square lead over dark strings, pounding octave bass, timpani rolls', 120),

  battle_gen3: new SunoStyle('battle', 3, 198, 'A minor / C major', 'Am F G E, C G Am Em, Bb E',
    'Very fast, sampled trumpet theme, square-wave riffs, octave synth bass, punchy drums with crashes'),
  arena_gen3: new SunoStyle('arena', 3, 194, 'C major', 'C F G, Ab G, Ab Bb G climb',
    'Driving strings and sampled brass, square-wave riffs, galloping bass, crash cymbals'),
  elite4_gen3: new SunoStyle('elite4', 3, 210, 'D minor', 'Dm Bb C A, Dm Eb semitone clash',
    'Extremely fast, square-wave sixteenth riffs, low sampled brass, pounding octave bass, timpani'),

  battle_gen4: new SunoStyle('battle', 4, 184, 'C minor', 'Cm Ab Bb G, Fm G, Db G',
    'Tense, string riffs doubled by synth lead, trumpet counter-theme, driving octave bass, short and compact'),
  arena_gen4: new SunoStyle('arena', 4, 180, 'C major', 'C F G, Ab Bb, Am F G',
    'Full brass section fanfares, sweeping strings, string arpeggios, timpani, crash cymbals', 120),
  elite4_gen4: new SunoStyle('elite4', 4, 180, 'B minor', 'Bm G A F#, Bm C semitone clash',
    'Dark orchestral, low strings and brass, timpani, tense string ostinato', 120),

  battle_gen5: new SunoStyle('battle', 5, 177, 'F minor', 'Fm Db Eb C, Bbm C, Gb C',
    'Insistent staccato string ostinato, heavy syncopation, synth lead with horns an octave lower, pumping eighth-note bass', 120),
  arena_gen5: new SunoStyle('arena', 5, 177, 'A minor', 'Am G F E, Dm Em F E',
    'Tense and syncopated, brass hits, staccato strings, synth lead, pedal bass', 120),
  elite4_gen5: new SunoStyle('elite4', 5, 190, 'F# minor', 'F#m D E C#, F#m G semitone clash',
    'Synth lead with horns, trilling violin ostinato, pumping eighth-note bass, timpani', 120),

  battle_gen6: new SunoStyle('battle', 6, 180, 'A minor / C major', 'Am F C G, Dm F E, key change up a whole step',
    'Heroic, rising intro, rock bass, string riffs, trumpet melody, horns', 150),
  arena_gen6: new SunoStyle('arena', 6, 150, 'F major', 'F Eb Bb C, Dm Bb C, Db Eb lift',
    'Broad and powerful, trumpet fanfares, horns and strings, rock bass and drums', 150),
  elite4_gen6: new SunoStyle('elite4', 6, 180, 'C minor', 'Cm Ab Fm G, Db G, key change up a semitone',
    'Dramatic, trilling strings, low horns, rock bass and drums, low brass stabs', 150),
};
