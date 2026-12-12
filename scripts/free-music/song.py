"""Song assembly: sections of note events -> gba-synth song JSON.

An event is (start_step, length, pitches, velocity); pitches is a list of midi notes,
or None for an unpitched hit. One step is a sixteenth note, a bar has 16 steps.
"""
import random
import zlib

from theory import Chord, note_name

BAR = 16


class Timeline:
    """Chords of a section. Bars are separated by spaces, '|' is ignored, '-' repeats the
    previous chord, and 'Am,F' splits a bar (two chords: 8+8 steps, three: 6+6+4)."""

    SPLITS = {1: [16], 2: [8, 8], 3: [6, 6, 4], 4: [4, 4, 4, 4]}

    def __init__(self, text, transpose=0):
        self.spans, step, prev = [], 0, None
        for bar in text.replace('|', ' ').split():
            parts = bar.split(',')
            for sym, dur in zip(parts, self.SPLITS[len(parts)]):
                chord = prev if sym == '-' else Chord.parse(sym).transposed(transpose)
                if self.spans and self.spans[-1][2] is chord:
                    s, d, _ = self.spans[-1]
                    self.spans[-1] = (s, d + dur, chord)
                else:
                    self.spans.append((step, dur, chord))
                prev, step = chord, step + dur
        self.steps = step

    @property
    def bars(self):
        return self.steps // BAR

    def at(self, step):
        for s, d, c in self.spans:
            if s <= step < s + d:
                return c
        return self.spans[-1][2]

    def bar_spans(self):
        """Spans cut at every bar line, for parts that restart each bar."""
        out = []
        for s, d, c in self.spans:
            while d > 0:
                cut = min(d, BAR - s % BAR)
                out.append((s, cut, c))
                s, d = s + cut, d - cut
        return out


class Section:
    """One part of a song (intro, A, B, bridge ...) with its chords and arrangement."""

    def __init__(self, song, name, chords, transpose=0, **opts):
        self.song, self.name, self.opts = song, name, opts
        self.key = song.key.transposed(transpose)
        self.timeline = Timeline(chords, transpose)
        self.steps = self.timeline.steps
        self.rng = random.Random(zlib.crc32(f'{song.id}:{name}:{song.seed}'.encode()))
        self.events = {}       # role -> [event]
        self.instrument = {}   # role -> preset override for this section

    def add(self, role, events):
        if role not in self.song.tracks:
            return
        self.events.setdefault(role, []).extend(e for e in events if e[0] < self.steps)


class Song:
    def __init__(self, song_id, title, bpm, key, seed, tracks, mix, loop=True):
        self.loop = loop
        self.id, self.title, self.bpm, self.key, self.seed = song_id, title, bpm, key, seed
        self.tracks, self.mix = tracks, mix   # tracks: role -> {channel, instrument, set?}
        self.sections = []

    @property
    def seconds(self):
        return sum(s.steps for s in self.sections) * 60 / self.bpm / 4

    def to_json(self):
        patterns, names = {'empty': f'r:{BAR}'}, {f'r:{BAR}': 'empty'}

        def pattern(text):
            if text not in names:
                names[text] = f'p{len(patterns)}'
                patterns[names[text]] = text
            return names[text]

        tracks = []
        for role, spec in self.tracks.items():
            seq, used = [], False
            for sec in self.sections:
                evs = sec.events.get(role)
                if not evs:
                    seq.append({'pattern': 'empty', 'repeat': sec.steps // BAR})
                    continue
                used = True
                entry = {'pattern': pattern(to_pattern(evs, sec.steps))}
                if role in sec.instrument:
                    entry['instrument'] = sec.instrument[role]
                seq.append(entry)
            if used:
                track = {'name': role, 'channel': spec['channel'], 'instrument': spec['instrument'],
                         'sequence': merge_empty(seq)}
                if spec.get('set'):
                    track['set'] = spec['set']
                tracks.append(track)
        return {'title': self.title, 'bpm': self.bpm, 'loop': self.loop, 'mix': self.mix,
                'patterns': patterns, 'tracks': tracks}


def merge_empty(seq):
    out = []
    for e in seq:
        if out and e.get('pattern') == 'empty' and out[-1].get('pattern') == 'empty':
            out[-1]['repeat'] += e['repeat']
        else:
            out.append(dict(e))
    return out


def to_pattern(events, steps):
    """Events of one track -> pattern text. Overlapping notes are cut short."""
    events = sorted((e for e in events if e[1] > 0), key=lambda e: e[0])
    toks, pos = [], 0
    for i, (start, length, pitches, vel) in enumerate(events):
        if start < pos:
            continue
        end = min(start + length, steps)
        for nxt in events[i + 1:]:
            if nxt[0] > start:
                end = min(end, nxt[0])
                break
        if start > pos:
            toks.append(f'r:{start - pos}')
        name = 'x' if pitches is None else '+'.join(note_name(p) for p in sorted(set(pitches)))
        vel = max(0.05, min(1.0, vel))
        toks.append(f'{name}:{end - start}' + ('' if vel >= 0.999 else f'@{vel:.2f}'))
        pos = end
    if pos < steps:
        toks.append(f'r:{steps - pos}')
    return ' '.join(toks)
