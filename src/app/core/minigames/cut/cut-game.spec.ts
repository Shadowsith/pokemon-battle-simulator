import { MinigameSession } from '../minigame-session';
import { NpcSeat } from '../seat-controller';
import { MinigameSetup, STEP_HZ } from '../minigame-types';
import { CUT } from './cut-config';
import { CutGame, CutLog, CutView } from './cut-game';
import { CutNpc } from './cut-npc';

const setup = (seed = 'cut'): MinigameSetup => ({
  seed,
  seats: [0, 1, 2, 3].map((slot) => ({ slot, species: 123, kind: slot === 0 ? 'local' : 'npc' })),
});

const tap = (g: CutGame, slot = 0) => {
  g.input({ slot, button: CUT.button, kind: 'down', step: g.stepIndex });
  g.input({ slot, button: CUT.button, kind: 'up', step: g.stepIndex });
};

const stepTo = (g: CutGame, step: number) => {
  const ev = [];
  while (g.stepIndex < step) ev.push(...g.step());
  return ev;
};

/** First log of lane 0. */
const firstLog = (g: CutGame): CutLog => g.logPlan().find((l) => l.lane === 0)!;

describe('CutGame', () => {
  it('rolls the same log schedule for the same seed and logs stay inside the round', () => {
    expect(new CutGame(setup('x')).logPlan()).toEqual(new CutGame(setup('x')).logPlan());
    expect(new CutGame(setup('x')).logPlan()).not.toEqual(new CutGame(setup('y')).logPlan());
    const g = new CutGame(setup());
    for (const l of g.logPlan()) {
      expect(l.target).toBeGreaterThan(l.spawn);
      expect(l.exit).toBeGreaterThan(l.target);
      expect(l.target).toBeLessThan(g.totalSteps);
    }
  });

  it('a tap exactly at the mark is a perfect cut (+2)', () => {
    const g = new CutGame(setup());
    const log = firstLog(g);
    stepTo(g, log.target);
    tap(g, 0);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'perfect' && e.slot === 0 && e.value === CUT.scorePerfect)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(CUT.scorePerfect);
    expect(g.stats(0).perfects).toBe(1);
  });

  it('score falls with the distance to the mark: good (+1), miss (0), whiff', () => {
    const dist = (offsetMs: number, seed: string) => {
      const g = new CutGame(setup(seed));
      const log = firstLog(g);
      stepTo(g, log.target + Math.round(offsetMs / (1000 / STEP_HZ)));
      tap(g, 0);
      return g.step().map((e) => e.kind);
    };
    expect(dist(Math.round(CUT.goodMs / 2), 'a')).toContain('cut');
    expect(dist(Math.round((CUT.goodMs + CUT.whiffMs) / 2), 'b')).toContain('miss');
    expect(dist(Math.round(CUT.whiffMs + 200), 'c')).toContain('whiff');
  });

  it('a tap with no log near whiffs and consumes no log', () => {
    const g = new CutGame(setup());
    tap(g, 0); // step 0: first log has not even spawned
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'whiff' && e.slot === 0)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(0);
    expect(g.logPlan().some((l) => l.cut)).toBeFalse();
  });

  it('each log can be cut only once', () => {
    const g = new CutGame(setup());
    const log = firstLog(g);
    stepTo(g, log.target);
    tap(g, 0);
    g.step();
    stepTo(g, log.target + 4); // past the debounce, still near the same mark
    tap(g, 0); // the log is already cut: whiffs
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'whiff' && e.slot === 0)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(CUT.scorePerfect);
    expect(g.stats(0).perfects).toBe(1);
  });

  it('ignores taps closer together than the minimum interval', () => {
    const g = new CutGame(setup());
    const log = firstLog(g);
    stepTo(g, log.target);
    tap(g, 0);
    tap(g, 0); // same step: ignored
    expect(g.stats(0).perfects).toBe(1);
    const ev = g.step();
    expect(ev.filter((e) => e.kind === 'perfect' && e.slot === 0).length).toBe(1);
  });

  it('the view shows only visible logs with their time to the mark', () => {
    const g = new CutGame(setup());
    const log = firstLog(g);
    stepTo(g, log.spawn - 1);
    expect(g.view(0).logs.some((l) => l.id === log.id)).toBeFalse();
    stepTo(g, log.spawn);
    const seen = g.view(0).logs.find((l) => l.id === log.id)!;
    expect(seen.progress).toBe(0);
    expect(seen.timeToMarkMs).toBeGreaterThan(0);
    stepTo(g, log.target);
    expect(g.view(0).logs.find((l) => l.id === log.id)!.timeToMarkMs).toBe(0);
  });

  it('ends after 45 s with an end event and a ranking', () => {
    const g = new CutGame(setup());
    let end = false;
    while (!g.finished) end = g.step().some((e) => e.kind === 'end') || end;
    expect(end).toBeTrue();
    expect(g.stepIndex).toBe(45 * STEP_HZ);
    expect(g.results().length).toBe(4);
  });

  it('four NPCs: same seed gives the same result; harder NPCs score more', () => {
    const play = (seed: string, diff: 'easy' | 'hard') => {
      const g = new CutGame(setup(seed));
      const seats = [0, 1, 2, 3].map((s) => new NpcSeat<CutView>(new CutNpc(s, diff, seed)));
      new MinigameSession(g, seats).runToEnd();
      return [0, 1, 2, 3].map((s) => g.stats(s));
    };
    expect(play('a', 'hard')).toEqual(play('a', 'hard'));
    const points = (xs: { perfects: number; cuts: number }[]) =>
      xs.reduce((a, b) => a + b.perfects * CUT.scorePerfect + b.cuts * CUT.scoreGood, 0);
    expect(points(play('b', 'hard'))).toBeGreaterThan(points(play('b', 'easy')));
  });
});
