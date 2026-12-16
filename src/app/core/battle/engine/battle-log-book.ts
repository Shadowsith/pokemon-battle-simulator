import { WritableSignal, signal } from '@angular/core';
import { LogLine } from '../log-line';

/** One recorded battle log line and the round it was written in (0 = before the first round). */
export interface BattleLogEntry {
  readonly turn: number;
  readonly line: LogLine;
}

/** A round's lines, for the event log dialog (in battle order). */
export interface BattleLogRound {
  readonly turn: number;
  readonly lines: readonly LogLine[];
}

/**
 * The battle's event log: every line the battle writes to its log signal, in
 * order, with the round it belongs to. The current line under the field only
 * shows the latest one; the event log dialog shows them all.
 *
 * It records what this device's {@link BattleState} sees, so it works the same
 * for a local battle, the multiplayer host (its engine writes the lines) and a
 * guest or spectator (the replayed view patches write them, already turned to
 * the viewer's perspective). Prompts never reach it: they are device-local.
 *
 * Plain class (no DI); the entries are a signal so the dialog can bind to them.
 */
export class BattleLogBook {
  /** The most lines one battle keeps; the oldest drop off beyond it. */
  static readonly MAX_ENTRIES = 2000;

  private readonly entriesSignal = signal<readonly BattleLogEntry[]>([]);
  /** Every recorded line, oldest first. */
  readonly entries = this.entriesSignal.asReadonly();

  private last: LogLine | null = null;

  /** Records `line` (null and a repeat of the very same line object are skipped). */
  record(line: LogLine | null, turn: number): void {
    if (!line || line === this.last) return;
    this.last = line;
    this.entriesSignal.update((list) => {
      const next = [...list, { turn, line }];
      return next.length > BattleLogBook.MAX_ENTRIES ? next.slice(-BattleLogBook.MAX_ENTRIES) : next;
    });
  }

  /** Forgets every line (a new battle starts). */
  clear(): void {
    this.last = null;
    this.entriesSignal.set([]);
  }

  /**
   * Makes `log` record every line written to it (through `set` or `update`)
   * with the round `turn()` reports at that moment. Returns the same signal.
   */
  attach(log: WritableSignal<LogLine | null>, turn: () => number): WritableSignal<LogLine | null> {
    const set = log.set.bind(log);
    log.set = (line: LogLine | null) => {
      set(line);
      this.record(line, turn());
    };
    log.update = (fn: (line: LogLine | null) => LogLine | null) => log.set(fn(log()));
    return log;
  }
}

/** Groups entries by round, in battle order (a round seen again later starts a new group). */
export function logRounds(entries: readonly BattleLogEntry[]): BattleLogRound[] {
  const rounds: { turn: number; lines: LogLine[] }[] = [];
  for (const { turn, line } of entries) {
    const last = rounds[rounds.length - 1];
    if (last && last.turn === turn) last.lines.push(line);
    else rounds.push({ turn, lines: [line] });
  }
  return rounds;
}
