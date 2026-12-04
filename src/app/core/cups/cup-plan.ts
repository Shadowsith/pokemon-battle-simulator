import type { CupConfig } from './cup-config';

/** One fight of a cup run, before its opponent is rolled. */
export interface CupStageInfo {
  /** 0-based position in the run. */
  index: number;
  /** Number of fights in the run. */
  count: number;
  /** The last fight against the stronger "Cup-Champion". */
  champion: boolean;
}

/** i18n key + params naming a stage ("Kampf 2 von 5", "Finale"). */
export interface CupStageLabel {
  key: string;
  params: Record<string, number>;
}

/** The fights of a run, in order. */
export function planStages(cfg: Pick<CupConfig, 'stageCount' | 'champion'>): CupStageInfo[] {
  return Array.from({ length: cfg.stageCount }, (_, index) => ({
    index,
    count: cfg.stageCount,
    champion: cfg.champion && index === cfg.stageCount - 1,
  }));
}

export function stageLabel(stage: CupStageInfo): CupStageLabel {
  return stage.champion
    ? { key: 'cups.stage.final', params: {} }
    : { key: 'cups.stage.fight', params: { n: stage.index + 1, count: stage.count } };
}

/** How many candidate teams the champion's roll picks the strongest from. */
export const CHAMPION_ROLLS = 3;
