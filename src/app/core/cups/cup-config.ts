import type { BattleFormat } from '../battle/battle-format';
import { isSceneId, type SceneId } from '../battle/battle-background';
import { MAX_TEAM_SIZE } from '../models/team.model';
import { CupOptionValue, sanitizeOptionValues } from './cup-options';
import type { CupRuleset } from './cup-ruleset';

export const MIN_STAGES = 3;
export const MAX_STAGES = 8;

/** Settings every cup has (docs/cups-concept.md, 2.3). A ruleset may pin some of them. */
export interface CupCommonSettings {
  format: BattleFormat;
  /** Pokémon per team, for the NPCs and the player alike (1..6, doubles >= 2). */
  teamSize: number;
  /** Number of fights in the run. */
  stageCount: number;
  /** Battle field scene, or 'random' for a random outdoor scene per fight. */
  background: SceneId | 'random';
  /** The last fight is a stronger "Cup-Champion". */
  champion: boolean;
}

/** The player's choices on the config screen. */
export interface CupConfig extends CupCommonSettings {
  rulesetId: string;
  /** Values of the ruleset's own options (`CupRuleset.options`). */
  options: Record<string, CupOptionValue>;
}

export function defaultCommonSettings(): CupCommonSettings {
  return {
    format: 'singles',
    teamSize: MAX_TEAM_SIZE,
    stageCount: 5,
    background: 'random',
    champion: true,
  };
}

/** A fresh config for the ruleset (its fixed settings and option defaults applied). */
export function defaultCupConfig(ruleset: CupRuleset): CupConfig {
  return clampCupConfig(
    { ...defaultCommonSettings(), rulesetId: ruleset.id, options: {} },
    ruleset
  );
}

/**
 * Normalises a config for its ruleset: applies the ruleset's fixed settings,
 * clamps team size (1..6, at least 2 in doubles) and stage count, and sanitizes
 * the option values against the ruleset's schema.
 */
export function clampCupConfig(cfg: CupConfig, ruleset: CupRuleset): CupConfig {
  const merged = { ...cfg, ...ruleset.fixed };
  const format: BattleFormat = merged.format === 'doubles' ? 'doubles' : 'singles';
  const minSize = format === 'doubles' ? 2 : 1;
  return {
    rulesetId: ruleset.id,
    format,
    teamSize: clampInt(merged.teamSize, minSize, MAX_TEAM_SIZE, MAX_TEAM_SIZE),
    stageCount: clampInt(merged.stageCount, MIN_STAGES, MAX_STAGES, 5),
    background: isSceneId(merged.background) ? merged.background : 'random',
    champion: merged.champion !== false,
    options: sanitizeOptionValues(ruleset.options, merged.options),
  };
}

/** Reads a stored config; null when its ruleset is unknown. */
export function sanitizeCupConfig(
  raw: unknown,
  lookup: (id: string) => CupRuleset | undefined
): CupConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const ruleset = typeof c['rulesetId'] === 'string' ? lookup(c['rulesetId']) : undefined;
  if (!ruleset) return null;
  const base = defaultCommonSettings();
  return clampCupConfig(
    {
      rulesetId: ruleset.id,
      format: c['format'] === 'doubles' ? 'doubles' : 'singles',
      teamSize: typeof c['teamSize'] === 'number' ? c['teamSize'] : base.teamSize,
      stageCount: typeof c['stageCount'] === 'number' ? c['stageCount'] : base.stageCount,
      background: isSceneId(c['background']) ? c['background'] : 'random',
      champion: c['champion'] !== false,
      options: (c['options'] ?? {}) as Record<string, CupOptionValue>,
    },
    ruleset
  );
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.max(min, Math.min(max, n));
}
