"""App themes that belong to no generation: one-shot jingles (Theme(loop=False))."""
from theme import GBA, GBA_MIX, Theme
from theory import Key

SQ = {'lead': 0}


def hit(sec, steps, vel=1.0, length=3, roles=('brass', 'ds_lead'), center=64):
    """Full chord hit on the given steps, written directly so it lands exactly on the beat."""
    for role in roles:
        sec.add(role, [(s, length, sec.timeline.at(s).voicing(center + (12 if role == 'ds_lead' else 0)), vel)
                       for s in steps])


def intro_clash():
    # App start intro: 8 bars at 160 BPM = 12.0 s, D minor, then a ring-out tail (no loop).
    t = Theme('intro_clash', 'Intro (frei)', 160, Key('D', 'minor'), 811, GBA, GBA_MIX, loop=False)
    m = t.motif('4 4 8', shape='rise')
    # bar 1, 0.0 s: quiet pad and a timpani roll into bar 2
    t.section('intro', 'Dm', chords_on={'pad': 'pad'}, roll=True)
    # bar 2, 1.5 s: drums and bass come in with the lead's first motif
    t.section('wide', 'Dm', lead=('theme', m, 'a'), lead_on=SQ, bass='octave', drums='pulse',
              chords_on={'pad': 'pad'}, fill=False)
    # bar 3, 3.0 s: two chord hits on beats 1 and 3 (3.0 s and 3.75 s), rests between
    face = t.section('faceoff', 'Bb', chords_on={'pad': 'pad'})
    hit(face, [0, 8], length=3)
    face.add('timpani', [(0, 4, [38], 1.0), (8, 4, [38], 1.0)])
    # bars 4-5, 4.5 s: tension, pedal bass, rising 16th arp, snare roll in the last bar
    t.section('tension', 'Gm A', bass='pedal', arp='up16', drums='half', fill=False,
              chords_on={'pad': 'pad'}, roll=True)
    # bar 6, 7.5 s: climbing riff, crash on beat 3 (8.25 s)
    lunge = t.section('lunge', 'Gm', lead=('riff', 'climb16'), lead_on=SQ, bass='pedal',
                      drums='busy', fill=False, chords_on={'pad': 'pad'})
    lunge.add('crash', [(8, 8, None, 1.0)])
    lunge.add('timpani', [(8, 4, [43], 1.0)])
    # bar 7, 9.0 s: full-band hit on the downbeat, then a held chord
    flash = t.section('flash', 'A', chords_on={'pad': 'pad'}, bass='long', timpani=True)
    hit(flash, [0], length=16, center=62)
    flash.add('crash', [(0, 16, None, 1.0)])
    flash.add('kick', [(0, 2, None, 1.0)])
    # bar 8, 10.5 s: tonic stinger on step 0, nothing after it so the tail rings out
    logo = t.section('logo', 'Dm')
    hit(logo, [0], length=16, center=62)
    logo.add('pad', [(0, 16, logo.timeline.at(0).voicing(62), 1.0)])
    logo.add('timpani', [(0, 8, [38], 1.0)])
    logo.add('crash', [(0, 16, None, 1.0)])
    logo.add('bass', [(0, 16, [38], 1.0)])
    return t


THEMES = {'intro_clash': intro_clash}
