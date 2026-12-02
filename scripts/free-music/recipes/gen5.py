"""Gen 5 / Einall: synth lead over a driving string ostinato, syncopated brass and bass."""
from theme import ORCH, ORCH_MIX, Theme, track
from theory import Key

UNOVA = ORCH | {'ds_arp': track('directsound', 'ds_violin', volume=0.13, gate=0.7)}
SYNTH = {'lead': 0, 'ds_lead2': -12}       # square lead, horn an octave lower
BRASS = {'ds_lead': 0, 'lead': 0}
RIFF = {'strings': 0, 'lead': 0}


def battle_gen5():
    # Template: F-minor trainer battle (~177 BPM) with string ostinato and syncopation.
    t = Theme('battle_gen5', 'Kampf (frei) Gen 5', 177, Key('F', 'minor'), 501, UNOVA, ORCH_MIX)
    a = t.motif('3 3 2 4 4 | 3 3 2 8', shape='arch')
    b = t.motif('12 4 | 8 8', shape='rise')
    c = t.motif('r2 2 2 2 4 4 | 2 2 4 8', shape='wave')
    t.section('intro', 'Fm Fm Gb C', lead=('intro', 'alarm'), lead_on=SYNTH, bass='tonic8',
              arp={'ds_arp': 'up16'}, drums='pulse', timpani=True, crash=True)
    t.section('A', 'Fm Fm Db Eb | Fm Fm Db C | Fm Fm Db Eb | Bbm Bbm C C',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=SYNTH, bass='synco',
              arp={'ds_arp': 'updown16'}, chords_on={'brass': 'push'}, drums='synco', crash=True)
    t.section('B', 'Db Eb Cm Fm | Db Eb C C | Bbm Cm Db Eb | Bbm C Fm C',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=BRASS, echo=True, bass='octave',
              arp={'ds_arp': 'up16'}, chords_on={'choir': 'pad'}, drums='four', timpani=True,
              crash=True)
    t.section('riff', 'Fm Eb Db C | Fm Eb Db C', lead=('riff', 'trill'), lead_on=RIFF,
              bass='synco', chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'Ab Ab Eb Eb | Fm Fm Db Db | Ab Ab Eb Eb | Bbm Bbm C C',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=SYNTH, harmony='third',
              bass='gallop', arp={'ds_arp': 'broken8'}, chords_on={'pad': 'pad'}, drums='gallop',
              crash=True)
    t.section('bridge', 'Db Db Ab Ab | Bbm Bbm C C', lead=('held', 'pickup'),
              lead_on={'ds_lead2': 0}, bass='long', low='halves', chords_on={'choir': 'pad'},
              drums='heartbeat', timpani=True, roll=True)
    t.section('A2', 'Fm Fm Db Eb | Fm Fm Db C | Fm Fm Db Eb | Bbm Bbm C C',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'lead': 0, 'ds_lead': 0},
              harmony='third', bass='synco', arp={'ds_arp': 'updown16'},
              chords_on={'brass': 'push'}, drums='synco', crash=True)
    t.section('riff2', 'Bbm C Fm Fm | Bbm C Db C', lead=('riff', 'arp16'), lead_on=RIFF,
              bass='gallop', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'Db Eb Gb C', lead=('riff', 'climb16'), lead_on=RIFF, bass='tonic8',
              chords_on={'brass': 'half'}, drums='busy', roll=True)
    return t


