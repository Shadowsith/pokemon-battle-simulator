"""Gen 4 / Sinnoh: orchestral synth, trumpet and strings up front, squares as support."""
from theme import ORCH, ORCH_MIX, Theme
from theory import Key

TRUMPET = {'ds_lead': 0, 'lead': -12}
STRINGS = {'strings': 0, 'ds_lead2': -12}
RIFF = {'strings': 0, 'lead': -12}


def battle_gen4():
    # Template: short (~1:40), tense trainer battle at ~184 BPM; here in C minor.
    t = Theme('battle_gen4', 'Kampf (frei) Gen 4', 184, Key('C', 'minor'), 401, ORCH, ORCH_MIX)
    a = t.motif('4 2 2 2 2 4 | 6 2 2 2 4', shape='arch')
    b = t.motif('8 4 4 | 4 4 8', shape='rise')
    c = t.motif('2 2 2 2 4 4 | 12 4', shape='fall')
    t.section('intro', 'Cm Cm Cm G', lead=('intro', 'chromatic'), lead_on=RIFF, bass='pedal',
              chords_on={'choir': 'pad'}, drums='synco', timpani=True, crash=True)
    t.section('A', 'Cm Cm Ab Bb | Cm Cm Ab G | Cm Cm Ab Bb | Fm Fm G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, bass='octave',
              low='pedal', arp='up16', chords_on={'brass': 'offbeat'}, drums='drive', crash=True)
    t.section('B', 'Ab Bb Gm Cm | Ab Bb G G | Fm Gm Ab Bb | Fm G Cm G',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=STRINGS, bass='octave',
              arp={'ds_arp': 'broken8'}, chords_on={'choir': 'pad'}, drums='drive', timpani=True,
              crash=True)
    t.section('riff', 'Cm Bb Ab G | Cm Bb Ab G', lead=('riff', 'pedal16'), lead_on=RIFF,
              bass='octave', chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'Eb Eb Bb Bb | Ab Ab G G', lead=('theme', c, 'a c'), lead_on=TRUMPET,
              harmony='third', bass='gallop', low='halves', drums='gallop', crash=True)
    t.section('bridge', 'Fm Fm Cm Cm | Db Db G G', lead=('held', 'pickup'),
              lead_on={'ds_lead2': 0}, bass='halves', arp={'ds_arp': 'updown16'},
              chords_on={'choir': 'pad'}, drums='half', timpani=True, roll=True)
    t.section('A2', 'Cm Cm Ab Bb | Cm Cm Ab G | Cm Cm Ab Bb | Fm Fm G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'ds_lead': 0, 'strings': 0, 'lead': -12},
              harmony='third', bass='octave', low='pedal', chords_on={'brass': 'offbeat'},
              drums='drive', crash=True)
    t.section('turn', 'Ab Bb Db G', lead=('riff', 'climb16'), lead_on=RIFF, bass='pedal',
              chords_on={'brass': 'half'}, drums='busy', timpani=True, roll=True)
    return t


