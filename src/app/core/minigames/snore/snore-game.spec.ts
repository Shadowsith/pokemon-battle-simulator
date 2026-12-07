import { MinigameSession } from '../minigame-session';
import { NpcSeat } from '../seat-controller';
import { MinigameSetup, STEP_HZ, msToSteps } from '../minigame-types';
import { SNORE } from './snore-config';
import { SnoreGame, SnoreView } from './snore-game';
import { SnoreNpc } from './snore-npc';

const setup = (seed = 'snore'): MinigameSetup => ({
  seed,
  seats: [0, 1, 2, 3].map((slot) => ({ slot, species: 96, kind: slot === 0 ? 'local' : 'npc' })),
});

const tap = (g: SnoreGame, slot = 0) => {
  g.input({ slot, button: SNORE.button, kind: 'down', step: g.stepIndex });
  g.input({ slot, button: SNORE.button, kind: 'up', step: g.stepIndex });
};

const stepTo = (g: SnoreGame, step: number) => {
  const ev = [];
  while (g.stepIndex < step) ev.push(...g.step());
  return ev;
};

/** First step at which the pendulum is in the centre (periodMs/4 = 600 ms). */
const firstCentreStep = () => msToSteps(SNORE.periodMs / 4);

describe('SnoreGame', () => {
  it('the pendulum starts at the edge and crosses the centre every half period', () => {
    const g = new SnoreGame(setup());
    expect(g.pendulumAngleDeg(0)).toBeCloseTo(SNORE.maxAngleDeg, 5);
    expect(g.inCentreWindow(firstCentreStep())).toBeTrue();
    expect(g.inCentreWindow(0)).toBeFalse();
    expect(g.inCentreWindow(firstCentreStep() + msToSteps(SNORE.periodMs / 2))).toBeTrue();
    expect(g.view(0).pendulum.angleDeg).toBeCloseTo(SNORE.maxAngleDeg, 5);
  });

  it('a tap in the centre window snores: +1 and every other awake Pokémon falls asleep', () => {
    const g = new SnoreGame(setup());
    stepTo(g, firstCentreStep());
    tap(g, 0);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'snore' && e.slot === 0 && e.value === SNORE.scoreSnore)).toBeTrue();
    expect(ev.filter((e) => e.kind === 'sleep').map((e) => e.slot).sort()).toEqual([1, 2, 3]);
    const v = g.view(0);
    expect(v.scores[0]).toBe(SNORE.scoreSnore);
    expect(v.seats.filter((s) => s.asleep).map((s) => s.slot).sort()).toEqual([1, 2, 3]);
    expect(v.seats[0].asleep).toBeFalse();
    expect(g.stats(0).snores).toBe(1);
  });

  it('a tap outside the window puts the tapper itself to sleep and scores nothing', () => {
    const g = new SnoreGame(setup());
    tap(g, 0); // step 0: pendulum at the edge
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'selfSleep' && e.slot === 0)).toBeTrue();
    expect(ev.some((e) => e.kind === 'snore')).toBeFalse();
    expect(g.view(0).scores[0]).toBe(0);
    expect(g.view(0).seats[0].asleep).toBeTrue();
    expect(g.stats(0).selfSleeps).toBe(1);
  });

  it('a sleeping Pokémon wakes after wakeTaps mashes; taps while asleep do not snore', () => {
    const g = new SnoreGame(setup());
    tap(g, 0); // self-sleep at step 0
    g.step();
    expect(g.view(0).seats[0].asleep).toBeTrue();
    const centre = firstCentreStep();
    stepTo(g, centre);
    for (let i = 0; i < SNORE.wakeTaps - 1; i++) {
      tap(g, 0);
      stepTo(g, g.stepIndex + 4);
      expect(g.view(0).seats[0].asleep).toBeTrue();
      expect(g.view(0).scores[0]).toBe(0); // still asleep at the centre: no snore
    }
    tap(g, 0);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'wake' && e.slot === 0)).toBeTrue();
    expect(g.view(0).seats[0].asleep).toBeFalse();
    expect(g.view(0).scores[0]).toBe(0);
  });

  it('a sleeping Pokémon also wakes when the sleep time runs out', () => {
    const g = new SnoreGame(setup());
    tap(g, 0);
    const ev = stepTo(g, msToSteps(SNORE.sleepMaxMs) + 1);
    expect(ev.some((e) => e.kind === 'wake' && e.slot === 0)).toBeTrue();
    expect(g.view(0).seats[0].asleep).toBeFalse();
  });

  it('a snore does not re-sleep Pokémon that are already asleep', () => {
    const g = new SnoreGame(setup());
    stepTo(g, firstCentreStep());
    tap(g, 0); // sleeps 1..3
    g.step();
    const sleepsBefore = g.view(0).seats[1].wakeTapsLeft;
    stepTo(g, firstCentreStep() + msToSteps(SNORE.periodMs / 2));
    tap(g, 0); // snore again while they sleep
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'snore' && e.slot === 0)).toBeTrue();
    expect(ev.some((e) => e.kind === 'sleep')).toBeFalse();
    expect(g.view(0).seats[1].wakeTapsLeft).toBe(sleepsBefore);
    expect(g.view(0).scores[0]).toBe(2 * SNORE.scoreSnore);
  });

  it('ignores taps closer together than the minimum interval', () => {
    const g = new SnoreGame(setup());
    stepTo(g, firstCentreStep());
    tap(g, 0);
    tap(g, 0); // same step: ignored
    tap(g, 0); // same step: ignored
    expect(g.stats(0).snores).toBe(1);
    const ev = g.step();
    expect(ev.filter((e) => e.kind === 'snore' && e.slot === 0).length).toBe(1);
    expect(g.view(0).scores[0]).toBe(SNORE.scoreSnore);
  });

  it('ends after 45 s with an end event and a ranking', () => {
    const g = new SnoreGame(setup());
    let end = false;
    while (!g.finished) end = g.step().some((e) => e.kind === 'end') || end;
    expect(end).toBeTrue();
    expect(g.stepIndex).toBe(45 * STEP_HZ);
    expect(g.results().length).toBe(4);
  });

  it('four NPCs: same seed gives the same result; harder NPCs snore more', () => {
    const play = (seed: string, diff: 'easy' | 'hard') => {
      const g = new SnoreGame(setup(seed));
      const seats = [0, 1, 2, 3].map((s) => new NpcSeat<SnoreView>(new SnoreNpc(s, diff, seed)));
      new MinigameSession(g, seats).runToEnd();
      return [0, 1, 2, 3].map((s) => g.stats(s));
    };
    expect(play('a', 'hard')).toEqual(play('a', 'hard'));
    const snores = (xs: { snores: number }[]) => xs.reduce((a, b) => a + b.snores, 0);
    const selfSleeps = (xs: { selfSleeps: number }[]) => xs.reduce((a, b) => a + b.selfSleeps, 0);
    const hard = play('b', 'hard');
    const easy = play('b', 'easy');
    expect(snores(hard)).toBeGreaterThan(snores(easy));
    expect(selfSleeps(easy)).toBeGreaterThan(selfSleeps(hard));
  });
});
