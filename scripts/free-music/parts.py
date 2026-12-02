"""Accompaniment parts: bass lines, arpeggios, chord stabs/pads, drums and timpani."""
from song import BAR

DRUMS = {   # style: (kick, snare, hihat), one bar each; x = hit, o = soft hit
    'drive': ('x.......x.x.....', '....x.......x...', 'x.o.x.o.x.o.x.o.'),
    'busy': ('x..x..x...x..x..', '....x.......x..o', 'xoooxoooxoooxooo'),
    'half': ('x.........x.....', '........x.......', 'x.o.x.o.x.o.x.o.'),
    'four': ('x...x...x...x...', '....x.......x...', '..x...x...x...x.'),
    'march': ('x.......x.......', '..o.x.o.o.o.x.oo', 'x...x...x...x...'),
    'synco': ('x..x..x...x.....', '....x.......x...', 'x.x.x.x.x.x.x.x.'),
    'gallop': ('x..x..x.x..x..x.', '....x.......x...', 'xoo.xoo.xoo.xoo.'),
    'heartbeat': ('x..x............', '................', '................'),
    'rock': ('x.....x.x.......', '....x.......x...', 'x.x.x.x.x.x.x.x.'),
    'pulse': ('x...x...x...x...', '................', 'x.x.x.x.x.x.x.x.'),
    'hats': ('................', '................', 'x.o.x.o.x.o.x.o.'),
}
FILL = 'x.x.x.xxxxxxxxxx'


class Parts:
    def __init__(self, section):
        self.sec, self.tl = section, section.timeline

    # ------------------------------------------------------------ bass
    def bass(self, style, lo=31, hi=42):
        out = []
        tonic = min(range(lo, hi + 1), key=lambda m: (m % 12 != self.sec.key.tonic, m))
        for s, d, chord in self.tl.bar_spans():
            r = tonic if style == 'tonic8' else chord.bass(lo, hi)
            fifth = r + 7
            for k in range(0, d, 1):
                t, pos = s + k, (s + k) % BAR
                note = None
                if style in ('octave', 'pedal', 'tonic8', 'rock'):
                    if k % 2 == 0:
                        note = (r + 12 if style == 'octave' and (k // 2) % 2 else r, 2)
                        if style == 'rock' and pos >= 12:
                            note = (fifth, 2)
                elif style == 'gallop':
                    if pos % 4 in (0, 2, 3):
                        note = (r + (12 if pos % 4 == 3 else 0), 2 if pos % 4 == 0 else 1)
                elif style == 'synco':
                    if pos in (0, 3, 6, 8, 11, 14):
                        note = ({0: r, 3: r, 6: fifth, 8: r + 12, 11: r, 14: fifth}[pos], 2)
                elif style == 'walk':
                    if pos % 4 == 0:
                        note = ([r, r + 7, r + 12, r + 7][pos // 4], 4)
                elif style == 'long':
                    if k == 0:
                        note = (r, d)
                elif style == 'halves':
                    if pos % 8 == 0:
                        note = (r if pos == 0 else fifth, 8)
                else:
                    raise ValueError(f'unknown bass {style!r}')
                if note:
                    out.append((t, note[1], [note[0]], 1.0 if pos % 4 == 0 else 0.85))
        return out

    # ------------------------------------------------------------ arpeggios
    def arp(self, style, center=62):
        out = []
        shapes = {'up16': [0, 1, 2, 3], 'updown16': [0, 1, 2, 3, 2, 1],
                  'wide16': [0, 2, 3, 4], 'broken8': [0, 2, 1, 2], 'down16': [3, 2, 1, 0]}
        if style not in shapes:
            raise ValueError(f'unknown arp {style!r}')
        step = 2 if style == 'broken8' else 1
        for s, d, chord in self.tl.bar_spans():
            root = chord.bass(center - 6, center + 5)
            tones = sorted({root + i for i in chord.intervals[:3]} | {root + 12, root + 19})
            for k in range(0, d, step):
                note = tones[shapes[style][(k // step) % len(shapes[style])]]
                out.append((s + k, step, [note], 1.0 if (s + k) % 4 == 0 else 0.7))
        return out

    # ------------------------------------------------------------ chords
    def chords(self, style, center=64, size=3):
        hits = {'offbeat': [2, 6, 10, 14], 'synco': [0, 3, 6, 8, 11, 14], 'quarters': [0, 4, 8, 12],
                'hits': [0, 6], 'half': [0, 8], 'push': [0, 3, 6, 10, 12]}
        out = []
        for s, d, chord in (self.tl.spans if style == 'pad' else self.tl.bar_spans()):
            voice = chord.voicing(center, size)
            if style == 'pad':
                out.append((s, d, voice, 1.0))
                continue
            if style not in hits:
                raise ValueError(f'unknown chord style {style!r}')
            for k in range(d):
                pos = (s + k) % BAR
                if pos in hits[style]:
                    length = {'half': 7, 'hits': 4, 'quarters': 3}.get(style, 2)
                    out.append((s + k, length, voice, 1.0 if pos % 4 == 0 else 0.85))
        return out

    # ------------------------------------------------------------ drums
    def drums(self, style, fill=True):
        """{'kick': [...], 'snare': [...], 'hat': [...]}; the last bar becomes a snare fill."""
        kick, snare, hat = DRUMS[style]
        out = {'kick': [], 'snare': [], 'hat': []}
        bars = self.sec.steps // BAR
        for b in range(bars):
            last = fill and b == bars - 1 and bars > 1
            for role, line in (('kick', kick), ('snare', FILL if last else snare), ('hat', hat)):
                for k, c in enumerate(line):
                    if c == '.':
                        continue
                    vel = 0.6 if c == 'o' else 1.0
                    if last and role == 'snare':
                        vel = 0.5 + 0.5 * k / BAR
                    out[role].append((b * BAR + k, 1, None, vel))
        return out

    def timpani(self, lo=40, hi=51):
        return [(s, min(d, 8), [c.bass(lo, hi)], 1.0) for s, d, c in self.tl.spans]

    def roll(self, bars=1):
        start = self.sec.steps - bars * BAR
        return [(start + k, 1, None, 0.4 + 0.6 * k / (bars * BAR)) for k in range(bars * BAR)]
