import { MinigameSession } from '../minigame-session';
import { NpcSeat } from '../seat-controller';
import { MinigameSetup, STEP_HZ } from '../minigame-types';
import { STAMPEDE } from './stampede-config';
import { StampedeGame, StampedeMember, StampedeView } from './stampede-game';
import { StampedeNpc } from './stampede-npc';

const setup = (seed = 'stampede'): MinigameSetup => ({
  seed,
  seats: [0, 1, 2, 3].map((slot) => ({ slot, species: 25, kind: slot === 0 ? 'local' : 'npc' })),
});

const tap = (g: StampedeGame, slot = 0) => {
  g.input({ slot, button: STAMPEDE.button, kind: 'down', step: g.stepIndex });
  g.input({ slot, button: STAMPEDE.button, kind: 'up', step: g.stepIndex });
};

const stepTo = (g: StampedeGame, step: number) => {
  const ev = [];
  while (g.stepIndex < step) ev.push(...g.step());
  return ev;
};

/** Steps to wait between two counted taps (the debounce window). */
const GAP = Math.ceil(STAMPEDE.minTapIntervalMs / (1000 / STEP_HZ));

/** `n` debounced taps of one seat, one debounce window apart. */
const tapN = (g: StampedeGame, slot: number, n: number) => {
  for (let i = 0; i < n; i++) {
    tap(g, slot);
    for (let s = 0; s < GAP; s++) g.step();
  }
};

/**
 * `counts[slot]` taps per seat, spread evenly over the whole round (one tap
 * every GAP steps would still be far inside the debounce; this also keeps
 * every tap before the reveal on the last step).
 */
const tapSeats = (g: StampedeGame, counts: number[]) => {
  const ev = [];
  const rounds = Math.max(...counts);
  const chunk = Math.floor((g.totalSteps - 2) / rounds);
  for (let i = 0; i < rounds; i++) {
    counts.forEach((c, slot) => {
      if (i < c) tap(g, slot);
    });
    for (let s = 0; s < chunk; s++) ev.push(...g.step());
  }
  return ev;
};

/** All target-species members of the parade. */
const targets = (g: StampedeGame): StampedeMember[] => g.paradePlan().filter((m) => m.species === g.target);

describe('StampedeGame', () => {
  it('rolls the same parade for the same seed, a different one otherwise', () => {
    expect(new StampedeGame(setup('x')).paradePlan()).toEqual(new StampedeGame(setup('x')).paradePlan());
    expect(new StampedeGame(setup('x')).paradePlan()).not.toEqual(new StampedeGame(setup('y')).paradePlan());
  });

  it('the parade stays inside the round and carries the target species a few times', () => {
    const g = new StampedeGame(setup());
    const plan = g.paradePlan();
    expect(plan.length).toBeGreaterThan(15);
    for (const m of plan) {
      expect(m.spawn).toBeGreaterThanOrEqual(0);
      expect(m.exit).toBeGreaterThan(m.spawn);
      expect(m.exit).toBeLessThanOrEqual(g.totalSteps);
      expect((STAMPEDE.speciesPool as readonly number[]).includes(m.species)).toBeTrue();
    }
    expect(g.realCount).toBeGreaterThanOrEqual(STAMPEDE.minTarget);
    expect(g.realCount).toBeLessThanOrEqual(STAMPEDE.maxTarget);
    expect(targets(g).length).toBe(g.realCount);
  });

  it('every tap raises the seat count; taps inside the debounce are ignored', () => {
    const g = new StampedeGame(setup());
    tap(g, 0);
    expect(g.view(0).scores[0]).toBe(1);
    tap(g, 0); // same step: ignored
    expect(g.view(0).scores[0]).toBe(1);
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'tap' && e.slot === 0 && e.value === 1)).toBeTrue();
  });

  it('the tap count is the raw count until the reveal, and the answer stays hidden', () => {
    const g = new StampedeGame(setup());
    tapN(g, 0, 5);
    expect(g.view(0).scores[0]).toBe(5);
    expect(g.view(0).actual).toBeNull();
  });

  it('the reveal rates by closeness; an exact count adds the bonus and wins', () => {
    const g = new StampedeGame(setup());
    const n = g.realCount;
    // Seat 0 counts exactly, seat 1 is off by half the answer, seat 2 taps wildly.
    tapSeats(g, [n, Math.floor(n / 2), 40, 0]);
    const ev = stepTo(g, g.totalSteps);
    expect(ev.some((e) => e.kind === 'reveal' && e.value === n)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(STAMPEDE.countBase + STAMPEDE.exactBonus);
    expect(g.view(0).scores[1]).toBe(STAMPEDE.countBase - Math.ceil(n / 2));
    expect(g.view(0).actual).toBe(n);
    const places = new Map(g.results().map((r) => [r.slot, r.place]));
    expect(places.get(0)).toBe(1);
    expect(places.get(1)!).toBeGreaterThan(1);
  });

  it('two exact counters tie for the first place', () => {
    const g = new StampedeGame(setup());
    tapSeats(g, [g.realCount, g.realCount, 0, 0]);
    stepTo(g, g.totalSteps);
    const places = new Map(g.results().map((r) => [r.slot, r.place]));
    expect(places.get(0)).toBe(1);
    expect(places.get(1)).toBe(1);
  });

  it('a far-off count scores nothing at all', () => {
    const g = new StampedeGame(setup());
    tapSeats(g, [STAMPEDE.countBase + g.realCount + 5, 0, 0, 0]);
    stepTo(g, g.totalSteps);
    expect(g.view(0).scores[0]).toBe(0);
  });

  it('the view shows only visible members of the shared parade', () => {
    const g = new StampedeGame(setup());
    const first = g.paradePlan()[0];
    stepTo(g, first.spawn - 1);
    expect(g.view(0).members.some((m) => m.id === first.id)).toBeFalse();
    stepTo(g, first.spawn);
    const v0 = g.view(0);
    const v3 = g.view(3);
    expect(v0.members.some((m) => m.id === first.id)).toBeTrue();
    expect(v0.members).toEqual(v3.members); // one parade behind all lanes
    expect(v0.targetSpecies).toBe(g.target);
    stepTo(g, first.exit);
    expect(g.view(0).members.some((m) => m.id === first.id)).toBeFalse();
  });

  it('ends after 45 s with an end event and a ranking', () => {
    const g = new StampedeGame(setup());
    let end = false;
    while (!g.finished) end = g.step().some((e) => e.kind === 'end') || end;
    expect(end).toBeTrue();
    expect(g.stepIndex).toBe(45 * STEP_HZ);
    expect(g.results().length).toBe(4);
  });

  it('four NPCs: same seed gives the same result; a hard brain miscounts less than an easy one', () => {
    const play = (seed: string, diff: 'easy' | 'hard') => {
      const g = new StampedeGame(setup(seed));
      const seats = [0, 1, 2, 3].map((s) => new NpcSeat<StampedeView>(new StampedeNpc(s, diff, seed)));
      new MinigameSession(g, seats).runToEnd();
      return [0, 1, 2, 3].map((s) => g.stats(s).taps);
    };
    expect(play('a', 'hard')).toEqual(play('a', 'hard'));
    const err = (taps: number[]) => taps.map((t) => Math.abs(t - new StampedeGame(setup('b')).realCount));
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    expect(sum(err(play('b', 'hard')))).toBeLessThan(sum(err(play('b', 'easy'))));
  });
});
