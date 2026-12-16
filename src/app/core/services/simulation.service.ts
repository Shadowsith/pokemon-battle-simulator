import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { playChunk } from '../simulator/simulation-chunk';
import { newSimulationId, type SavedSimulation, type SimSummary } from '../simulator/simulation-file';
import type { SimWorkerMessage, SimWorkerStart } from '../simulator/simulation-protocol';
import { emptyStats, mergeStats } from '../simulator/simulation-stats';
import type { SimPlan, SimulationStats } from '../simulator/simulation.model';

export type SimulationStatus = 'idle' | 'running' | 'done' | 'cancelled' | 'error';

/** Most workers one simulation starts (the rest of the device stays responsive). */
const MAX_WORKERS = 4;
/** Below this many runs per worker an extra worker isn't worth its start-up. */
const MIN_RUNS_PER_WORKER = 50;

/** Starts a simulation worker; null where web workers are unavailable. Replaceable in tests. */
export type SimWorkerFactory = () => Worker | null;

export const defaultWorkerFactory: SimWorkerFactory = () =>
  typeof Worker === 'undefined'
    ? null
    : new Worker(new URL('../simulator/simulation.worker', import.meta.url), { type: 'module' });

/** The worker factory the service uses (tests provide their own). */
export const SIM_WORKER_FACTORY = new InjectionToken<SimWorkerFactory>('SIM_WORKER_FACTORY', {
  providedIn: 'root',
  factory: () => defaultWorkerFactory,
});

/** One range of runs and the latest statistics it reported. */
interface Chunk {
  from: number;
  to: number;
  done: number;
  stats: SimulationStats;
  worker: Worker | null;
  finished: boolean;
}

/**
 * Runs a prepared simulation in the background (docs/simulator-concept.md):
 * the runs are split over a few web workers, which post progress snapshots;
 * the merged statistics, the progress and the final result are signals. The
 * service is app-wide, so a simulation keeps running while the player looks
 * at another page. Without worker support the runs play on the main thread
 * in small, yielding steps.
 */
@Injectable({ providedIn: 'root' })
export class SimulationService {
  private readonly _status = signal<SimulationStatus>('idle');
  readonly status = this._status.asReadonly();
  readonly running = computed(() => this._status() === 'running');

  private readonly _done = signal(0);
  private readonly _total = signal(0);
  readonly done = this._done.asReadonly();
  readonly total = this._total.asReadonly();
  /** 0..1 */
  readonly progress = computed(() => (this._total() ? this._done() / this._total() : 0));

  /** Statistics merged from every chunk so far (live while running). */
  private readonly _stats = signal<SimulationStats | null>(null);
  readonly stats = this._stats.asReadonly();

  /** The finished (or cancelled) simulation, ready to show / save / export. */
  private readonly _result = signal<SavedSimulation | null>(null);
  readonly result = this._result.asReadonly();

  readonly error = signal<string | null>(null);
  /** Milliseconds since the start (updated with each progress report). */
  readonly elapsedMs = signal(0);

  private readonly workerFactory = inject(SIM_WORKER_FACTORY);
  private chunks: Chunk[] = [];
  private summary: SimSummary | null = null;
  private startedAt = 0;
  private generation = 0;
  private inlineCancelled = false;

  /** Starts `plan` (cancels a simulation still running). Resolves when it ends. */
  start(plan: SimPlan, summary: SimSummary): Promise<void> {
    this.stopWorkers();
    const gen = ++this.generation;
    const runs = summary.runs;
    const stageCount = Math.max(1, ...plan.variants.map((v) => v.fights.length));
    this.summary = summary;
    this.startedAt = Date.now();
    this.inlineCancelled = false;
    this._result.set(null);
    this.error.set(null);
    this._done.set(0);
    this._total.set(runs);
    this.elapsedMs.set(0);
    this._stats.set(emptyStats(stageCount));
    this._status.set('running');

    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
    const count = Math.max(1, Math.min(MAX_WORKERS, cores - 1, Math.ceil(runs / MIN_RUNS_PER_WORKER)));
    const size = Math.ceil(runs / count);
    this.chunks = Array.from({ length: count }, (_, i) => ({
      from: i * size,
      to: Math.min(runs, (i + 1) * size),
      done: 0,
      stats: emptyStats(stageCount),
      worker: null,
      finished: false,
    })).filter((c) => c.to > c.from);

    return new Promise<void>((resolve) => {
      const settle = () => resolve();
      for (const chunk of this.chunks) {
        const worker = this.workerFactory();
        if (worker) this.runInWorker(gen, worker, chunk, plan, settle);
        else this.runInline(gen, chunk, plan, settle);
      }
    });
  }

