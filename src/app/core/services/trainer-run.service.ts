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
  /**
   * Index into the region's `champions` of the champion fought as the last
   * extra fight; null = no champion in this run.
   */
  champion: number | null;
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

  /** The members of the active run in fight order: the region's, plus its champion if chosen. */
  readonly runMembers = computed<readonly M[]>(() => {
    const r = this._run();
    return r ? (this.members(r) ?? []) : [];
  });

  /**
   * Starts a run. With `withChampion` a region that has champions adds one
   * (rolled when several) as the final fight.
   */
  start(
    regionId: string,
    format: BattleFormat = 'singles',
    options: RunOptions = DEFAULT_RUN_OPTIONS,
    withChampion = false,
  ): void {
    const region = this.lookupRegion(regionId);
    if (!region || !region.available || !region.members.length) return;
    const pool = region.champions?.length ?? 0;
    this.begin({
      regionId,
      champion: withChampion && pool ? Math.floor(Math.random() * pool) : null,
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
    const region = this.lookupRegion(run.regionId);
    const champion = run.champion === null ? undefined : region?.champions?.[run.champion];
    return region && champion ? [...region.members, champion] : region?.members;
  }

  protected sanitizeRun(raw: Record<string, unknown>, progress: RunProgress): TrainerRun | null {
    const region =
      typeof raw['regionId'] === 'string' ? this.lookupRegion(raw['regionId']) : undefined;
    if (!region) return null;
    const c = raw['champion'];
    const champion =
      typeof c === 'number' && Number.isInteger(c) && region.champions?.[c] ? c : null;
    return { ...progress, regionId: region.id, champion };
  }
}
