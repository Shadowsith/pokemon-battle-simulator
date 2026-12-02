"""Gen 1 / Kanto: pure Game Boy PSG (two squares, wave bass, noise drums)."""
from theme import PSG, PSG_MIX, Theme
from theory import Key


def battle_gen1():
    # Template: fast (~171 BPM) A-minor trainer battle with a chromatic run-in.
    t = Theme('battle_gen1', 'Kampf (frei) Gen 1', 171, Key('A', 'minor'), 101, PSG, PSG_MIX)
    a = t.motif('6 2 4 4 | 4 4 8', shape='arch')
    b = t.motif('8 4 4 | 12 2 2', shape='fall')
    t.section('intro', 'Am Am Am E', lead=('intro', 'chromatic'), harmony='third',
              bass='pedal', drums='synco', crash=True)
    t.section('A', 'Am Am F G | Am Am F E | Am Am F G | Dm Dm E E',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), bass='octave', drums='drive',
              chords_on={'stabs': 'offbeat'}, crash=True)
    t.section('B', 'F G Em Am | F G E E | Dm Em F G | Dm E Am E',
              lead=('theme', b, 'a a2 b c a a2 b c2'), bass='octave', arp='up16', drums='drive',
              crash=True)
    t.section('riff', 'Am G F E | Am G F E', lead=('riff', 'pedal16'), bass='octave',
              chords_on={'stabs': 'synco'}, drums='busy')
    t.section('bridge', 'F F E E | Dm Dm E E', lead=('held', 'pickup'), bass='halves',
              arp='updown16', drums='half', roll=True)
    t.section('A2', 'Am Am F G | Am Am F E | Am Am F G | Dm Dm E E',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), harmony='third', bass='octave',
              drums='drive', crash=True)
    t.section('riff2', 'Dm E Am Am | Dm E F E', lead=('riff', 'arp16'), bass='gallop',
              chords_on={'stabs': 'hits'}, drums='gallop')
    t.section('turn', 'F G Bb E', lead=('riff', 'climb16'), bass='pedal', drums='busy', roll=True)
    return t


def arena_gen1():
    # Template: heroic D-major gym leader battle (~186 BPM) in the I-bVII-IV-V idiom.
    t = Theme('arena_gen1', 'Arenaleiter (frei) Gen 1', 186, Key('D', 'major'), 102, PSG, PSG_MIX)
    a = t.motif('2 2 2 2 4 4 | 12 4', shape='rise')
    b = t.motif('12 4 | 8 8', shape='arch')
    c = t.motif('3 3 2 4 4 | 3 3 2 8', shape='wave')
    t.section('intro', 'D C G A', lead=('intro', 'fanfare'), harmony='third', bass='long',
              drums='march', crash=True)
    t.section('A', 'D D C G | D D G A | D D C G | Bm G A A',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), bass='octave', drums='drive',
              chords_on={'stabs': 'offbeat'}, crash=True)
    t.section('B', 'G A F#m Bm | G A D D | Em F#m G A | Em G A A',
              lead=('theme', b, 'a a2 b c a a2 b c2'), bass='octave', arp='up16', drums='drive',
              crash=True)
    t.section('riff', 'D C G A | D C G A', lead=('riff', 'pedal16'), bass='octave',
              chords_on={'stabs': 'synco'}, drums='busy')
    t.section('C', 'Bm Bm G G | A A F# F# | Bm Bm G G | Em Em A A',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), harmony='third', bass='gallop',
              drums='gallop', crash=True)
    t.section('bridge', 'G G A A | Em Em A A', lead=('held', 'pickup'), bass='halves',
              arp='updown16', drums='half', roll=True)
    t.section('A2', 'D D C G | D D G A | D D C G | Bm G A A',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), harmony='third', bass='octave',
              drums='drive', crash=True)
    t.section('turn', 'C G A A', lead=('riff', 'climb16'), bass='pedal', drums='busy', roll=True)
    return t


def elite4_gen1():
    # Template: the Kanto gym leader track; the Elite Four version is a darker E minor.
    t = Theme('elite4_gen1', 'Top-Vier (frei) Gen 1', 186, Key('E', 'minor'), 103, PSG, PSG_MIX)
    a = t.motif('3 3 2 4 4 | 3 3 2 8', shape='arch')
    b = t.motif('6 6 4 | 16', shape='fall')
    c = t.motif('4 4 2 2 4 | 8 4 4', shape='wave')
    t.section('intro', 'Em F Em F | Em F B7 B7', lead=('intro', 'alarm'), bass='pedal',
              drums='heartbeat', crash=True)
    t.section('A', 'Em Em C D | Em Em C B7 | Em Em C D | Am C B7 B7',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), bass='octave', drums='drive',
              chords_on={'stabs': 'offbeat'}, crash=True)
    t.section('B', 'C D Bm Em | C D B7 B7 | Am Bm C D | Am B7 Em B7',
              lead=('theme', b, 'a a2 b c a a2 b c2'), echo=True, bass='octave', drums='drive',
              crash=True)
    t.section('riff', 'Em D C B7 | Em D C B7', lead=('riff', 'pedal16'), bass='octave',
              chords_on={'stabs': 'synco'}, drums='busy')
    t.section('dark', 'Am Am Em Em | C C B7 B7', lead=('held',), bass='long', arp='updown16',
              drums='heartbeat', roll=True)
    t.section('C', 'Em G Am B7 | Em G C B7 | Em G Am B7 | C Am B7 B7',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), harmony='third', bass='gallop',
              drums='gallop', crash=True)
    t.section('A2', 'Em Em C D | Em Em C B7 | Em Em C D | Am C B7 B7',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), harmony='third', bass='octave',
              drums='drive', crash=True)
    t.section('turn', 'C D B7 B7', lead=('riff', 'climb16'), bass='pedal', drums='busy', roll=True)
    return t


THEMES = {'battle_gen1': battle_gen1, 'arena_gen1': arena_gen1, 'elite4_gen1': elite4_gen1}
