"""Pitch, scale and chord basics for the free battle-music generator."""
import re

PC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
PC_NAME = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

MODES = {
    'major': [0, 2, 4, 5, 7, 9, 11],
    'minor': [0, 2, 3, 5, 7, 8, 10],
    'dorian': [0, 2, 3, 5, 7, 9, 10],
    'mixolydian': [0, 2, 4, 5, 7, 9, 10],
    'phrygian': [0, 1, 3, 5, 7, 8, 10],
}

QUALITIES = {
    '': [0, 4, 7], 'm': [0, 3, 7], '7': [0, 4, 7, 10], 'm7': [0, 3, 7, 10],
    'maj7': [0, 4, 7, 11], 'dim': [0, 3, 6], 'dim7': [0, 3, 6, 9], 'aug': [0, 4, 8],
    'sus4': [0, 5, 7], 'sus2': [0, 2, 7], '5': [0, 7], '6': [0, 4, 7, 9], 'm6': [0, 3, 7, 9],
}
CHORD_RE = re.compile(r'^([A-G])([#b]?)(maj7|dim7|dim|aug|sus4|sus2|m7|m6|m|7|6|5|)$')


def pc_of(name):
    return (PC[name[0]] + {'#': 1, 'b': -1}.get(name[1:2], 0)) % 12


def note_name(midi):
    return f'{PC_NAME[midi % 12]}{midi // 12 - 1}'


def nearest(pcs, target, lo=0, hi=127):
    """The midi note with a pitch class in `pcs` closest to `target`, inside lo..hi."""
    options = [m for m in range(lo, hi + 1) if m % 12 in pcs]
    return min(options, key=lambda m: (abs(m - target), m))


class Chord:
    """A chord symbol such as 'Am', 'E7', 'Bbmaj7' or 'Gsus4'."""

    def __init__(self, root, intervals, symbol):
        self.root, self.intervals, self.symbol = root, intervals, symbol

    @classmethod
    def parse(cls, symbol):
        m = CHORD_RE.match(symbol)
        if not m:
            raise ValueError(f'invalid chord {symbol!r}')
        return cls(pc_of(m.group(1) + m.group(2)), QUALITIES[m.group(3)], symbol)

    def transposed(self, semis):
        return Chord((self.root + semis) % 12, self.intervals, self.symbol) if semis else self

    @property
    def pcs(self):
        return {(self.root + i) % 12 for i in self.intervals}

    def raises(self, pc):
        """True when the chord tone `pc` sits above its scale neighbour (G# in E, C# in A)."""
        iv = (pc - self.root) % 12
        return iv in (4, 11, 8) or (iv == 0 and self.intervals[:3] == [0, 3, 6])

    def voicing(self, center, size=3):
        """Close-position chord tones around `center`."""
        tones = sorted({nearest({(self.root + i) % 12}, center, center - 6, center + 6)
                        for i in self.intervals[:size + 1]})
        return tones[:size] if len(tones) > size else tones

    def bass(self, lo=36, hi=47):
        return nearest({self.root}, (lo + hi) // 2, lo, hi)


class Key:
    def __init__(self, tonic, mode='minor'):
        self.tonic, self.mode = pc_of(tonic), mode

    def transposed(self, semis):
        k = Key('C', self.mode)
        k.tonic = (self.tonic + semis) % 12
        return k

    @property
    def scale(self):
        return [(self.tonic + i) % 12 for i in MODES[self.mode]]

    def ladder(self, lo, hi):
        """Scale notes in lo..hi; melodies move along it by index."""
        return [m for m in range(lo, hi + 1) if m % 12 in self.scale]

    def alteration(self, chord):
        """Semitone shift per scale pitch class over `chord`: a chord tone outside the key
        replaces its scale neighbour (G -> G# over E in A minor, C# -> C over C in D major)."""
        shift = {}
        for p in chord.pcs - set(self.scale):
            order = ((p - 1) % 12, (p + 1) % 12) if chord.raises(p) else ((p + 1) % 12, (p - 1) % 12)
            for cand in order:
                if cand in self.scale and cand not in chord.pcs and cand not in shift:
                    shift[cand] = (p - cand + 6) % 12 - 6
                    break
        return shift

    def realize(self, midi, chord):
        """A ladder note as it sounds over `chord`."""
        return midi + self.alteration(chord).get(midi % 12, 0)
