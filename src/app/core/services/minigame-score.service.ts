import { Injectable, signal } from '@angular/core';
import { MINIGAMES } from '../minigames/minigame-registry';
import { MinigameDifficulty, isMinigameDifficulty } from '../minigames/minigame-types';

const SCORES_KEY = 'pbs.minigameScores';
const PREFS_KEY = 'pbs.minigamePrefs';

/** Best result and counters of one minigame. */
export interface MinigameRecord {
  best: number;
  /** Species the best score was made with. */
  species: number;
  /** ISO date of the best score. */
  date: string;
  plays: number;
  wins: number;
}

/** Remembered choices on the intro screen. */
export interface MinigamePrefs {
  difficulty: MinigameDifficulty;
  /** Last picked species per game id. */
  species: Record<string, number>;
}

/** Keeps only known games and well-formed records. */
export function sanitizeMinigameScores(raw: unknown): Record<string, MinigameRecord> {
  const out: Record<string, MinigameRecord> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const def of MINIGAMES) {
    const r = (raw as Record<string, Partial<MinigameRecord>>)[def.id];
    if (!r || typeof r !== 'object') continue;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    out[def.id] = {
      best: num(r.best),
      species: def.speciesPool.includes(num(r.species)) ? num(r.species) : def.speciesPool[0],
      date: typeof r.date === 'string' ? r.date : '',
      plays: num(r.plays),
      wins: num(r.wins),
    };
  }
  return out;
}

/**
 * Minigame highscores and intro-screen preferences, persisted to
 * localStorage (in memory only when storage is unavailable).
 */
@Injectable({ providedIn: 'root' })
export class MinigameScoreService {
  private readonly _scores = signal<Record<string, MinigameRecord>>(sanitizeMinigameScores(this.read(SCORES_KEY)));
  private readonly _prefs = signal<MinigamePrefs>(this.loadPrefs());

  readonly scores = this._scores.asReadonly();
  readonly prefs = this._prefs.asReadonly();

  record(id: string): MinigameRecord | undefined {
    return this._scores()[id];
  }

  /**
   * Stores a finished round of the local player. Returns true when it is a new
   * best score (a first round with a score above 0 counts as one).
   */
  submit(id: string, score: number, species: number, won: boolean): boolean {
    const prev = this._scores()[id];
    const isBest = score > (prev?.best ?? 0);
    const next: MinigameRecord = {
      best: isBest ? score : (prev?.best ?? 0),
      species: isBest ? species : (prev?.species ?? species),
      date: isBest ? new Date().toISOString() : (prev?.date ?? ''),
      plays: (prev?.plays ?? 0) + 1,
      wins: (prev?.wins ?? 0) + (won ? 1 : 0),
    };
    this._scores.update((all) => ({ ...all, [id]: next }));
    this.write(SCORES_KEY, this._scores());
    return isBest;
  }

  setDifficulty(difficulty: MinigameDifficulty): void {
    this._prefs.update((p) => ({ ...p, difficulty }));
    this.write(PREFS_KEY, this._prefs());
  }

  setSpecies(id: string, species: number): void {
    this._prefs.update((p) => ({ ...p, species: { ...p.species, [id]: species } }));
    this.write(PREFS_KEY, this._prefs());
  }

  private loadPrefs(): MinigamePrefs {
    const raw = this.read(PREFS_KEY) as Partial<MinigamePrefs> | null;
    const species: Record<string, number> = {};
    for (const def of MINIGAMES) {
      const s = raw?.species?.[def.id];
      if (typeof s === 'number' && def.speciesPool.includes(s)) species[def.id] = s;
    }
    return { difficulty: isMinigameDifficulty(raw?.difficulty) ? raw!.difficulty! : 'normal', species };
  }

  private read(key: string): unknown {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable: keep in memory */
    }
  }
}
