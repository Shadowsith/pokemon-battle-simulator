import { Injectable, computed } from '@angular/core';
import { rulesetById } from '../cups/cup-registry';
import type { CupConfig } from '../cups/cup-config';
import { CupRun, CupStage, sanitizeCupRun } from '../cups/cup-run';
import type { SceneId } from '../battle/battle-background';
import type { TeamPokemon } from '../models/team.model';
import { RunCarry, RunProgress, RunProgressService } from './run-progress.service';

/**
 * The state of a cup run (docs/cups-concept.md, 4): rolled stages, the
 * player's fixed entry, progress and carry. The rolling itself is done by
 * CupRollerService before `startRun`.
 */
@Injectable({ providedIn: 'root' })
export class CupRunService extends RunProgressService<CupStage, CupRun> {
  readonly route = '/cups';

  /** The ruleset of the active run, if any. */
  readonly ruleset = computed(() => {
    const r = this._run();
    return r ? rulesetById(r.config.rulesetId) : undefined;
  });

  startRun(config: CupConfig, stages: CupStage[], entry: TeamPokemon[]): void {
    const ruleset = rulesetById(config.rulesetId);
    if (!ruleset || !stages.length || !entry.length) return;
    this.begin({
      format: config.format,
      index: 0,
      status: 'active',
      lostTo: null,
      carry: null,
      config,
      rulesetVersion: ruleset.version,
      stages,
      entry: entry.map((m) => ({ ...m, moves: [...m.moves], types: [...m.types] })),
    });
  }

  /** A ruleset with full heal between fights carries nothing over. */
  override recordOutcome(won: boolean, carry: RunCarry | null): void {
    super.recordOutcome(won, this.ruleset()?.carry === 'full' ? null : carry);
  }

  override sceneFor(): SceneId | 'random' | null {
    return this._run()?.config.background ?? null;
  }

  override entryTeam(): TeamPokemon[] | null {
    return this._run()?.entry ?? null;
  }

  protected storageKey(): string {
    return 'pbs.cupRun';
  }

  protected members(run: CupRun): readonly CupStage[] {
    return run.stages;
  }

  protected sanitizeRun(raw: Record<string, unknown>, progress: RunProgress): CupRun | null {
    return sanitizeCupRun(raw, progress, rulesetById);
  }
}
