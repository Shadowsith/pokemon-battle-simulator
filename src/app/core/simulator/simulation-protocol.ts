import type { SimPlan, SimulationStats } from './simulation.model';

/** Main thread → worker: play runs `from` (inclusive) to `to` (exclusive) of the plan. */
export interface SimWorkerStart {
  type: 'start';
  plan: SimPlan;
  from: number;
  to: number;
}

/** Worker → main thread: statistics of the runs finished so far (`done` of this range). */
export interface SimWorkerProgress {
  type: 'progress';
  done: number;
  stats: SimulationStats;
}

/** Worker → main thread: the range is finished. */
export interface SimWorkerDone {
  type: 'done';
  stats: SimulationStats;
}

export interface SimWorkerError {
  type: 'error';
  message: string;
}

export type SimWorkerMessage = SimWorkerProgress | SimWorkerDone | SimWorkerError;
