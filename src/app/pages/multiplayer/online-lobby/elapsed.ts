/**
 * Elapsed time in the lobby as `m:ss` (doc §E: "seit 0:42"), capped at 99:59
 * like the rest of the app's timers. Pure helper, no Angular.
 */
export function formatElapsed(sinceMs: number, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
  const minutes = Math.min(99, Math.floor(seconds / 60));
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}
