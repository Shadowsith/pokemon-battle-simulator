"""Gen 3 / Hoenn: GBA sound, PSG squares plus DirectSound trumpet, strings, brass and timpani."""
from theme import GBA, GBA_MIX, Theme
from theory import Key

DUO = {'ds_lead': 0, 'lead': -12}    # trumpet theme, square an octave lower
SQ = {'lead': 0}


def battle_gen3():
    # Template: very fast (~198 BPM) trainer battle around C major / A minor with GBA brass.
    t = Theme('battle_gen3', 'Kampf (frei) Gen 3', 198, Key('A', 'minor'), 301, GBA, GBA_MIX)
    a = t.motif('4 4 2 2 4 | 8 4 4', shape='arch')
    b = t.motif('12 4 | 8 8', shape='rise')
    c = t.motif('2 2 2 2 4 4 | 12 4', shape='wave')
    t.section('intro', 'Am Am Am E', lead=('intro', 'chromatic'), harmony='third', bass='pedal',
              drums='synco', timpani=True, crash=True)
    t.section('A', 'Am Am F G | Am Am F E | Am Am F G | Dm Dm E E',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=SQ, bass='octave', drums='drive',
              chords_on={'brass': 'offbeat'}, crash=True)
    t.section('B', 'C G Am Em | F C Dm E | C G Am Em | F G E E',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=DUO, bass='octave', arp='up16',
              chords_on={'pad': 'pad'}, drums='drive', timpani=True, crash=True)
    t.section('riff', 'Am G F E | Am G F E', lead=('riff', 'pedal16'), lead_on=SQ, bass='octave',
              chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'F F G G | Em Em Am Am | F F G G | Dm Dm E E',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=SQ, harmony='third',
              bass='gallop', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('bridge', 'Dm Dm Am Am | Bb Bb E E', lead=('held', 'pickup'), lead_on={'ds_lead': 0},
              bass='halves', arp='updown16', chords_on={'pad': 'pad'}, drums='half', timpani=True,
              roll=True)
    t.section('A2', 'Am Am F G | Am Am F E | Am Am F G | Dm Dm E E',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on=DUO, echo=True, bass='octave',
              chords_on={'brass': 'offbeat'}, drums='drive', crash=True)
    t.section('riff2', 'Dm E Am C | Dm E F E', lead=('riff', 'arp16'), lead_on=SQ, bass='gallop',
              chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'F G Ab E', lead=('riff', 'climb16'), lead_on=SQ, bass='pedal', drums='busy',
              chords_on={'brass': 'half'}, roll=True)
    return t


def arena_gen3():
    # Template: driving C-major gym leader battle (~194 BPM) with strings and brass.
    t = Theme('arena_gen3', 'Arenaleiter (frei) Gen 3', 194, Key('C', 'major'), 302, GBA, GBA_MIX)
    a = t.motif('3 3 4 3 3 | 4 4 8', shape='rise')
    b = t.motif('4 4 8 | 12 4', shape='arch')
    c = t.motif('4 2 2 2 2 4 | 6 2 2 2 4', shape='wave')
    t.section('intro', 'C Bb Ab G', lead=('intro', 'fanfare'), lead_on=DUO, bass='long',
              chords_on={'brass': 'hits'}, drums='march', timpani=True, crash=True)
    t.section('A', 'C C F G | C C Ab G | C C F G | Am F G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=SQ, bass='octave', drums='drive',
              chords_on={'brass': 'offbeat'}, crash=True)
    t.section('B', 'F G Em Am | Dm G C C | F G Em Am | Ab Bb G G',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=DUO, bass='walk', arp='up16',
              chords_on={'pad': 'pad'}, drums='drive', timpani=True, crash=True)
    t.section('riff', 'C Bb F G | C Bb F G', lead=('riff', 'pedal16'), lead_on=SQ, bass='octave',
              chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'Am Am Em Em | F F C C | Dm Dm Am Am | F F G G',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=SQ, harmony='third',
              bass='gallop', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('bridge', 'F F G G | Ab Ab Bb Bb', lead=('held', 'pickup'), lead_on={'ds_lead': 0},
              bass='halves', arp='updown16', chords_on={'pad': 'pad'}, drums='half', timpani=True,
              roll=True)
    t.section('A2', 'C C F G | C C Ab G | C C F G | Am F G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on=DUO, echo=True, bass='octave',
              chords_on={'brass': 'offbeat'}, drums='drive', crash=True)
    t.section('riff2', 'F G Am Am | F G Bb G', lead=('riff', 'climb16'), lead_on=SQ,
              bass='gallop', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'F Ab Bb G', lead=('hits',), lead_on=DUO, bass='pedal', drums='busy',
              chords_on={'brass': 'push'}, roll=True)
    return t


def elite4_gen3():
    # Template: very fast (~210 BPM) D-minor Elite Four battle.
    t = Theme('elite4_gen3', 'Top-Vier (frei) Gen 3', 210, Key('D', 'minor'), 303, GBA, GBA_MIX)
    a = t.motif('3 3 2 4 4 | 3 3 2 8', shape='arch')
    b = t.motif('6 6 4 | 16', shape='rise')
    c = t.motif('8 2 2 4 | 3 3 2 8', shape='fall')
    t.section('intro', 'Dm Eb Dm Eb | Dm Eb A7 A7', lead=('intro', 'alarm'), lead_on=SQ,
              bass='pedal', chords_on={'pad': 'pad'}, drums='heartbeat', timpani=True, crash=True)
    t.section('A', 'Dm Dm Bb C | Dm Dm Bb A | Dm Dm Bb C | Gm Gm A A',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=SQ, bass='octave', drums='drive',
              chords_on={'brass': 'offbeat'}, crash=True)
    t.section('B', 'Bb C Am Dm | Bb C A A | Gm Am Bb C | Gm A Dm A',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=DUO, bass='octave', arp='up16',
              chords_on={'pad': 'pad'}, drums='drive', timpani=True, crash=True)
    t.section('riff', 'Dm C Bb A | Dm C Bb A', lead=('riff', 'pedal16'), lead_on=SQ, bass='octave',
              chords_on={'brass': 'synco'}, drums='busy')
    t.section('dark', 'Gm Gm Dm Dm | Eb Eb A A', lead=('held',), lead_on={'ds_lead': -12},
              bass='long', arp='updown16', chords_on={'pad': 'pad'}, drums='heartbeat',
              timpani=True, roll=True)
    t.section('C', 'Dm F Gm A | Dm F Bb A | Dm F Gm A | Bb Gm A A',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=SQ, harmony='third',
              bass='gallop', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('A2', 'Dm Dm Bb C | Dm Dm Bb A | Dm Dm Bb C | Gm Gm A A',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on=DUO, echo=True, bass='octave',
              chords_on={'brass': 'offbeat'}, drums='drive', crash=True)
    t.section('riff2', 'Gm A Dm Dm | Gm A Bb A', lead=('riff', 'trill'), lead_on=SQ,
              bass='gallop', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'Bb C Eb A', lead=('riff', 'climb16'), lead_on=SQ, bass='pedal',
              drums='busy', chords_on={'brass': 'half'}, roll=True)
    return t


THEMES = {'battle_gen3': battle_gen3, 'arena_gen3': arena_gen3, 'elite4_gen3': elite4_gen3}
