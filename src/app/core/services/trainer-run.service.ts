import { computed } from '@angular/core';
import type { RunMember, RunRegion } from '../models/trainer-run.model';
import type { BattleFormat } from '../battle/battle-format';
import { CHALLENGE_RUN_RULES, type RunRecoveryRules } from '../models/run-recovery-rules.model';
import { DEFAULT_RUN_OPTIONS, type RunOptions } from '../models/run-options.model';
import type { BattleMusicTheme } from './audio.service';
import { RunProgress, RunProgressService } from './run-progress.service';

export { sanitizeCarry, type RunCarry, type RunFightResult } from './run-progress.service';

export interface TrainerRun extends RunProgress {
  regionId: string;
}

/**
 * A run through a region's authored trainers (Top-Vier, Arenaleiter), fought
 * in canonical order (see RunProgressService for the run rules). Subclasses
 * name the storage slot and the roster.
 */
export abstract class TrainerRunService<M extends RunMember = RunMember> extends RunProgressService<
  M,
  TrainerRun
> {
  /** Roster lookup for this mode. */
  protected abstract lookupRegion(id: string): RunRegion<M> | undefined;
  /** Music theme for this mode's fights (assets/sounds/music/original/<theme>_gen<N>.mp3). */
  abstract readonly musicTheme: BattleMusicTheme;

  /** The region of the active run, if any. */
  readonly region = computed(() => {
    const r = this._run();
    return r ? this.lookupRegion(r.regionId) : undefined;
  });

  /** Phase B (B4): region runs (Arenaleiter, Top-Vier, Masters 8) play the challenge preset. */
  protected override modeRules(): RunRecoveryRules {
    return CHALLENGE_RUN_RULES;
  }

  start(regionId: string, format: BattleFormat = 'singles', options: RunOptions = DEFAULT_RUN_OPTIONS): void {
    const region = this.lookupRegion(regionId);
    if (!region || !region.available || !region.members.length) return;
    this.begin({
      regionId,
      format,
      index: 0,
      status: 'active',
      lostTo: null,
      carry: null,
      inventory: this.startInventory(options),
      options,
    });
  }

  /** The region's generation picks the theme (e.g. arena_gen3). */
  override music(): { theme: BattleMusicTheme; gen: number } | undefined {
    const gen = this.region()?.gen;
    return gen ? { theme: this.musicTheme, gen } : undefined;
  }

  protected members(run: TrainerRun): readonly M[] | undefined {
    return this.lookupRegion(run.regionId)?.members;
  }

  protected sanitizeRun(raw: Record<string, unknown>, progress: RunProgress): TrainerRun | null {
    const region =
      typeof raw['regionId'] === 'string' ? this.lookupRegion(raw['regionId']) : undefined;
    return region ? { ...progress, regionId: region.id } : null;
  }
}
