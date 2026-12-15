/**
 * Injectable clock for room cleanup timers (plan online-server.md, W2-B). The
 * default {@link SystemClock} resolves `Date` and the timer functions on the
 * global object at call time, so `node:test`'s `mock.timers` controls it; a
 * spec can also inject its own implementation.
 */

export interface RoomClock {
  /** Current time in ms since the epoch. */
  now(): number;
  /** Runs `fn` after `ms`; the handle goes back to {@link cancel}. */
  schedule(ms: number, fn: () => void): unknown;
  /** Cancels a {@link schedule} handle. */
  cancel(handle: unknown): void;
}

/** The production clock: `Date.now` plus the global timer functions. */
export class SystemClock implements RoomClock {
  now(): number {
    return Date.now();
  }

  schedule(ms: number, fn: () => void): unknown {
    const handle = globalThis.setTimeout(fn, ms);
    // Room cleanup timers never keep the process alive on their own (the
    // HTTP server does); otherwise a finished test run waits for them.
    (handle as { unref?: () => void }).unref?.();
    return handle;
  }

  cancel(handle: unknown): void {
    globalThis.clearTimeout(handle as Parameters<typeof globalThis.clearTimeout>[0]);
  }
}
