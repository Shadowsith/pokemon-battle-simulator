import type { DexSource } from '../multiplayer/dex-source';
import { validateTeam } from '../multiplayer/team-validation';
import type { TeamProblem } from '../multiplayer/team-validation';
import { ImportedTeam, SavedTeam, sanitizeTeamBody } from './team.model';

export const TEAM_EXPORT_FORMAT = 'pbs-teams';
export const TEAM_EXPORT_VERSION = 1;

/** The JSON document written by "Exportieren" and read by "Importieren". */
export interface TeamExportFile {
  format: typeof TEAM_EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  teams: ImportedTeam[];
}

export interface ImportResult {
  teams: ImportedTeam[];
  /** German, user-facing reason the file was rejected. */
  error?: string;
}

/** Export file for the given teams. Local ids are dropped; imports always get fresh ones. */
export function buildExportFile(teams: SavedTeam[], now = new Date()): TeamExportFile {
  return {
    format: TEAM_EXPORT_FORMAT,
    version: TEAM_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    teams: teams.map((t) => ({
      name: t.name,
      pokemon: t.pokemon.map((p) => ({ ...p, types: [...p.types], moves: [...p.moves] }))
    }))
  };
}

/**
 * Parse an import file. Accepts the export format, a bare team array (e.g. a raw
 * `pbs.teams` localStorage dump) or a single team object. Every team is run
 * through the same sanitizer as saved teams.
 */
export function parseImportFile(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { teams: [], error: 'Die Datei ist kein gültiges JSON.' };
  }

  let rawTeams: unknown[];
  if (Array.isArray(data)) {
    rawTeams = data;
  } else if (data && typeof data === 'object' && 'format' in data) {
    const file = data as Record<string, unknown>;
    if (file['format'] !== TEAM_EXPORT_FORMAT) {
      return { teams: [], error: 'Unbekanntes Dateiformat.' };
    }
    if (typeof file['version'] !== 'number' || file['version'] > TEAM_EXPORT_VERSION) {
      return { teams: [], error: 'Die Datei stammt aus einer neueren Version der App.' };
    }
    rawTeams = Array.isArray(file['teams']) ? file['teams'] : [];
  } else if (data && typeof data === 'object' && 'pokemon' in data) {
    rawTeams = [data];
  } else {
    return { teams: [], error: 'Unbekanntes Dateiformat.' };
  }

  const teams = rawTeams.map(sanitizeTeamBody).filter((t): t is ImportedTeam => !!t && t.pokemon.length > 0);
  if (!teams.length) return { teams: [], error: 'Die Datei enthält keine gültigen Teams.' };
  return { teams };
}

/** `parseImportFile` plus the strict online check of every parsed team. */
export interface CheckedImportResult extends ImportResult {
  /** Strict-validation problems per parsed team, aligned with `teams` (empty = legal). */
  problems: TeamProblem[][];
}

/**
 * `parseImportFile` with the strict online check of the plan online-server.md
 * (W4-B): every parsed team runs through `validateTeam` strict mode and its
 * German problems are returned next to it. Illegal teams stay importable
 * (local play allows them); the import UI lists the problems.
 */
export async function parseImportFileChecked(
  text: string,
  dex: DexSource,
): Promise<CheckedImportResult> {
  const result = parseImportFile(text);
  if (result.error) return { ...result, problems: [] };
  return {
    ...result,
    problems: await Promise.all(
      result.teams.map(async (team) => {
        const validation = await validateTeam(team.pokemon, { strict: true, dex });
        return validation.ok ? [] : validation.problems;
      }),
    ),
  };
}

/** `team-<name>.json` for one team, `pbs-teams-YYYY-MM-DD.json` for several. */
export function exportFileName(teams: SavedTeam[], now = new Date()): string {
  if (teams.length === 1) {
    const slug = teams[0].name
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `team-${slug || 'export'}.json`;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `pbs-teams-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
