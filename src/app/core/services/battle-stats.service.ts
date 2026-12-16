import { Injectable, signal } from '@angular/core';
import {
  applyRecord,
  applyRun,
  emptyStats,
  sanitizeBattleStats,
  type BattleRecord,
  type BattleStatsData,
  type ChallengeKey,
} from '../stats/battle-stats.model';

const STATS_KEY = 'pbs.battleStats';

/**
 * The local battle statistics (Statistiken page): every finished battle and
 * every finished challenge run is added here and persisted to localStorage
 * (in memory only when storage is unavailable).
 */
@Injectable({ providedIn: 'root' })
export class BattleStatsService {
  private readonly _data = signal<BattleStatsData>(this.load());
  readonly data = this._data.asReadonly();

  /** Adds one finished battle. */
  recordBattle(record: BattleRecord): void {
    this.set(applyRecord(this._data(), record));
  }

  /** Adds one finished run of a challenge (won = every fight won). */
  recordRun(challenge: ChallengeKey, won: boolean): void {
    this.set(applyRun(this._data(), challenge, won));
  }

  /** After a run fight: counts the run once its status says it is over ('won' / 'lost'). */
  recordRunStatus(challenge: ChallengeKey | null, status: string | undefined): void {
    if (challenge && (status === 'won' || status === 'lost')) this.recordRun(challenge, status === 'won');
  }

  /** Deletes every statistic. */
  reset(): void {
    this.set(emptyStats());
  }

  private set(data: BattleStatsData): void {
    this._data.set(data);
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(data));
    } catch {
      /* storage full or unavailable: keep the numbers for this session */
    }
  }

  private load(): BattleStatsData {
    try {
      const raw = localStorage.getItem(STATS_KEY);
      return sanitizeBattleStats(raw ? JSON.parse(raw) : null);
    } catch {
      return emptyStats();
    }
  }
}
