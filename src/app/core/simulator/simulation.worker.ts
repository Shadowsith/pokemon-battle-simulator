/// <reference lib="webworker" />
import { playChunk } from './simulation-chunk';
import type { SimWorkerMessage, SimWorkerStart } from './simulation-protocol';

/**
 * The simulator's web worker: plays one range of runs off the main thread
 * and posts progress snapshots. Cancelling terminates the worker.
 */
addEventListener('message', ({ data }: MessageEvent<SimWorkerStart>) => {
  if (data?.type !== 'start') return;
  const post = (msg: SimWorkerMessage) => postMessage(msg);
  playChunk(data.plan, data.from, data.to, (done, stats) => post({ type: 'progress', done, stats }))
    .then((stats) => post({ type: 'done', stats }))
    .catch((e: unknown) => post({ type: 'error', message: e instanceof Error ? e.message : String(e) }));
});
