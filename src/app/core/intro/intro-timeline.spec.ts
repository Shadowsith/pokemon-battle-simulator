import { MOVE_LIBRARY } from '../models/move.model';
import { CUSTOM_MOVE_ANIMATIONS } from '../services/move-animation/moves';
import {
  INTRO_BARS,
  INTRO_BPM,
  INTRO_CUES,
  INTRO_END_MS,
  INTRO_PAIRS,
  INTRO_REDUCED_START_MS,
  STEPS_PER_BAR,
  barMs,
  beatAt,
  pickIntroPair,
} from './intro-timeline';

/** Steps of one pattern text ("A5:1 r:2 C4+E4:4@0.8"). */
function patternSteps(text: string): number {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .reduce((sum, tok) => sum + Number(/:(\d+)/.exec(tok)?.[1] ?? 0), 0);
}

interface ThemeJson {
  bpm: number;
  loop: boolean;
  patterns: Record<string, string>;
  tracks: { name: string; sequence: { pattern: string; repeat?: number }[] }[];
}

describe('intro timeline', () => {
  it('lays the bars on 160 BPM: 1.5 s per bar, 12 s in total', () => {
    expect(barMs(1)).toBe(1500);
    expect(barMs(2, 2)).toBe(3750);
    expect(INTRO_END_MS).toBe(12_000);
    expect(INTRO_REDUCED_START_MS).toBe(9000);
  });

  it('switches the beats on the bar lines', () => {
    expect(beatAt(-5)).toBe('iris');
    expect(beatAt(0)).toBe('iris');
    expect(beatAt(1499)).toBe('iris');
    expect(beatAt(1500)).toBe('wide');
    expect(beatAt(3000)).toBe('faceoff');
    expect(beatAt(4499)).toBe('faceoff');
    expect(beatAt(4500)).toBe('shoulder');
    expect(beatAt(7499)).toBe('shoulder');
    expect(beatAt(7500)).toBe('lunge');
    expect(beatAt(9000)).toBe('flash');
    expect(beatAt(10_499)).toBe('flash');
    expect(beatAt(10_500)).toBe('logo');
    expect(beatAt(20_000)).toBe('logo');
  });

  it('has the cues in order, ending at 12 s', () => {
    const at = Object.fromEntries(INTRO_CUES.map((c) => [c.id, c.at]));
    expect(at).toEqual({
      cryA: 3000,
      cryB: 3750,
      attackA: 5250,
      attackB: 7500,
      shake: 8250,
      flash: 9000,
      logo: 10_500,
      end: 12_000,
    });
    const times = INTRO_CUES.map((c) => c.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('picks a listed pair, sometimes swapped', () => {
    const first = INTRO_PAIRS[0];
    const last = INTRO_PAIRS[INTRO_PAIRS.length - 1];
    expect(pickIntroPair(() => 0)).toEqual(first);
    expect(pickIntroPair(() => 0.99)).toEqual({ a: last.b, b: last.a });
  });

  it('matches the bpm and length of intro_clash.json', async () => {
    const res = await fetch('assets/sounds/music/free/midi/intro_clash.json');
    expect(res.ok).withContext('intro_clash.json is served').toBeTrue();
    const theme = (await res.json()) as ThemeJson;
    expect(theme.bpm).toBe(INTRO_BPM);
    expect(theme.loop).toBeFalse();
    expect(theme.tracks.length).toBeGreaterThan(0);
    for (const track of theme.tracks) {
      const steps = track.sequence.reduce(
        (sum, e) => sum + patternSteps(theme.patterns[e.pattern]) * (e.repeat ?? 1),
        0,
      );
      expect(steps).withContext(track.name).toBe(INTRO_BARS * STEPS_PER_BAR);
    }
  });

  it('has a front and a back sprite for every Pokémon of every pair', async () => {
    const ids = INTRO_PAIRS.flatMap((p) => [p.a.id, p.b.id]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      for (const url of [`assets/sprites/showdown/${id}.gif`, `assets/sprites/showdown/back/${id}.gif`]) {
        const res = await fetch(url, { method: 'HEAD' });
        expect(res.ok).withContext(url).toBeTrue();
      }
    }
  });

  it('lets every Pokémon attack with a strong, animated move of its primary type that it can learn', async () => {
    const [speciesRes, movesRes, learnsetsRes] = await Promise.all([
      fetch('assets/data/species-gen6.json'),
      fetch('assets/data/moves-gen6.json'),
      fetch('assets/data/learnsets-gen6.json'),
    ]);
    const species = (await speciesRes.json()) as { num: number; id: string; types: string[] }[];
    const moves = (await movesRes.json()) as Record<string, { type: string; bp: number }>;
    const learnsets = (await learnsetsRes.json()) as Record<string, string[]>;
    const byNumber = new Map(species.map((s) => [s.num, s]));

    for (const pokemon of INTRO_PAIRS.flatMap((p) => [p.a, p.b])) {
      const where = `${pokemon.name} (${pokemon.id}) attacks with ${pokemon.attack}`;
      const entry = byNumber.get(pokemon.id);
      expect(entry).withContext(where).toBeDefined();
      expect(entry!.types[0]).withContext(where).toBe(pokemon.types[0]);

      const move = MOVE_LIBRARY.find((m) => m.showdownId === pokemon.attack);
      expect(move).withContext(where).toBeDefined();
      expect(move!.type).withContext(where).toBe(pokemon.types[0]);
      expect(learnsets[entry!.id] ?? []).withContext(where).toContain(pokemon.attack);
      expect(moves[pokemon.attack]?.bp ?? 0).withContext(where).toBeGreaterThanOrEqual(80);
      expect(CUSTOM_MOVE_ANIMATIONS[pokemon.attack]).withContext(`${where}: hand-made animation`).toBeDefined();
    }
  });
});
