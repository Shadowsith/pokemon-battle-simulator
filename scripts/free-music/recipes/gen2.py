"""Gen 2 / Johto: Game Boy Color PSG with a brighter 25 % lead and square echoes."""
from theme import PSG, PSG_MIX, Theme, track
from theory import Key

GBC = PSG | {'lead': track('square1', 'square_lead')}


def battle_gen2():
    # Template: G-minor trainer battle (~186 BPM) with a bright, echoing lead.
    t = Theme('battle_gen2', 'Kampf (frei) Gen 2', 186, Key('G', 'minor'), 201, GBC, PSG_MIX)
    a = t.motif('4 2 2 2 2 4 | 6 2 2 2 4', shape='arch')
    b = t.motif('4 4 8 | 12 4', shape='rise')
    c = t.motif('3 3 4 3 3 | 4 4 8', shape='wave')
    t.section('intro', 'Gm Gm Gm D', lead=('intro', 'chromatic'), echo=True, bass='pedal',
              drums='synco', crash=True)
    t.section('A', 'Gm Gm Eb F | Gm Gm Eb D | Gm Gm Eb F | Cm Cm D D',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), echo=True, bass='octave', drums='drive',
              crash=True)
    t.section('B', 'Eb F Dm Gm | Eb F D D | Cm Dm Eb F | Cm D Gm D',
              lead=('theme', b, 'a a2 b c a a2 b c2'), bass='octave', arp='up16', drums='drive',
              crash=True)
    t.section('riff', 'Gm F Eb D | Gm F Eb D', lead=('riff', 'arp16'), bass='octave',
              chords_on={'stabs': 'synco'}, drums='busy')
    t.section('C', 'Bb Bb F F | Gm Gm Eb Eb | Bb Bb F F | Cm Cm D D',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), harmony='sixth', bass='gallop',
              drums='gallop', crash=True)
    t.section('bridge', 'Eb Eb D D | Cm Cm D D', lead=('held', 'pickup'), echo=True,
              bass='halves', arp='updown16', drums='half', roll=True)
    t.section('A2', 'Gm Gm Eb F | Gm Gm Eb D | Gm Gm Eb F | Cm Cm D D',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), harmony='third', bass='octave',
              drums='drive', crash=True)
    t.section('riff2', 'Cm D Gm Gm | Cm D Eb D', lead=('riff', 'trill'), bass='gallop',
              chords_on={'stabs': 'hits'}, drums='gallop')
    t.section('turn', 'Eb F Ab D', lead=('riff', 'climb16'), bass='pedal', drums='busy', roll=True)
    return t


def arena_gen2():
    # Template: bright C-major gym leader battle (~190 BPM).
    t = Theme('arena_gen2', 'Arenaleiter (frei) Gen 2', 190, Key('C', 'major'), 202, GBC, PSG_MIX)
    a = t.motif('2 2 4 2 2 4 | 4 4 4 4', shape='rise')
    b = t.motif('8 8 | 4 4 4 4', shape='arch')
    c = t.motif('8 2 2 4 | 3 3 2 8', shape='fall')
    t.section('intro', 'C Bb F G', lead=('intro', 'fanfare'), echo=True, bass='long',
              drums='march', crash=True)
    t.section('A', 'C C Bb F | C C F G | C C Bb F | Am F G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), echo=True, bass='octave', drums='drive',
              crash=True)
    t.section('B', 'F G Em Am | F G C C | Dm Em F G | Dm F G G',
              lead=('theme', b, 'a a2 b c a a2 b c2'), bass='walk', arp='up16', drums='drive',
              crash=True)
    t.section('riff', 'C Bb F G | C Bb F G', lead=('riff', 'pedal16'), bass='octave',
              chords_on={'stabs': 'synco'}, drums='busy')
    t.section('C', 'Am Am F F | G G E E | Am Am F F | Dm Dm G G',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), harmony='third', bass='gallop',
              drums='gallop', crash=True)
    t.section('bridge', 'F F G G | Em Em G G', lead=('held', 'pickup'), echo=True, bass='halves',
              arp='updown16', drums='half', roll=True)
    t.section('A2', 'C C Bb F | C C F G | C C Bb F | Am F G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), harmony='third', bass='octave',
              drums='drive', crash=True)
    t.section('riff2', 'F G Am Am | F G Bb G', lead=('riff', 'arp16'), bass='gallop',
              chords_on={'stabs': 'hits'}, drums='gallop')
    t.section('turn', 'Ab Bb G G', lead=('riff', 'climb16'), bass='pedal', drums='busy', roll=True)
    return t


def elite4_gen2():
    # Template: the Johto gym leader track; the Elite Four version is a darker C minor.
    t = Theme('elite4_gen2', 'Top-Vier (frei) Gen 2', 190, Key('C', 'minor'), 203, GBC, PSG_MIX)
    a = t.motif('r2 2 2 2 4 4 | 2 2 4 8', shape='arch')
    b = t.motif('6 2 8 | 8 4 4', shape='fall')
    c = t.motif('3 3 2 4 4 | 3 3 2 8', shape='wave')
    t.section('intro', 'Cm Db Cm Db | Cm Db G7 G7', lead=('intro', 'alarm'), bass='pedal',
              drums='heartbeat', crash=True)
    t.section('A', 'Cm Cm Ab Bb | Cm Cm Ab G | Cm Cm Ab Bb | Fm Fm G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), echo=True, bass='octave', drums='drive',
              crash=True)
    t.section('B', 'Ab Bb Gm Cm | Ab Bb G G | Fm Gm Ab Bb | Fm G Cm G',
              lead=('theme', b, 'a a2 b c a a2 b c2'), bass='octave', arp='up16', drums='drive',
              crash=True)
    t.section('riff', 'Cm Bb Ab G | Cm Bb Ab G', lead=('riff', 'pedal16'), bass='octave',
              chords_on={'stabs': 'synco'}, drums='busy')
    t.section('dark', 'Fm Fm Cm Cm | Ab Ab G G', lead=('held',), echo=True, bass='long',
              arp='updown16', drums='heartbeat', roll=True)
    t.section('C', 'Cm Eb Fm G | Cm Eb Ab G | Cm Eb Fm G | Ab Fm G G',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), harmony='third', bass='gallop',
              drums='gallop', crash=True)
    t.section('A2', 'Cm Cm Ab Bb | Cm Cm Ab G | Cm Cm Ab Bb | Fm Fm G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), harmony='third', bass='octave',
              drums='drive', crash=True)
    t.section('turn', 'Ab Bb Bdim G', lead=('riff', 'climb16'), bass='pedal', drums='busy',
              roll=True)
    return t


THEMES = {'battle_gen2': battle_gen2, 'arena_gen2': arena_gen2, 'elite4_gen2': elite4_gen2}
