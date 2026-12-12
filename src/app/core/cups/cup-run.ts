import { knownItemId } from '../models/item.model';
import { knownNatureId } from '../models/nature.model';
import { knownAbilityId } from '../models/ability.model';
import { knownBagItemId } from '../models/bag-item.model';
import type { RunMember, RunMon } from '../models/trainer-run.model';
import { sanitizeMon, type TeamPokemon } from '../models/team.model';
import type { RunProgress } from '../services/run-progress.service';
import { CupConfig, sanitizeCupConfig } from './cup-config';
import type { CupStageLabel } from './cup-plan';
import type { CupRuleset } from './cup-ruleset';

/** One fight of a cup run: a rolled NPC trainer. */
export interface CupStage extends RunMember {
  /** "Kampf 2 von 5" / "Finale" (rendered in the viewer's language). */
  label: CupStageLabel;
  /** The last fight's stronger trainer. */
  champion: boolean;
  /** Team strength (sum of level-100 stat lines). */
  strength: number;
}

/** A started cup (persisted as `pbs.cupRun`). */
export interface CupRun extends RunProgress {
  config: CupConfig;
  /** The ruleset's version when the run started; a changed version drops the run. */
  rulesetVersion: number;
  stages: CupStage[];
  /** The player's chosen Pokémon, fixed for the whole run (docs/cups-concept.md, 2.11). */
  entry: TeamPokemon[];
  /** The entry was rolled (Random Cup or the Zufallsteam); a rematch rolls a new one. */
  rolledEntry?: true;
}

/** Reads the cup fields of a stored run; null when anything structural is broken. */
export function sanitizeCupRun(
  raw: Record<string, unknown>,
  progress: RunProgress,
  lookup: (id: string) => CupRuleset | undefined
): CupRun | null {
  const config = sanitizeCupConfig(raw['config'], lookup);
  const ruleset = config ? lookup(config.rulesetId) : undefined;
  if (!config || !ruleset || raw['rulesetVersion'] !== ruleset.version) return null;
  if (!Array.isArray(raw['stages']) || !Array.isArray(raw['entry'])) return null;
  const stages = (raw['stages'] as unknown[]).map(sanitizeStage);
  if (!stages.length || stages.some((s) => s === null)) return null;
  const entry = (raw['entry'] as unknown[]).map(sanitizeMon);
  if (!entry.length || entry.some((m) => m === null)) return null;
  return {
    ...progress,
    format: config.format,
    config,
    rulesetVersion: ruleset.version,
    stages: stages as CupStage[],
    entry: entry as TeamPokemon[],
    ...(raw['rolledEntry'] === true ? { rolledEntry: true as const } : {}),
  };
}

function sanitizeStage(v: unknown): CupStage | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  if (typeof s['trainerId'] !== 'string' || typeof s['name'] !== 'string') return null;
  const team = Array.isArray(s['team']) ? (s['team'] as unknown[]).map(sanitizeRunMon) : [];
  if (!team.length || team.some((m) => m === null)) return null;
  const label = (s['label'] ?? {}) as Record<string, unknown>;
  if (typeof label['key'] !== 'string') return null;
  const params: Record<string, number> = {};
  for (const [k, n] of Object.entries((label['params'] ?? {}) as Record<string, unknown>)) {
    if (typeof n === 'number') params[k] = n;
  }
  const bag: Record<string, number> = {};
  if (s['bag'] && typeof s['bag'] === 'object') {
    for (const [id, n] of Object.entries(s['bag'] as Record<string, unknown>)) {
      if (knownBagItemId(id) && typeof n === 'number') bag[id] = n;
    }
  }
  return {
    trainerId: s['trainerId'],
    name: s['name'],
    title: typeof s['title'] === 'string' ? s['title'] : '',
    team: team as RunMon[],
    label: { key: label['key'], params },
    champion: s['champion'] === true,
    strength: typeof s['strength'] === 'number' ? s['strength'] : 0,
    ...(Object.keys(bag).length ? { bag } : {}),
  };
}

function sanitizeRunMon(v: unknown): RunMon | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  if (typeof m['speciesNum'] !== 'number' || typeof m['name'] !== 'string') return null;
  const strings = (x: unknown) =>
    Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [];
  const speciesId = typeof m['speciesId'] === 'string' ? m['speciesId'] : '';
  const nature = knownNatureId(m['nature']);
  const ability = knownAbilityId(m['ability'], speciesId);
  return {
    speciesNum: m['speciesNum'],
    speciesId,
    name: m['name'],
    types: strings(m['types']),
    moves: strings(m['moves']),
    item: knownItemId(m['item']),
    ...(nature ? { nature } : {}),
    ...(ability ? { ability } : {}),
  };
}
