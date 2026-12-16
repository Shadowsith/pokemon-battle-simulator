import {
  SimulationStatsCollector,
  convergence,
  emptyStats,
  mergeStats,
  monKey,
  rate,
  runEnds,
  turnBuckets,
  wilsonInterval,
  type FightRecord,
} from './simulation-stats';

function fight(stage: number, outcome: FightRecord['outcome'], turns: number): FightRecord {
  return {
    stage,
    outcome,
    turns,
    player: [
      { dexId: 6, hpFraction: outcome === 'win' ? 0.5 : 0, fainted: outcome !== 'win', kos: 2, moves: { flamethrower: 3 } },
      { dexId: 9, hpFraction: 0, fainted: true, kos: 1, moves: { surf: 2 } },
    ],
    opponents: [{ dexId: 3, fainted: outcome === 'win' }],
  };
}

describe('SimulationStatsCollector', () => {
  it('counts fights, runs and per-Pokémon numbers', () => {
    const c = new SimulationStatsCollector(2);
    c.recordFight(fight(0, 'win', 10));
    c.recordFight(fight(1, 'loss', 20));
    c.recordRun('l');
    c.recordFight(fight(0, 'win', 12));
    c.recordFight(fight(1, 'win', 8));
    c.recordRun('w');
    const s = c.snapshot();

    expect(s.runs).toBe(2);
    expect(s.wins).toBe(1);
    expect(s.battles).toBe(4);
    expect(s.turns).toBe(50);
    expect(s.outcomes).toBe('lw');
    expect(s.stages[0]).toEqual({ reached: 2, won: 2, timeouts: 0, turns: 22, survivors: 2 });
    expect(s.stages[1]).toEqual({ reached: 2, won: 1, timeouts: 0, turns: 28, survivors: 1 });
    const glurak = s.mons[monKey(0, 6)];
    expect(glurak.fights).toBe(4);
    expect(glurak.faints).toBe(1);
    expect(glurak.kos).toBe(8);
    expect(glurak.moves['flamethrower']).toBe(12);
    expect(s.opponents['3']).toEqual({ dexId: 3, fights: 4, faints: 3 });
    expect(runEnds(s)).toEqual([0, 1]);
  });

  it('snapshots are independent copies', () => {
    const c = new SimulationStatsCollector(1);
    const before = c.snapshot();
    c.recordFight(fight(0, 'win', 5));
    expect(before.battles).toBe(0);
  });
});

describe('mergeStats', () => {
  it('sums parts and keeps the run order of the outcomes', () => {
    const a = new SimulationStatsCollector(1);
    a.recordFight(fight(0, 'win', 5));
    a.recordRun('w');
    const b = new SimulationStatsCollector(1);
    b.recordFight(fight(0, 'timeout', 300));
    b.recordRun('t');
    const m = mergeStats([a.snapshot(), b.snapshot()]);
    expect(m.runs).toBe(2);
    expect(m.timeouts).toBe(1);
    expect(m.outcomes).toBe('wt');
    expect(m.stages[0].timeouts).toBe(1);
    expect(m.turnHistogram['300']).toBe(1);
    expect(m.mons[monKey(1, 9)].fights).toBe(2);
  });

  it('merges nothing into empty stats', () => {
    expect(mergeStats([emptyStats(3)])).toEqual(emptyStats(3));
  });
});

describe('derived numbers', () => {
  it('rate is 0 for an empty whole', () => {
    expect(rate(3, 0)).toBe(0);
    expect(rate(1, 4)).toBe(0.25);
  });

  it('wilsonInterval brackets the rate and stays in 0..1', () => {
    const [lo, hi] = wilsonInterval(50, 100);
    expect(lo).toBeLessThan(0.5);
    expect(hi).toBeGreaterThan(0.5);
    const [lo0, hi0] = wilsonInterval(0, 10);
    expect(lo0).toBe(0);
    expect(hi0).toBeGreaterThan(0);
    expect(wilsonInterval(10, 10)[1]).toBe(1);
  });

  it('convergence samples the running win rate and ends on the final rate', () => {
    const pts = convergence('wlwl'.repeat(250), 100);
    expect(pts.length).toBeLessThanOrEqual(101);
    expect(pts[pts.length - 1]).toEqual([1000, 0.5]);
    expect(convergence('')).toEqual([]);
  });

  it('turnBuckets groups rounds', () => {
    const s = emptyStats(1);
    s.turnHistogram = { '3': 1, '4': 2, '12': 5 };
    expect(turnBuckets(s, 5)).toEqual([[0, 3], [10, 5]]);
  });
});
