import { FixedStepClock } from './minigame-clock';
import { MINIGAMES, minigameById, soloSetup } from './minigame-registry';
import { MinigameRng } from './minigame-rng';
import { MinigameSession } from './minigame-session';
import { STEP_MS } from './minigame-types';
import { NpcSeat } from './seat-controller';
import { rankSeats } from './results';

describe('minigame core', () => {
  it('ranks by score with shared places for ties', () => {
    const seats = [0, 1, 2, 3].map((slot) => ({ slot, species: 1, kind: 'npc' as const }));
    expect(rankSeats(seats, [5, 9, 5, 1]).map((r) => [r.slot, r.place])).toEqual([
      [1, 1],
      [0, 2],
      [2, 2],
      [3, 4],
    ]);
  });

  it('the clock turns elapsed time into whole steps and caps a long stall', () => {
    const c = new FixedStepClock();
    expect(c.advance(STEP_MS * 2.5)).toBe(2);
    expect(c.advance(STEP_MS * 0.5)).toBe(1);
    expect(c.advance(10_000)).toBe(15);
    expect(c.advance(-5)).toBe(0);
  });

  it('the rng state can be saved and restored', () => {
    const r = new MinigameRng('seed');
    r.next();
    const saved = r.save();
    const a = [r.next(), r.next()];
    r.restore(saved);
    expect([r.next(), r.next()]).toEqual(a);
  });

  it('registry ids are unique and every pool has at least four species', () => {
    expect(new Set(MINIGAMES.map((g) => g.id)).size).toBe(MINIGAMES.length);
    for (const g of MINIGAMES) expect(g.speciesPool.length).toBeGreaterThanOrEqual(4);
    expect(minigameById('nope')).toBeUndefined();
  });

  it('solo setup: the player in slot 0, three NPCs with other species', () => {
    for (const def of MINIGAMES) {
      const s = soloSetup(def, def.speciesPool[0], 'x');
      expect(s.seats.map((x) => x.kind)).toEqual(['local', 'npc', 'npc', 'npc']);
      expect(new Set(s.seats.map((x) => x.species)).size).toBe(4);
    }
  });

  for (const def of MINIGAMES) {
    it(`${def.id}: snapshot + restore mid-round gives the same result as never pausing`, () => {
      const setup = soloSetup(def, def.speciesPool[0], 'snap');
      const npcs = () => [0, 1, 2, 3].map((s) => new NpcSeat(def.createNpc(s, 'normal', 'snap')));

      const straight = def.create(setup);
      new MinigameSession(straight, npcs()).runToEnd();

      const paused = def.create(setup);
      const seats = npcs();
      const session = new MinigameSession(paused, seats);
      for (let i = 0; i < 600; i++) session.stepOnce();
      const snap = paused.snapshot();
      const resumed = def.create(setup);
      resumed.restore(snap);
      new MinigameSession(resumed, seats).runToEnd();

      expect(resumed.results()).toEqual(straight.results());
    });
  }
});
