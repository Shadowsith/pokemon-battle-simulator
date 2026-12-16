import type {
  SimMonStats,
  SimOpponentStats,
  SimRunOutcome,
  SimStageStats,
  SimulationStats,
} from './simulation.model';

/** A fresh, empty statistics object for a scenario with `stageCount` fights. */
export function emptyStats(stageCount: number): SimulationStats {
  return {
    runs: 0,
    wins: 0,
    timeouts: 0,
    battles: 0,
    turns: 0,
    turnHistogram: {},
    stages: Array.from({ length: stageCount }, () => emptyStage()),
    mons: {},
    opponents: {},
    outcomes: '',
  };
}

function emptyStage(): SimStageStats {
  return { reached: 0, won: 0, timeouts: 0, turns: 0, survivors: 0 };
}

/** Key of a player Pokémon in {@link SimulationStats.mons}: party slot and species. */
export function monKey(slot: number, dexId: number): string {
  return `${slot}-${dexId}`;
}

/** What one fight contributes to the statistics. */
export interface FightRecord {
  stage: number;
  outcome: 'win' | 'loss' | 'timeout';
  turns: number;
  /** The player's party at the end of the fight. */
  player: {
    dexId: number;
    hpFraction: number;
    fainted: boolean;
    kos: number;
    moves: Record<string, number>;
  }[];
  /** The opponent's party at the end of the fight. */
  opponents: { dexId: number; fainted: boolean }[];
}

/**
 * Collects fight and run results into {@link SimulationStats}. One collector
 * per worker; the page merges the workers' snapshots with {@link merge}.
 */
export class SimulationStatsCollector {
  private readonly stats: SimulationStats;

  constructor(stageCount: number) {
    this.stats = emptyStats(stageCount);
  }

  recordFight(f: FightRecord): void {
    const s = this.stats;
    s.battles++;
    s.turns += f.turns;
    s.turnHistogram[f.turns] = (s.turnHistogram[f.turns] ?? 0) + 1;
    const stage = (s.stages[f.stage] ??= emptyStage());
    stage.reached++;
    stage.turns += f.turns;
    if (f.outcome === 'win') {
      stage.won++;
      stage.survivors += f.player.filter((p) => !p.fainted).length;
    } else if (f.outcome === 'timeout') {
      stage.timeouts++;
    }
    f.player.forEach((p, slot) => {
      const m = (s.mons[monKey(slot, p.dexId)] ??= { slot, dexId: p.dexId, fights: 0, faints: 0, kos: 0, hpLeft: 0, moves: {} });
      m.fights++;
      if (p.fainted) m.faints++;
      m.kos += p.kos;
      m.hpLeft += p.hpFraction;
      for (const [id, n] of Object.entries(p.moves)) m.moves[id] = (m.moves[id] ?? 0) + n;
    });
    for (const o of f.opponents) {
      const m = (s.opponents[o.dexId] ??= { dexId: o.dexId, fights: 0, faints: 0 });
      m.fights++;
      if (o.fainted) m.faints++;
    }
  }

  recordRun(outcome: SimRunOutcome): void {
    const s = this.stats;
    s.runs++;
    if (outcome === 'w') s.wins++;
    if (outcome === 't') s.timeouts++;
    s.outcomes += outcome;
  }

  /** A deep copy of the statistics so far (safe to post or store). */
  snapshot(): SimulationStats {
    return structuredCloneStats(this.stats);
  }
}

function structuredCloneStats(s: SimulationStats): SimulationStats {
  return JSON.parse(JSON.stringify(s)) as SimulationStats;
}

/**
 * Sums partial statistics (one per worker). `parts` must be in run order:
 * their `outcomes` are concatenated, so the per-run sequence stays intact.
 */
export function mergeStats(parts: readonly SimulationStats[]): SimulationStats {
  const stageCount = Math.max(0, ...parts.map((p) => p.stages.length));
  const out = emptyStats(stageCount);
  for (const p of parts) {
    out.runs += p.runs;
    out.wins += p.wins;
    out.timeouts += p.timeouts;
    out.battles += p.battles;
    out.turns += p.turns;
    out.outcomes += p.outcomes;
    for (const [k, n] of Object.entries(p.turnHistogram)) out.turnHistogram[k] = (out.turnHistogram[k] ?? 0) + n;
    p.stages.forEach((st, i) => {
      const o = out.stages[i];
      o.reached += st.reached;
      o.won += st.won;
      o.timeouts += st.timeouts;
      o.turns += st.turns;
      o.survivors += st.survivors;
    });
    for (const [k, m] of Object.entries(p.mons)) {
      const o: SimMonStats = (out.mons[k] ??= { slot: m.slot, dexId: m.dexId, fights: 0, faints: 0, kos: 0, hpLeft: 0, moves: {} });
      o.fights += m.fights;
      o.faints += m.faints;
      o.kos += m.kos;
      o.hpLeft += m.hpLeft;
      for (const [id, n] of Object.entries(m.moves)) o.moves[id] = (o.moves[id] ?? 0) + n;
    }
    for (const [k, m] of Object.entries(p.opponents)) {
      const o: SimOpponentStats = (out.opponents[k] ??= { dexId: m.dexId, fights: 0, faints: 0 });
      o.fights += m.fights;
      o.faints += m.faints;
    }
  }
  return out;
}

// --- derived numbers for the report -----------------------------------------

/** Share 0..1, 0 when nothing was counted. */
export function rate(part: number, whole: number): number {
  return whole > 0 ? part / whole : 0;
}

/**
 * 95 % Wilson score interval of a win rate (stable for small samples and
 * rates near 0 / 1). Returns [low, high] in 0..1.
 */
export function wilsonInterval(wins: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 0];
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/**
 * The running win rate after each run, sampled down to at most `points`
 * points (for the convergence chart). Returns [runNumber, rate] pairs.
 */
export function convergence(outcomes: string, points = 200): [number, number][] {
  const n = outcomes.length;
  if (!n) return [];
  const step = Math.max(1, Math.floor(n / points));
  const out: [number, number][] = [];
  let wins = 0;
  for (let i = 0; i < n; i++) {
    if (outcomes[i] === 'w') wins++;
    if ((i + 1) % step === 0 || i === n - 1) out.push([i + 1, wins / (i + 1)]);
  }
  return out;
}

/** How many runs ended (lost or time limit) at each stage; full clears are `stats.wins`. */
export function runEnds(stats: SimulationStats): number[] {
  return stats.stages.map((st) => st.reached - st.won);
}

/** Rounds histogram as sorted [rounds, fights] pairs, grouped into buckets of `width` rounds. */
export function turnBuckets(stats: SimulationStats, width = 1): [number, number][] {
  const buckets = new Map<number, number>();
  for (const [k, n] of Object.entries(stats.turnHistogram)) {
    const b = Math.floor(Number(k) / width) * width;
    buckets.set(b, (buckets.get(b) ?? 0) + n);
  }
  return [...buckets.entries()].sort((a, b) => a[0] - b[0]);
}