def arena_gen4():
    # Template: heroic C-major gym leader battle (~180 BPM) with full brass.
    t = Theme('arena_gen4', 'Arenaleiter (frei) Gen 4', 180, Key('C', 'major'), 402, ORCH, ORCH_MIX)
    a = t.motif('2 2 4 2 2 4 | 4 4 4 4', shape='rise')
    b = t.motif('8 8 | 4 4 4 4', shape='arch')
    c = t.motif('6 2 4 4 | 4 4 8', shape='wave')
    t.section('intro', 'C G Ab Bb', lead=('intro', 'fanfare'), lead_on=TRUMPET, bass='long',
              chords_on={'brass': 'hits'}, drums='march', timpani=True, crash=True)
    t.section('A', 'C C F G | C C Ab Bb | C C F G | Am F G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, bass='octave',
              low='pedal', arp='up16', chords_on={'brass': 'offbeat'}, drums='drive', crash=True)
    t.section('B', 'F G Em Am | F G C C | Dm Em F G | Dm F G G',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=STRINGS, bass='walk',
              arp={'ds_arp': 'broken8'}, chords_on={'choir': 'pad'}, drums='drive', timpani=True,
              crash=True)
    t.section('riff', 'C Bb F G | C Bb F G', lead=('riff', 'arp16'), lead_on=RIFF, bass='octave',
              chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'Am Am F F | C C G G | Am Am F F | Dm Dm E E',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, harmony='third',
              bass='gallop', low='halves', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('bridge', 'F F G G | Ab Ab Bb Bb', lead=('held', 'pickup'), lead_on={'ds_lead2': 0},
              bass='halves', arp={'ds_arp': 'updown16'}, chords_on={'choir': 'pad'}, drums='half',
              timpani=True, roll=True)
    t.section('A2', 'C C F G | C C Ab Bb | C C F G | Am F G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'ds_lead': 0, 'strings': 0, 'lead': -12},
              harmony='third', bass='octave', low='pedal', chords_on={'brass': 'offbeat'},
              drums='drive', crash=True)
    t.section('riff2', 'F G Am Am | F G Ab G', lead=('riff', 'climb16'), lead_on=RIFF,
              bass='gallop', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'F G Ab Bb', lead=('hits',), lead_on=TRUMPET, bass='pedal',
              chords_on={'brass': 'push'}, drums='busy', timpani=True, roll=True)
    return t


def elite4_gen4():
    # Template: B-minor Elite Four battle (~180 BPM), dark and orchestral.
    t = Theme('elite4_gen4', 'Top-Vier (frei) Gen 4', 180, Key('B', 'minor'), 403, ORCH, ORCH_MIX,
              lead_range=(62, 83))
    a = t.motif('8 2 2 4 | 3 3 2 8', shape='arch')
    b = t.motif('6 2 8 | 8 4 4', shape='rise')
    c = t.motif('3 3 2 4 4 | 3 3 2 8', shape='wave')
    t.section('intro', 'Bm C Bm C | Bm C F#7 F#7', lead=('intro', 'alarm'), lead_on=RIFF,
              bass='pedal', chords_on={'choir': 'pad'}, drums='heartbeat', timpani=True, crash=True)
    t.section('A', 'Bm Bm G A | Bm Bm G F# | Bm Bm G A | Em Em F# F#',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, bass='octave',
              low='pedal', chords_on={'brass': 'offbeat'}, drums='drive', crash=True)
    t.section('B', 'G A F#m Bm | G A F# F# | Em F#m G A | Em F# Bm F#',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=STRINGS, bass='octave',
              arp={'ds_arp': 'broken8'}, chords_on={'choir': 'pad'}, drums='drive', timpani=True,
              crash=True)
    t.section('riff', 'Bm A G F# | Bm A G F#', lead=('riff', 'pedal16'), lead_on=RIFF,
              bass='octave', chords_on={'brass': 'synco'}, drums='busy')
    t.section('dark', 'Em Em Bm Bm | C C F# F#', lead=('held',), lead_on={'ds_lead2': 0},
              bass='long', low='long', chords_on={'choir': 'pad'}, drums='heartbeat', timpani=True,
              roll=True)
    t.section('C', 'Bm D Em F# | Bm D G F# | Bm D Em F# | G Em F# F#',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, harmony='third',
              bass='gallop', low='halves', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('A2', 'Bm Bm G A | Bm Bm G F# | Bm Bm G A | Em Em F# F#',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'ds_lead': 0, 'strings': 0, 'lead': -12},
              harmony='third', bass='octave', low='pedal', chords_on={'brass': 'offbeat'},
              drums='drive', crash=True)
    t.section('turn', 'G A C F#', lead=('riff', 'climb16'), lead_on=RIFF, bass='pedal',
              chords_on={'brass': 'half'}, drums='busy', timpani=True, roll=True)
    return t


THEMES = {'battle_gen4': battle_gen4, 'arena_gen4': arena_gen4, 'elite4_gen4': elite4_gen4}
