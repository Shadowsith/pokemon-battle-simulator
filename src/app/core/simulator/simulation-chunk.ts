import { SimulationRunner } from './simulation-runner';
import { SimulationStatsCollector } from './simulation-stats';
import type { SimPlan, SimulationStats } from './simulation.model';

/** How often a chunk reports progress (milliseconds). */
const PROGRESS_INTERVAL_MS = 200;

/**
 * Plays runs `from`..`to` (exclusive) of a plan, reporting statistics about
 * every {@link PROGRESS_INTERVAL_MS} and yielding to the event loop between
 * runs, so a cancel (or, on the main thread, the UI) gets a turn. Used by the
 * web worker and by the in-page fallback where workers are unavailable.
 */
export async function playChunk(
  plan: SimPlan,
  from: number,
  to: number,
  onProgress: (done: number, stats: SimulationStats) => void,
  cancelled: () => boolean = () => false,
  now: () => number = () => Date.now(),
): Promise<SimulationStats> {
  const stageCount = Math.max(1, ...plan.variants.map((v) => v.fights.length));
  const stats = new SimulationStatsCollector(stageCount);
  const runner = new SimulationRunner(plan);
  let last = now();
  for (let i = from; i < to; i++) {
    if (cancelled()) break;
    await runner.playRun(i, stats);
    if (now() - last >= PROGRESS_INTERVAL_MS) {
      last = now();
      onProgress(i + 1 - from, stats.snapshot());
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  return stats.snapshot();
}
