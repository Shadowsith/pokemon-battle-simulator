import { computed } from '@angular/core';
import type { RunMember, RunRegion } from '../models/trainer-run.model';
import type { BattleFormat } from '../battle/battle-format';
import type { BattleMusicTheme } from './audio.service';
import { RunProgress, RunProgressService } from './run-progress.service';

export { sanitizeCarry, type RunCarry } from './run-progress.service';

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

  start(regionId: string, format: BattleFormat = 'singles'): void {
    const region = this.lookupRegion(regionId);
    if (!region || !region.available || !region.members.length) return;
    this.begin({ regionId, format, index: 0, status: 'active', lostTo: null, carry: null });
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
