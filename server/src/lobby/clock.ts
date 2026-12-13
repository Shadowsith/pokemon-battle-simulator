/**
 * Injectable time source for the lobby and matchmaking services (W2-C): the
 * services never touch `Date.now` / `setTimeout` directly, so specs drive
 * them with a manual scheduler instead of fake global timers.
 */

export interface Scheduler {
  /** Current time in ms since an arbitrary origin. */
  now(): number;
  /** Runs `fn` every `intervalMs`; returns the cancel function. */
  every(intervalMs: number, fn: () => void): () => void;
  /** Runs `fn` once after `delayMs`; returns the cancel function. */
  after(delayMs: number, fn: () => void): () => void;
}

/** Production scheduler over the Node globals. */
export class SystemScheduler implements Scheduler {
  now(): number {
    return Date.now();
  }

  every(intervalMs: number, fn: () => void): () => void {
    const handle = setInterval(fn, intervalMs);
    return () => clearInterval(handle);
  }

  after(delayMs: number, fn: () => void): () => void {
    const handle = setTimeout(fn, delayMs);
    return () => clearTimeout(handle);
  }
}