  /** Stops the simulation; the runs finished so far stay as a (cancelled) result. */
  cancel(): void {
    if (this._status() !== 'running') return;
    this.stopWorkers();
    this.generation++;
    this.finish('cancelled');
  }

  /** Shows a stored / imported result as the current one. */
  show(sim: SavedSimulation | null): void {
    if (this.running()) return;
    this._result.set(sim);
    this._status.set(sim ? 'done' : 'idle');
  }

  private runInWorker(gen: number, worker: Worker, chunk: Chunk, plan: SimPlan, settle: () => void): void {
    chunk.worker = worker;
    worker.onmessage = ({ data }: MessageEvent<SimWorkerMessage>) => {
      if (gen !== this.generation) return;
      if (data.type === 'error') {
        this.fail(data.message);
        settle();
        return;
      }
      chunk.stats = data.stats;
      chunk.done = data.type === 'done' ? chunk.to - chunk.from : data.done;
      if (data.type === 'done') {
        chunk.finished = true;
        worker.terminate();
        chunk.worker = null;
      }
      this.update();
      if (this.chunks.every((c) => c.finished)) {
        this.finish('done');
        settle();
      }
    };
    worker.onerror = (e) => {
      if (gen !== this.generation) return;
      this.fail(e.message || 'worker error');
      settle();
    };
    const msg: SimWorkerStart = { type: 'start', plan, from: chunk.from, to: chunk.to };
    worker.postMessage(msg);
  }

  private runInline(gen: number, chunk: Chunk, plan: SimPlan, settle: () => void): void {
    const stale = () => gen !== this.generation || this.inlineCancelled;
    playChunk(
      plan,
      chunk.from,
      chunk.to,
      (done, stats) => {
        if (stale()) return;
        chunk.done = done;
        chunk.stats = stats;
        this.update();
      },
      stale,
    )
      .then((stats) => {
        if (stale()) return;
        chunk.stats = stats;
        chunk.done = chunk.to - chunk.from;
        chunk.finished = true;
        this.update();
        if (this.chunks.every((c) => c.finished)) this.finish('done');
      })
      .catch((e: unknown) => {
        if (!stale()) this.fail(e instanceof Error ? e.message : String(e));
      })
      .finally(settle);
  }

  private update(): void {
    this._done.set(this.chunks.reduce((n, c) => n + c.done, 0));
    this._stats.set(mergeStats(this.chunks.map((c) => c.stats)));
    this.elapsedMs.set(Date.now() - this.startedAt);
  }

  private finish(status: 'done' | 'cancelled'): void {
    this.update();
    const stats = this._stats();
    const summary = this.summary;
    if (stats && summary) {
      this._result.set({
        id: newSimulationId(),
        name: summary.title,
        createdAt: new Date(this.startedAt).toISOString(),
        durationMs: Date.now() - this.startedAt,
        cancelled: status === 'cancelled',
        summary,
        stats,
      });
    }
    this._status.set(status);
  }

  private fail(message: string): void {
    this.stopWorkers();
    this.generation++;
    this.error.set(message);
    this._status.set('error');
  }

  private stopWorkers(): void {
    this.inlineCancelled = true;
    for (const c of this.chunks) {
      c.worker?.terminate();
      c.worker = null;
    }
  }
}