def arena_gen5():
    # Template: A-minor gym leader battle (~177 BPM), tense and syncopated.
    t = Theme('arena_gen5', 'Arenaleiter (frei) Gen 5', 177, Key('A', 'minor'), 502, UNOVA, ORCH_MIX)
    a = t.motif('4 4 2 2 4 | 8 4 4', shape='rise')
    b = t.motif('4 4 8 | 12 4', shape='arch')
    c = t.motif('2 2 2 2 4 4 | 12 4', shape='fall')
    t.section('intro', 'Am F G E', lead=('hits', '3 3 2 3 3 2'), lead_on=BRASS, bass='long',
              arp={'ds_arp': 'up16'}, chords_on={'brass': 'synco'}, drums='synco', timpani=True,
              crash=True)
    t.section('A', 'Am G F G | Am G F E | Am G F G | Dm Em F E',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=SYNTH, bass='synco',
              arp={'ds_arp': 'updown16'}, chords_on={'brass': 'push'}, drums='synco', crash=True)
    t.section('B', 'F G C Am | F G E E | Dm Em F G | Dm E Am E',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=BRASS, echo=True, bass='octave',
              arp={'ds_arp': 'up16'}, chords_on={'choir': 'pad'}, drums='four', timpani=True,
              crash=True)
    t.section('riff', 'Am G F E | Am G F E', lead=('riff', 'pedal16'), lead_on=RIFF,
              bass='synco', chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'C C G G | Am Am F F | C C G G | Dm Dm E E',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=SYNTH, harmony='third',
              bass='gallop', arp={'ds_arp': 'broken8'}, chords_on={'pad': 'pad'}, drums='gallop',
              crash=True)
    t.section('bridge', 'F F Am Am | Dm Dm E E', lead=('held', 'pickup'), lead_on={'ds_lead2': 0},
              bass='long', low='halves', chords_on={'choir': 'pad'}, drums='heartbeat',
              timpani=True, roll=True)
    t.section('A2', 'Am G F G | Am G F E | Am G F G | Dm Em F E',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'lead': 0, 'ds_lead': 0},
              harmony='third', bass='synco', arp={'ds_arp': 'updown16'},
              chords_on={'brass': 'push'}, drums='synco', crash=True)
    t.section('riff2', 'Dm E Am Am | Dm E F E', lead=('riff', 'climb16'), lead_on=RIFF,
              bass='gallop', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'F G Bb E', lead=('hits',), lead_on=BRASS, bass='pedal',
              chords_on={'brass': 'push'}, drums='busy', roll=True)
    return t


def elite4_gen5():
    # Template: F#-minor Elite Four battle (~190 BPM).
    t = Theme('elite4_gen5', 'Top-Vier (frei) Gen 5', 190, Key('F#', 'minor'), 503, UNOVA,
              ORCH_MIX, lead_range=(61, 82))
    a = t.motif('3 3 4 3 3 | 4 4 8', shape='arch')
    b = t.motif('6 6 4 | 8 8', shape='rise')
    c = t.motif('4 2 2 2 2 4 | 6 2 2 2 4', shape='wave')
    t.section('intro', 'F#m G F#m G | F#m G C#7 C#7', lead=('intro', 'alarm'), lead_on=SYNTH,
              bass='tonic8', arp={'ds_arp': 'up16'}, chords_on={'choir': 'pad'}, drums='pulse',
              timpani=True, crash=True)
    t.section('A', 'F#m F#m D E | F#m F#m D C# | F#m F#m D E | Bm Bm C# C#',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=SYNTH, bass='synco',
              arp={'ds_arp': 'updown16'}, chords_on={'brass': 'push'}, drums='synco', crash=True)
    t.section('B', 'D E C#m F#m | D E C# C# | Bm C#m D E | Bm C# F#m C#',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=BRASS, echo=True, bass='octave',
              arp={'ds_arp': 'up16'}, chords_on={'choir': 'pad'}, drums='four', timpani=True,
              crash=True)
    t.section('riff', 'F#m E D C# | F#m E D C#', lead=('riff', 'trill'), lead_on=RIFF,
              bass='synco', chords_on={'brass': 'synco'}, drums='busy')
    t.section('dark', 'Bm Bm F#m F#m | G G C# C#', lead=('held',), lead_on={'ds_lead2': 0},
              bass='long', low='long', chords_on={'choir': 'pad'}, drums='heartbeat', timpani=True,
              roll=True)
    t.section('C', 'F#m A Bm C# | F#m A D C# | F#m A Bm C# | D Bm C# C#',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=SYNTH, harmony='third',
              bass='gallop', arp={'ds_arp': 'broken8'}, chords_on={'pad': 'pad'}, drums='gallop',
              crash=True)
    t.section('A2', 'F#m F#m D E | F#m F#m D C# | F#m F#m D E | Bm Bm C# C#',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'lead': 0, 'ds_lead': 0},
              harmony='third', bass='synco', arp={'ds_arp': 'updown16'},
              chords_on={'brass': 'push'}, drums='synco', crash=True)
    t.section('riff2', 'Bm C# F#m F#m | Bm C# D C#', lead=('riff', 'arp16'), lead_on=RIFF,
              bass='gallop', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'D E F C#', lead=('riff', 'climb16'), lead_on=RIFF, bass='tonic8',
              chords_on={'brass': 'half'}, drums='busy', roll=True)
    return t


THEMES = {'battle_gen5': battle_gen5, 'arena_gen5': arena_gen5, 'elite4_gen5': elite4_gen5}
