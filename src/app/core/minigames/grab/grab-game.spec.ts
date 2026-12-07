import { MinigameSession } from '../minigame-session';
import { NpcSeat } from '../seat-controller';
import { MinigameSetup, STEP_HZ, msToSteps } from '../minigame-types';
import { GRAB } from './grab-config';
import { GrabGame, GrabReveal, GrabView } from './grab-game';
import { GrabNpc } from './grab-npc';

const setup = (seed = 'grab'): MinigameSetup => ({
  seed,
  seats: [0, 1, 2, 3].map((slot) => ({ slot, species: 133, kind: slot === 0 ? 'local' : 'npc' })),
});

const tap = (g: GrabGame, slot = 0) => {
  g.input({ slot, button: GRAB.button, kind: 'down', step: g.stepIndex });
  g.input({ slot, button: GRAB.button, kind: 'up', step: g.stepIndex });
};

const stepTo = (g: GrabGame, step: number) => {
  const ev = [];
  while (g.stepIndex < step && !g.finished) ev.push(...g.step());
  return ev;
};

const firstReveal = (g: GrabGame, decoy: boolean): GrabReveal =>
  g.revealPlan().find((r) => r.lane === 0 && r.decoy === decoy)!;

describe('GrabGame', () => {
  it('rolls the same reveal schedule for the same seed and keeps reveals inside the round', () => {
    expect(new GrabGame(setup('x')).revealPlan()).toEqual(new GrabGame(setup('x')).revealPlan());
    expect(new GrabGame(setup('x')).revealPlan()).not.toEqual(new GrabGame(setup('y')).revealPlan());
    const g = new GrabGame(setup());
    for (const r of g.revealPlan()) {
      expect(r.close).toBeGreaterThan(r.open);
      expect(r.close).toBeLessThanOrEqual(g.totalSteps);
    }
    expect(g.revealPlan().some((r) => r.decoy)).toBeTrue();
    expect(g.revealPlan().some((r) => !r.decoy)).toBeTrue();
  });

  it('tapping an open berry grabs it: +1', () => {
    const g = new GrabGame(setup());
    const r = firstReveal(g, false);
    stepTo(g, r.open + 2);
    tap(g, 0);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'grab' && e.slot === 0 && e.value === GRAB.scoreBerry)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(GRAB.scoreBerry);
    expect(g.stats(0).grabs).toBe(1);
    expect(g.view(0).reveals.find((x) => x.id === r.id)!.grabbed).toBeTrue();
  });

  it('tapping a decoy costs a point (never below 0) and stuns the seat', () => {
    const g = new GrabGame(setup());
    const r = firstReveal(g, true);
    stepTo(g, r.open + 2);
    tap(g, 0);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'zap' && e.slot === 0 && e.value === GRAB.scoreDecoy)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(0);
    expect(g.view(0).seats[0].stunned).toBeTrue();
    expect(g.stats(0).zaps).toBe(1);
    // While stunned, taps do nothing.
    const r2 = g.revealPlan().find((x) => x.lane === 0 && !x.decoy && x.open > r.close)!;
    stepTo(g, Math.min(r2.open + 2, g.stepIndex + msToSteps(GRAB.stunMs) - 1));
    const before = g.view(0).scores[0];
    tap(g, 0);
    g.step();
    expect(g.view(0).scores[0]).toBe(before);
  });

  it('a tap with no open cover whiffs and grabs nothing', () => {
    const g = new GrabGame(setup());
    tap(g, 0); // step 0: lead-in, nothing open
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'whiff' && e.slot === 0)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(0);
    expect(g.revealPlan().some((r) => r.grabbed)).toBeFalse();
  });

  it('a reveal can be grabbed only once; later taps whiff', () => {
    const g = new GrabGame(setup());
    const r = firstReveal(g, false);
    stepTo(g, r.open + 2);
    tap(g, 0);
    g.step();
    stepTo(g, r.open + 6);
    tap(g, 0);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'whiff' && e.slot === 0)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(GRAB.scoreBerry);
    expect(g.stats(0).grabs).toBe(1);
  });

  it('ignores taps closer together than the minimum interval', () => {
    const g = new GrabGame(setup());
    const r = firstReveal(g, false);
    stepTo(g, r.open + 2);
    tap(g, 0);
    tap(g, 0); // same step: ignored
    expect(g.stats(0).grabs).toBe(1);
    const ev = g.step();
    expect(ev.filter((e) => e.kind === 'grab' && e.slot === 0).length).toBe(1);
  });

  it('the view shows only open covers with their time until close', () => {
    const g = new GrabGame(setup());
    const r = firstReveal(g, false);
    stepTo(g, r.open - 1);
    expect(g.view(0).reveals.some((x) => x.id === r.id)).toBeFalse();
    stepTo(g, r.open);
    const seen = g.view(0).reveals.find((x) => x.id === r.id)!;
    expect(seen.progress).toBe(0);
    expect(seen.msUntilClose).toBeGreaterThan(0);
    stepTo(g, r.close);
    expect(g.view(0).reveals.some((x) => x.id === r.id)).toBeFalse();
  });

  it('ends after 45 s with an end event and a ranking', () => {
    const g = new GrabGame(setup());
    let end = false;
    while (!g.finished) end = g.step().some((e) => e.kind === 'end') || end;
    expect(end).toBeTrue();
    expect(g.stepIndex).toBe(45 * STEP_HZ);
    expect(g.results().length).toBe(4);
  });

  it('four NPCs: same seed gives the same result; harder NPCs grab more and zap less', () => {
    const play = (seed: string, diff: 'easy' | 'hard') => {
      const g = new GrabGame(setup(seed));
      const seats = [0, 1, 2, 3].map((s) => new NpcSeat<GrabView>(new GrabNpc(s, diff, seed)));
      new MinigameSession(g, seats).runToEnd();
      return [0, 1, 2, 3].map((s) => g.stats(s));
    };
    expect(play('a', 'hard')).toEqual(play('a', 'hard'));
    const grabs = (xs: { grabs: number }[]) => xs.reduce((a, b) => a + b.grabs, 0);
    const zaps = (xs: { zaps: number }[]) => xs.reduce((a, b) => a + b.zaps, 0);
    const hard = play('b', 'hard');
    const easy = play('b', 'easy');
    expect(grabs(hard)).toBeGreaterThan(grabs(easy));
    expect(zaps(hard)).toBeLessThan(zaps(easy));
  });
});
