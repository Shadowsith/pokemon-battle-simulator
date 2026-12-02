"""Gen 6 / Kalos: modern orchestral rock, rock beat and driving low strings under brass."""
from theme import ORCH, ORCH_MIX, Theme, track
from theory import Key

KALOS = ORCH | {'kick': track('directsound', 'ds_kick', volume=0.6),
                'low': track('directsound', 'ds_cello', volume=0.24, gate=0.8)}
TRUMPET = {'ds_lead': 0, 'lead': -12}
HORNS = {'strings': 0, 'ds_lead2': -12}
RIFF = {'strings': 0, 'lead': -12}


def battle_gen6():
    # Template: long (~5 min), heroic trainer battle (~180 BPM) around C major / A minor.
    t = Theme('battle_gen6', 'Kampf (frei) Gen 6', 180, Key('A', 'minor'), 601, KALOS, ORCH_MIX)
    a = t.motif('6 2 4 4 | 4 4 8', shape='rise')
    b = t.motif('6 6 4 | 16', shape='arch')
    c = t.motif('2 2 4 2 2 4 | 4 4 4 4', shape='wave')
    t.section('intro', 'Am Am F F | G G E E', lead=('intro', 'rise'), lead_on=RIFF, bass='rock',
              low='rock', chords_on={'choir': 'pad'}, drums='pulse', timpani=True, crash=True)
    t.section('A', 'Am F C G | Am F E E | Am F C G | Dm F E E',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, bass='rock', low='rock',
              chords_on={'brass': 'push'}, drums='rock', crash=True)
    t.section('B', 'F G Am Am | F G C E | F G Am Em | F G E E',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=HORNS, bass='octave',
              arp={'ds_arp': 'broken8'}, chords_on={'choir': 'pad'}, drums='rock', timpani=True,
              crash=True)
    t.section('riff', 'Am G F E | Am G F E', lead=('riff', 'pedal16'), lead_on=RIFF, bass='rock',
              low='rock', chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'C G Am F | C G F E | C G Am F | Dm E Am E',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, harmony='third',
              bass='gallop', low='halves', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('bridge', 'F F C C | Dm Dm E E', lead=('held', 'pickup'), lead_on={'ds_lead2': 0},
              bass='long', low='long', chords_on={'choir': 'pad'}, drums='heartbeat',
              timpani=True, roll=True)
    t.section('A2', 'Am F C G | Am F E E | Am F C G | Dm F E E', transpose=2,
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'ds_lead': 0, 'strings': 0, 'lead': -12},
              harmony='third', bass='rock', low='rock', chords_on={'brass': 'push'}, drums='rock',
              crash=True)
    t.section('riff2', 'Dm E Am Am | Dm E F E', lead=('riff', 'arp16'), lead_on=RIFF,
              bass='gallop', low='rock', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'F F G G | Bb Bb E E', lead=('riff', 'climb16'), lead_on=RIFF, bass='rock',
              chords_on={'brass': 'half', 'choir': 'pad'}, drums='busy', timpani=True, roll=True)
    return t


def arena_gen6():
    # Template: long (~5 min) F-major gym leader battle at a broader ~150 BPM.
    t = Theme('arena_gen6', 'Arenaleiter (frei) Gen 6', 150, Key('F', 'major'), 602, KALOS,
              ORCH_MIX, lead_range=(65, 86))
    a = t.motif('4 2 2 2 2 4 | 6 2 2 2 4', shape='rise')
    b = t.motif('8 8 | 4 4 4 4', shape='arch')
    c = t.motif('4 4 2 2 4 | 8 4 4', shape='wave')
    t.section('intro', 'F Eb Bb C', lead=('intro', 'fanfare'), lead_on=TRUMPET, bass='long',
              low='long', chords_on={'brass': 'hits'}, drums='march', timpani=True, crash=True)
    t.section('A', 'F F Eb Bb | F F Bb C | F F Eb Bb | Dm Bb C C',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, bass='rock', low='rock',
              chords_on={'brass': 'push'}, drums='rock', crash=True)
    t.section('B', 'Bb C Am Dm | Bb C F F | Gm Am Bb C | Gm Bb C C',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=HORNS, bass='walk',
              arp={'ds_arp': 'broken8'}, chords_on={'choir': 'pad'}, drums='rock', timpani=True,
              crash=True)
    t.section('riff', 'F Eb Bb C | F Eb Bb C', lead=('riff', 'pedal16'), lead_on=RIFF,
              bass='rock', low='rock', chords_on={'brass': 'synco'}, drums='busy')
    t.section('C', 'Dm Dm Bb Bb | F F C C | Dm Dm Bb Bb | Gm Gm A A',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, harmony='third',
              bass='gallop', low='halves', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('bridge', 'Bb Bb C C | Db Db Eb Eb', lead=('held', 'pickup'), lead_on={'ds_lead2': 0},
              bass='long', low='long', chords_on={'choir': 'pad'}, drums='half', timpani=True,
              roll=True)
    t.section('A2', 'F F Eb Bb | F F Bb C | F F Eb Bb | Dm Bb C C',
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'ds_lead': 0, 'strings': 0, 'lead': -12},
              harmony='third', bass='rock', low='rock', chords_on={'brass': 'push'}, drums='rock',
              crash=True)
    t.section('turn', 'Bb C Db C', lead=('hits',), lead_on=TRUMPET, bass='rock',
              chords_on={'brass': 'push', 'choir': 'pad'}, drums='busy', timpani=True, roll=True)
    return t


