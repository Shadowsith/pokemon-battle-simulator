import { Injectable, signal } from '@angular/core';
import { mastersEightRegion, MasterMember } from '../models/masters-eight/masters-eight.model';
import type { BattleBackground } from '../battle/battle-background';
import { TrainerRun, TrainerRunService, type RunFightResult } from './trainer-run.service';

export type { RunCarry, RunFightResult } from './trainer-run.service';
export type MastersEightRun = TrainerRun;

/** localStorage key of the completion mark (date of the first full win). */
const WON_KEY = 'pbs.mastersEight.won';

/**
 * The "Masters-8-Herausforderung": a run through the eight Masters in knockout
 * order. Unlike the region runs, each member brings its own home generation for
 * the fight's music, and every fight plays in the Wyndon Stadium (night for
 * the final against Rot).
 */
@Injectable({ providedIn: 'root' })
export class MastersEightRunService extends TrainerRunService<MasterMember> {
  readonly route = '/masters-eight';
  readonly musicTheme = 'elite4' as const;

  /** Date of the first full Masters 8 win; the start view shows it as a mark. */
  readonly wonAt = signal<string | null>(this.readWonMark());

  override statsKey(): string {
    return 'masters-eight';
  }

  protected storageKey(): string {
    return 'pbs.mastersEightRun';
  }

  protected lookupRegion(id: string) {
    return mastersEightRegion(id);
  }

  /** The member's home generation picks the theme, not the region's. */
  override music(): { theme: 'elite4'; gen: number } | undefined {
    const gen = this.currentMember()?.gen ?? this.region()?.gen;
    return gen ? { theme: this.musicTheme, gen } : undefined;
  }

  /** Wyndon Stadium: day for fights 1–7, night for the final against Rot. */
  override backgroundFor(member: MasterMember): BattleBackground {
    const members = this.region()?.members;
    const last = members?.[members.length - 1];
    return { scene: 'arena', time: member === last ? 'night' : 'day' };
  }

  /** Stores the completion mark with the first win against Rot. */
  override recordOutcome(won: boolean, carry: TrainerRun['carry'], result?: RunFightResult): number {
    const prize = super.recordOutcome(won, carry, result);
    if (!won || this.run()?.status !== 'won' || this.wonAt()) return prize;
    const date = new Date().toISOString();
    try {
      localStorage.setItem(WON_KEY, date);
    } catch {
      /* storage unavailable - keep the mark in memory for this session */
    }
    this.wonAt.set(date);
    return prize;
  }

  private readWonMark(): string | null {
    try {
      return localStorage.getItem(WON_KEY);
    } catch {
      return null;
    }
  }
}
