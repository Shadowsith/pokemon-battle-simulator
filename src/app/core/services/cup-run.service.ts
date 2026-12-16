import { Injectable, computed } from '@angular/core';
import { rulesetById } from '../cups/cup-registry';
import type { CupConfig } from '../cups/cup-config';
import { CupRun, CupStage, sanitizeCupRun } from '../cups/cup-run';
import type { SceneId } from '../battle/battle-background';
import type { TeamPokemon } from '../models/team.model';
import { RunProgress, RunProgressService } from './run-progress.service';
import { CLASSIC_RUN_RULES, type RunRecoveryRules } from '../models/run-recovery-rules.model';
import { DEFAULT_RUN_OPTIONS, type RunOptions } from '../models/run-options.model';
import type { CupRuleset } from '../cups/cup-ruleset';
import { cupChallengeKey } from '../stats/battle-stats.model';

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

  /** The ruleset of the run being started (startInventory runs before `begin`). */
  private pendingRuleset: CupRuleset | undefined;

  startRun(
    config: CupConfig,
    stages: CupStage[],
    entry: TeamPokemon[],
    options: RunOptions = DEFAULT_RUN_OPTIONS,
    rolledEntry = false,
  ): void {
    const ruleset = rulesetById(config.rulesetId);
    if (!ruleset || !stages.length || !entry.length) return;
    this.pendingRuleset = ruleset;
    try {
      this.begin({
        format: config.format,
        index: 0,
        status: 'active',
        lostTo: null,
        carry: null,
        inventory: this.startInventory(options),
        options,
        config,
        rulesetVersion: ruleset.version,
        stages,
        entry: entry.map((m) => ({ ...m, moves: [...m.moves], types: [...m.types] })),
        ...(rolledEntry ? { rolledEntry: true as const } : {}),
      });
    } finally {
      this.pendingRuleset = undefined;
    }
  }

  /** Phase B (B4): the cup ruleset decides what is restored and whether there is a shop. */
  protected override modeRules(): RunRecoveryRules {
    return (this.pendingRuleset ?? this.ruleset())?.recovery ?? CLASSIC_RUN_RULES;
  }

  override sceneFor(): SceneId | 'random' | null {
    return this._run()?.config.background ?? null;
  }

  override entryTeam(): TeamPokemon[] | null {
    return this._run()?.entry ?? null;
  }

  /** `cup:<rulesetId>` of the active run. */
  override statsKey(): string | null {
    const id = this._run()?.config.rulesetId;
    return id ? cupChallengeKey(id) : null;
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