def elite4_gen6():
    # Template: long (~5 min) Elite Four battle (~180 BPM); here a dramatic C minor.
    t = Theme('elite4_gen6', 'Top-Vier (frei) Gen 6', 180, Key('C', 'minor'), 603, KALOS, ORCH_MIX)
    a = t.motif('2 2 2 2 4 4 | 12 4', shape='arch')
    b = t.motif('12 4 | 8 8', shape='rise')
    c = t.motif('8 2 2 4 | 3 3 2 8', shape='fall')
    t.section('intro', 'Cm Db Cm Db | Cm Db G7 G7', lead=('intro', 'alarm'), lead_on=RIFF,
              bass='tonic8', low='rock', chords_on={'choir': 'pad'}, drums='heartbeat',
              timpani=True, crash=True)
    t.section('A', 'Cm Ab Fm G | Cm Ab Db G | Cm Ab Fm G | Fm Db G G',
              lead=('theme', a, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, bass='rock', low='rock',
              chords_on={'brass': 'push'}, drums='rock', crash=True)
    t.section('B', 'Ab Bb Eb Cm | Ab Bb G G | Fm G Ab Bb | Db Bb G G',
              lead=('theme', b, 'a a2 b c a a2 b c2'), lead_on=HORNS, bass='octave',
              arp={'ds_arp': 'broken8'}, chords_on={'choir': 'pad'}, drums='rock', timpani=True,
              crash=True)
    t.section('riff', 'Cm Bb Ab G | Cm Bb Ab G', lead=('riff', 'trill'), lead_on=RIFF,
              bass='rock', low='rock', chords_on={'brass': 'synco'}, drums='busy')
    t.section('dark', 'Fm Fm Cm Cm | Db Db G G', lead=('held',), lead_on={'ds_lead2': 0},
              bass='long', low='long', chords_on={'choir': 'pad'}, drums='heartbeat', timpani=True,
              roll=True)
    t.section('C', 'Eb Bb Cm Ab | Eb Bb Ab G | Eb Bb Cm Ab | Fm G Cm G',
              lead=('theme', c, 'a a2 b c a a2 b2 c2'), lead_on=TRUMPET, harmony='third',
              bass='gallop', low='halves', chords_on={'pad': 'pad'}, drums='gallop', crash=True)
    t.section('A2', 'Cm Ab Fm G | Cm Ab Db G | Cm Ab Fm G | Fm Db G G', transpose=1,
              lead=('theme', a, 'a a2 b c a a2 b2 c'), lead_on={'ds_lead': 0, 'strings': 0, 'lead': -12},
              harmony='third', bass='rock', low='rock', chords_on={'brass': 'push'}, drums='rock',
              crash=True)
    t.section('riff2', 'Fm G Cm Cm | Fm G Ab G', lead=('riff', 'pedal16'), lead_on=RIFF,
              bass='gallop', low='rock', chords_on={'brass': 'hits'}, drums='gallop', timpani=True)
    t.section('turn', 'Ab Bb Db G', lead=('riff', 'climb16'), lead_on=RIFF, bass='tonic8',
              chords_on={'brass': 'half', 'choir': 'pad'}, drums='busy', timpani=True, roll=True)
    return t


THEMES = {'battle_gen6': battle_gen6, 'arena_gen6': arena_gen6, 'elite4_gen6': elite4_gen6}
