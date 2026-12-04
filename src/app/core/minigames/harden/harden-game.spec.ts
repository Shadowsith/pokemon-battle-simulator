import { MinigameSession } from '../minigame-session';
import { NpcSeat } from '../seat-controller';
import { MinigameSetup, STEP_HZ, msToSteps } from '../minigame-types';
import { HARDEN } from './harden-config';
import { HardenGame, HardenView } from './harden-game';
import { HardenNpc } from './harden-npc';

const setup = (seed = 'rock'): MinigameSetup => ({
  seed,
  seats: [0, 1, 2, 3].map((slot) => ({ slot, species: 11, kind: slot === 0 ? 'local' : 'npc' })),
});

const press = (g: HardenGame, slot = 0) => g.input({ slot, button: HARDEN.button, kind: 'down', step: g.stepIndex });
const release = (g: HardenGame, slot = 0) => g.input({ slot, button: HARDEN.button, kind: 'up', step: g.stepIndex });
const stepTo = (g: HardenGame, step: number) => {
  const ev = [];
  while (g.stepIndex < step) ev.push(...g.step());
  return ev;
};

/** First real (non-decoy) rock in lane 0. */
const firstRock = (g: HardenGame) => g.rockPlan().find((r) => r.lane === 0 && !r.decoy)!;

describe('HardenGame', () => {
  it('rolls the same rock schedule for the same seed', () => {
    expect(new HardenGame(setup('x')).rockPlan()).toEqual(new HardenGame(setup('x')).rockPlan());
    expect(new HardenGame(setup('x')).rockPlan()).not.toEqual(new HardenGame(setup('y')).rockPlan());
  });

  it('every rock lands after its shadow and inside the round', () => {
    const g = new HardenGame(setup());
    for (const r of g.rockPlan()) {
      expect(r.impact).toBeGreaterThan(r.spawn);
      expect(r.impact).toBeLessThan(g.totalSteps);
    }
  });

  it('a rock on a soft Pokémon costs a point (never below 0) and stuns it', () => {
    const g = new HardenGame(setup());
    const rock = firstRock(g);
    const ev = stepTo(g, rock.impact + 1);
    expect(ev.some((e) => e.kind === 'hit' && e.slot === 0)).toBeTrue();
    expect(g.view(0).scores[0]).toBe(0);
    expect(g.view(0).seats[0].stunned).toBeTrue();
    press(g);
    expect(g.view(0).seats[0].hard).toBeFalse();
  });

  it('bracing early blocks for +1, bracing in the last 150 ms is perfect (+2)', () => {
    const early = new HardenGame(setup());
    const r1 = firstRock(early);
    stepTo(early, r1.impact - msToSteps(500));
    press(early);
    const ev1 = stepTo(early, r1.impact + 1);
    expect(ev1.find((e) => e.slot === 0 && (e.kind === 'block' || e.kind === 'perfect'))?.kind).toBe('block');
    expect(early.view(0).scores[0]).toBe(HARDEN.scoreBlock);

    const late = new HardenGame(setup());
    const r2 = firstRock(late);
    stepTo(late, r2.impact - 3);
    press(late);
    const ev2 = stepTo(late, r2.impact + 1);
    expect(ev2.some((e) => e.slot === 0 && e.kind === 'perfect')).toBeTrue();
    expect(late.view(0).scores[0]).toBe(HARDEN.scorePerfect);
  });

  it('the gauge drains while hard, runs empty into exhaustion and refills while soft', () => {
    const g = new HardenGame({ seed: 's', seats: [{ slot: 0, species: 11, kind: 'local' }] });
    press(g);
    let exhausted = false;
    for (let i = 0; i < STEP_HZ * 4 && !exhausted; i++) exhausted = g.step().some((e) => e.kind === 'exhausted');
    expect(exhausted).toBeTrue();
    const v = g.view(0).seats[0];
    expect(v.hard).toBeFalse();
    expect(v.exhausted).toBeTrue();
    release(g);
    press(g);
    expect(g.view(0).seats[0].hard).toBeFalse();
    stepTo(g, g.stepIndex + msToSteps(HARDEN.exhaustedMs) + STEP_HZ);
    expect(g.view(0).seats[0].gauge).toBeGreaterThan(0);
    press(g);
    expect(g.view(0).seats[0].hard).toBeTrue();
  });

  it('a decoy changes no score', () => {
    const g = new HardenGame(setup('decoys'));
    const decoy = g.rockPlan().find((r) => r.decoy);
    expect(decoy).toBeDefined();
    stepTo(g, decoy!.impact);
    const before = g.view(0).scores[decoy!.lane];
    const ev = g.step();
    expect(ev.some((e) => e.kind === 'decoy' && e.slot === decoy!.lane)).toBeTrue();
    // Only the decoy landed in that lane this step.
    if (!g.rockPlan().some((r) => r !== decoy && r.lane === decoy!.lane && r.impact === decoy!.impact)) {
      expect(g.view(0).scores[decoy!.lane]).toBe(before);
    }
  });

  it('the view shows only rocks whose shadow is visible', () => {
    const g = new HardenGame(setup());
    const rock = firstRock(g);
    stepTo(g, rock.spawn - 1);
    expect(g.view(0).rocks.some((r) => r.id === rock.id)).toBeFalse();
    stepTo(g, rock.spawn);
    const seen = g.view(0).rocks.find((r) => r.id === rock.id)!;
    expect(seen.progress).toBe(0);
    expect(seen.impactInMs).toBeGreaterThan(800);
  });

  it('NPCs block most rocks, hard NPCs better than easy ones, deterministic per seed', () => {
    const play = (seed: string, diff: 'easy' | 'hard') => {
      const g = new HardenGame(setup(seed));
      const seats = [0, 1, 2, 3].map((s) => new NpcSeat<HardenView>(new HardenNpc(s, diff, seed)));
      new MinigameSession(g, seats).runToEnd();
      return [0, 1, 2, 3].map((s) => g.stats(s));
    };
    expect(play('n', 'hard')).toEqual(play('n', 'hard'));
    const blocks = (xs: { blocks: number }[]) => xs.reduce((a, b) => a + b.blocks, 0);
    const hits = (xs: { hits: number }[]) => xs.reduce((a, b) => a + b.hits, 0);
    const hard = play('m', 'hard');
    expect(blocks(hard)).toBeGreaterThan(hits(hard) * 3);
    expect(blocks(hard) - hits(hard)).toBeGreaterThan(blocks(play('m', 'easy')) - hits(play('m', 'easy')));
  });
});
