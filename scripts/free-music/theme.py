"""Theme: a Song built section by section from a palette of instrument roles."""
import random

from melody import MelodyWriter, Motif
from parts import Parts
from song import Section, Song


def track(channel, instrument, **opts):
    return {'channel': channel, 'instrument': instrument, **({'set': opts} if opts else {})}


PSG = {
    'lead': track('square1', 'square_battle_lead'),
    'harmony': track('square2', 'square_battle_harmony'),
    'arp': track('square2', 'square_arp'),
    'echo': track('square2', 'square_echo'),
    'stabs': track('square2', 'square_battle_harmony', gate=0.6),
    'bass': track('wave', 'wave_saw_bass'),
    'snare': track('noise', 'noise_snare'),
    'hat': track('noise', 'noise_hihat'),
    'roll': track('noise', 'noise_snare_tight'),
    'crash': track('noise', 'noise_crash'),
}
PSG_MIX = {'square1': 0.85, 'square2': 0.6, 'wave': 0.75, 'noise': 0.55, 'directsound': 0.6}

# Gen 3: the PSG band plus a small DirectSound section.
GBA = PSG | {
    'ds_lead': track('directsound', 'ds_trumpet', volume=0.32),
    'pad': track('directsound', 'ds_strings', volume=0.1),
    'brass': track('directsound', 'ds_brass', volume=0.12),
    'timpani': track('directsound', 'ds_timpani', volume=0.35),
    'kick': track('directsound', 'ds_kick', volume=0.5),
}
GBA_MIX = {'square1': 0.75, 'square2': 0.5, 'wave': 0.75, 'noise': 0.5, 'directsound': 0.7}

# Gen 4-6: an orchestra in front, the squares as support.
ORCH = GBA | {
    'ds_lead': track('directsound', 'ds_trumpet', volume=0.3),
    'ds_lead2': track('directsound', 'ds_horn', volume=0.24),
    'strings': track('directsound', 'ds_violin', volume=0.18),
    'ds_arp': track('directsound', 'ds_pizzicato', volume=0.2),
    'choir': track('directsound', 'ds_choir', volume=0.08),
    'low': track('directsound', 'ds_cello', volume=0.2),
    'tom': track('directsound', 'ds_tom', volume=0.3),
}
ORCH_MIX = {'square1': 0.6, 'square2': 0.42, 'wave': 0.7, 'noise': 0.5, 'directsound': 0.85}

CENTER = {'stabs': 66, 'harmony': 66, 'pad': 62, 'brass': 64, 'choir': 64, 'strings': 70,
          'arp': 62, 'ds_arp': 60}


class Theme(Song):
    def __init__(self, song_id, title, bpm, key, seed, palette, mix, lead_range=(64, 84),
                 loop=True):
        super().__init__(song_id, title, bpm, key, seed, dict(palette), dict(mix), loop)
        self.rng = random.Random(seed)
        self.lead_range = lead_range

    def motif(self, rhythm, steps=None, shape='arch'):
        return Motif.make(self.rng, rhythm, steps, shape)

    def section(self, name, chords, *, lead=None, lead_on=None, lead_range=None, harmony=None,
                echo=False, bass=None, arp=None, chords_on=None, drums=None, fill=True,
                timpani=False, crash=False, roll=False, transpose=0, instruments=None, low=None):
        """Add a section. lead: ('theme', motif, form) | ('held'[, 'pickup']) |
        ('riff', style) | ('intro', style) | ('hits', rhythm). lead_on: role -> octave shift
        in semitones (default {'lead': 0}). chords_on: role -> chord style."""
        sec = Section(self, name, chords, transpose)
        parts = Parts(sec)
        lo, hi = lead_range or self.lead_range
        mel = MelodyWriter(sec, lo, hi)
        line = []
        if lead:
            kind, *args = lead
            line = {'theme': lambda: mel.theme(args[0], args[1] if len(args) > 1 else 'a a2 b c'),
                    'held': lambda: mel.held(rhythm=args[0] if args else None),
                    'riff': lambda: mel.riff(args[0]),
                    'intro': lambda: mel.intro(args[0]),
                    'hits': lambda: mel.hits(0, sec.steps, *args)}[kind]()
        for role, shift in (lead_on or {'lead': 0}).items():
            sec.add(role, [(t, d, [p + shift for p in ps], v) for t, d, ps, v in line])
        if harmony and line:
            down = {'third': 2, 'sixth': 5, 'octave': 7}[harmony]
            sec.add('harmony', [(t, d, [mel.key.realize(mel.ladder[mel.index_of(ps[0]) - down],
                                                        sec.timeline.at(t))], v * 0.9)
                                for t, d, ps, v in line])
        if echo and line:
            sec.add('echo', [(t + 3, d, ps, v * 0.8) for t, d, ps, v in line])
        if bass:
            sec.add('bass', parts.bass(bass))
        if low:
            sec.add('low', parts.bass(low, 43, 54))
        if arp:
            for role, style in (arp.items() if isinstance(arp, dict) else [('arp', arp)]):
                sec.add(role, parts.arp(style, CENTER.get(role, 62)))
        for role, style in (chords_on or {}).items():
            sec.add(role, parts.chords(style, CENTER.get(role, 64)))
        if drums:
            for role, evs in parts.drums(drums, fill).items():
                sec.add(role, evs)
        if timpani:
            sec.add('timpani', parts.timpani())
        if crash:
            sec.add('crash', [(0, 16, None, 1.0)])
        if roll:
            sec.add('roll', parts.roll())
        sec.instrument.update(instruments or {})
        self.sections.append(sec)
        return sec
