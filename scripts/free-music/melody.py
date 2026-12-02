"""Lead lines: motif-based themes, riffs, long-note lines and intro figures."""
from song import BAR


def parse_rhythm(text):
    """'4 2 2 r4 8' -> [4, 2, 2, -4, 8] (negative = rest). '|' is ignored."""
    return [-int(t[1:]) if t[0] == 'r' else int(t) for t in text.replace('|', ' ').split()]


def take(rhythm, steps):
    """The first `steps` of a rhythm (the last value is cut to fit)."""
    out, pos = [], 0
    for d in rhythm:
        if pos >= steps:
            break
        part = min(abs(d), steps - pos)
        out.append(part if d > 0 else -part)
        pos += part
    return out


def notes_in(rhythm):
    return sum(1 for d in rhythm if d > 0)


class Motif:
    """A rhythm (usually two bars) plus the scale steps between its notes."""

    def __init__(self, rhythm, steps):
        self.rhythm, self.steps = rhythm, steps
        self.length = sum(abs(d) for d in rhythm)

    @classmethod
    def make(cls, rng, rhythm_text, steps=None, shape='arch'):
        rhythm = parse_rhythm(rhythm_text)
        n = notes_in(rhythm) - 1
        if steps is None:
            steps = []
            for i in range(n):
                rising = {'arch': i < n * 0.55, 'fall': i < n * 0.2, 'rise': i < n * 0.8,
                          'wave': (i // 3) % 2 == 0}[shape]
                pool = [1, 1, 2, 1, 3, -1] if rising else [-1, -1, -2, -1, -3, 1]
                steps.append(rng.choice(pool))
        return cls(rhythm, list(steps))


class MelodyWriter:
    """Writes a lead line for one section, moving along the key's scale ladder."""

    def __init__(self, section, lo, hi):
        self.sec, self.key, self.tl = section, section.key, section.timeline
        self.lo, self.hi = lo, hi
        self.ladder = self.key.ladder(lo - 14, hi + 14)
        self.home = self.index_of((lo + hi) // 2 - 2)
        self.last = self.home

    # ------------------------------------------------------------ helpers
    def index_of(self, midi):
        return min(range(len(self.ladder)), key=lambda i: abs(self.ladder[i] - midi))

    def sound(self, idx, step):
        chord = self.tl.at(step)
        return self.key.realize(self.ladder[idx], chord)

    def chord_tone(self, idx, step, avoid_root=False):
        """Nearest ladder index that is a chord tone at `step`."""
        chord = self.tl.at(step)
        for dist in range(0, 5):
            for cand in (idx - dist, idx + dist):
                if 0 <= cand < len(self.ladder) and self.sound(cand, step) % 12 in chord.pcs:
                    if avoid_root and self.sound(cand, step) % 12 == chord.root and dist < 4:
                        continue
                    return cand
        return idx

    def fit(self, idx):
        while self.ladder[idx] > self.hi:
            idx -= 2
        while self.ladder[idx] < self.lo:
            idx += 2
        return idx

    def phrase(self, rhythm, steps, start, anchor, end_on=None):
        """Notes of `rhythm` starting at ladder index `anchor`, then moving by `steps`.
        Long notes and notes on half-bar lines land on chord tones."""
        out, t, idx, si, first, sign, prev = [], start, anchor, 0, True, 1, None
        last_note = max((i for i, d in enumerate(rhythm) if d > 0), default=-1)
        for i, d in enumerate(rhythm):
            if d < 0:
                t -= d
                continue
            move = 0
            if not first:
                move = sign * (steps[si] if si < len(steps) else -1)
                si += 1
                # Mirror the contour when it runs out of the register.
                if not self.lo <= self.ladder[idx + move] <= self.hi:
                    sign, move = -sign, -move
                idx += move
            first = False
            idx = self.fit(idx)
            if t % 8 == 0 or d >= 6:
                idx = self.chord_tone(idx, t)
                if idx == prev and move:     # snapping must not swallow the move
                    idx = self.chord_tone(self.fit(idx + (2 if move > 0 else -2)), t)
            prev = idx
            if i == last_note and end_on:
                idx = self.target(idx, t, end_on)
            vel = 1.0 if t % 4 == 0 else 0.85
            out.append((t, d, [self.sound(idx, t)], vel))
            t += d
        self.last = idx
        return out

    def target(self, idx, step, kind):
        chord = self.tl.at(step)
        want = {'root': {chord.root}, 'open': chord.pcs - {chord.root}}[kind]
        for dist in range(0, 6):
            for cand in (idx - dist, idx + dist):
                if 0 <= cand < len(self.ladder) and self.lo <= self.ladder[cand] <= self.hi \
                        and self.sound(cand, step) % 12 in want:
                    return cand
        return idx

    # ------------------------------------------------------------ themes
    def theme(self, motif, form, start=0, shift=0):
        """Units of `motif`: a (statement), a2 (sequence on the new chord, changed ending),
        b (first half twice, climbing), b2 (first half, then inverted), c (cadence to the
        root), c2 (open cadence), r (rest)."""
        out, t, L, H = [], start, motif.length, motif.length // 2
        head = take(motif.rhythm, H)
        head_steps = motif.steps[:max(0, notes_in(head) - 1)]
        anchor = self.chord_tone(self.home + shift, t)
        for unit in form.split():
            if unit == 'r':
                pass
            elif unit == 'a':
                anchor = self.chord_tone(self.home + shift, t)
                out += self.phrase(motif.rhythm, motif.steps, t, anchor)
            elif unit == 'a2':
                anchor = self.chord_tone(anchor + self.sec.rng.choice([1, -1, 2]), t)
                steps = motif.steps[:-2] + [-s for s in motif.steps[-2:]]
                out += self.phrase(motif.rhythm, steps, t, anchor)
            elif unit in ('b', 'b2'):
                a = self.chord_tone(self.home + shift + self.sec.rng.choice([0, 1, 2]), t)
                out += self.phrase(head, head_steps, t, a)
                if unit == 'b':
                    out += self.phrase(head, head_steps, t + H, self.chord_tone(a + 2, t + H))
                else:
                    out += self.phrase(head, [-s for s in head_steps], t + H,
                                       self.chord_tone(a + 3, t + H))
            elif unit in ('c', 'c2'):
                a = self.chord_tone(self.last, t)
                out += self.phrase(head, head_steps, t, a)
                tail = [H - 2, -2] if unit == 'c' else [H]
                out += self.phrase(tail, [], t + H, self.chord_tone(self.last - 1, t + H),
                                   end_on='root' if unit == 'c' else 'open')
            else:
                raise ValueError(f'unknown theme unit {unit!r}')
            t += L
        return out

    def held(self, start=0, steps=None, rhythm=None):
        """A soaring line of long notes: one per chord, voice-led, with a pickup before
        each chord change when `rhythm` is 'pickup'."""
        out, idx = [], self.chord_tone(self.home + 2, start)
        end = start + (steps or self.sec.steps)
        for s, d, _ in self.tl.spans:
            if s < start or s >= end:
                continue
            idx = self.chord_tone(self.fit(idx + self.sec.rng.choice([1, -1, 0, 2, -2])), s)
            if rhythm == 'pickup' and d >= 8:
                out.append((s, d - 2, [self.sound(idx, s)], 1.0))
                nxt = self.fit(idx + self.sec.rng.choice([1, -1]))
                out.append((s + d - 2, 2, [self.sound(nxt, s + d - 2)], 0.8))
                idx = nxt
            else:
                out.append((s, d, [self.sound(idx, s)], 1.0))
        return out

    # ------------------------------------------------------------ riffs
    def riff(self, style, start=0, steps=None):
        out = []
        end = start + (steps or self.sec.steps)
        for s, d, chord in self.tl.bar_spans():
            if s < start or s >= end:
                continue
            pedal = self.index_of(chord.bass(self.lo, self.lo + 11))
            pedal = self.chord_tone(pedal, s)
            for k in range(d):
                t = s + k
                if style == 'pedal16':
                    idx = pedal if k % 2 == 0 else pedal + 7 - (k // 2) % 7
                elif style == 'arp16':
                    idx = pedal + [0, 2, 4, 7, 9, 7, 4, 2][k % 8]
                elif style == 'climb16':
                    idx = pedal + [0, 1, 2, 3, 4, 3, 2, 1][k % 8] + (k // 8) * 2
                elif style == 'trill':
                    idx = self.chord_tone(pedal + 4, s) + (k % 2)
                else:
                    raise ValueError(f'unknown riff {style!r}')
                if self.sound(idx, t) > self.hi + 5:
                    idx -= 7
                out.append((t, 1, [self.sound(idx, t)], 1.0 if k % 4 == 0 else 0.75))
        return out

    # ------------------------------------------------------------ intros
    def intro(self, style):
        """Generic battle-intro figures over the section's chords."""
        out, steps, top = [], self.sec.steps, self.ladder[self.index_of(self.hi - 3)]
        tonic = min((m for m in range(self.lo, self.hi + 1) if m % 12 == self.key.tonic),
                    key=lambda m: abs(m - top))
        if style == 'chromatic':
            for k in range(steps - 2 * BAR):
                out.append((k, 1, [tonic - k % BAR], 1.0 if k % 4 == 0 else 0.8))
            out += self.hits(steps - 2 * BAR, 2 * BAR)
        elif style == 'alarm':
            for s, d, chord in self.tl.bar_spans():
                if s >= steps - BAR:
                    break
                r = chord.bass(self.lo, self.lo + 11)
                out += [(s + k, 1, [r + 12 * (k % 2)], 1.0 if k % 4 == 0 else 0.8) for k in range(d)]
            out += self.hits(steps - BAR, BAR)
        elif style == 'fanfare':
            for s, d, chord in self.tl.spans:
                tones = [t for t in range(self.lo, self.hi + 1) if t % 12 in chord.pcs][:6]
                if d >= 8:
                    out += [(s + 2 * i, 2, [t], 0.9) for i, t in enumerate(tones[:3])]
                    out.append((s + 6, d - 6, [tones[min(3, len(tones) - 1)]], 1.0))
                else:
                    out.append((s, d, [tones[-1]], 1.0))
        elif style == 'hits':
            out += self.hits(0, steps)
        elif style == 'rise':
            for k in range(steps - BAR):
                idx = self.index_of(self.lo) + (k // 2) % 12
                out.append((k, 1, [self.sound(self.fit(idx), k)], 0.6 + 0.4 * k / steps))
            out += self.hits(steps - BAR, BAR)
        else:
            raise ValueError(f'unknown intro {style!r}')
        return out

    def hits(self, start, steps, rhythm='3 3 4 2 4'):
        """Chord hits with the top note in the lead register."""
        out, t = [], start
        while t < start + steps:
            for d in parse_rhythm(rhythm):
                if t >= start + steps:
                    break
                chord = self.tl.at(t)
                top = max(m for m in range(self.lo, self.hi - 4) if m % 12 in chord.pcs)
                out.append((t, min(d, 2), [top], 1.0))
                t += d
        return out
