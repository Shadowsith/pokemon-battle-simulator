import type { BattleFormat } from '../battle/battle-format';
import { SIM_MAX_RUNS, type SimMonStats, type SimOpponentStats, type SimStageStats, type SimulationStats } from './simulation.model';

/** Marks an exported simulation file. */
export const SIMULATION_FILE_KIND = 'pkmn-clash-simulation';
/** Version of the stored / exported simulation shape. */
export const SIMULATION_FILE_VERSION = 1;

/** What was simulated, in words resolved when the simulation ran (shown with the result). */
export interface SimSummary {
  /** i18n key of the mode ("simulator.mode.team", "simulator.mode.gyms" …). */
  modeKey: string;
  /** The scenario, e.g. "Kanto" or the opponent team's name. */
  title: string;
  playerTeamName: string;
  /** The player's party (dex numbers), for the per-Pokémon rows. */
  playerTeam: number[];
  /** One label per fight of a run (trainer names, rounds). */
  stageLabels: string[];
  format: BattleFormat;
  /** Runs asked for (a cancelled simulation finished fewer). */
  runs: number;
  /** Differently rolled opponent sets used. */
  variants: number;
  seed: string;
}

/** One simulation result as it is kept in the app and exported. */
export interface SavedSimulation {
  id: string;
  name: string;
  /** ISO timestamp of the run. */
  createdAt: string;
  /** Wall-clock time the simulation took. */
  durationMs: number;
  /** True when the player stopped it early. */
  cancelled: boolean;
  summary: SimSummary;
  stats: SimulationStats;
}

/** The exported file's envelope. */
export interface SimulationFile {
  kind: typeof SIMULATION_FILE_KIND;
  version: number;
  simulation: SavedSimulation;
}

export function toSimulationFile(sim: SavedSimulation): SimulationFile {
  return { kind: SIMULATION_FILE_KIND, version: SIMULATION_FILE_VERSION, simulation: sim };
}

/** A file name for an export ("simulation-kanto-2026-12-16.json"). */
export function simulationFileName(sim: SavedSimulation): string {
  const slug =
    sim.name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'simulation';
  return `simulation-${slug}-${sim.createdAt.slice(0, 10)}.json`;
}

/**
 * Reads an imported file: the envelope or a bare saved simulation. Returns
 * null when the content is not a simulation; numbers are coerced and
 * clamped, unknown fields dropped.
 */
export function parseSimulationFile(text: string): SavedSimulation | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const o = obj(raw);
  if (!o) return null;
  if (o['kind'] === SIMULATION_FILE_KIND) return sanitizeSavedSimulation(o['simulation']);
  return sanitizeSavedSimulation(o);
}

/** A saved simulation from untrusted data (storage or import); null when unusable. */
export function sanitizeSavedSimulation(v: unknown): SavedSimulation | null {
  const o = obj(v);
  if (!o) return null;
  const summary = sanitizeSummary(o['summary']);
  const stats = sanitizeStats(o['stats']);
  if (!summary || !stats) return null;
  const createdAt = typeof o['createdAt'] === 'string' && !isNaN(Date.parse(o['createdAt'])) ? o['createdAt'] : new Date(0).toISOString();
  return {
    id: str(o['id']) || newSimulationId(),
    name: str(o['name']).slice(0, 80) || summary.title || 'Simulation',
    createdAt,
    durationMs: num(o['durationMs']),
    cancelled: o['cancelled'] === true,
    summary,
    stats,
  };
}

export function newSimulationId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  );
}

function sanitizeSummary(v: unknown): SimSummary | null {
  const o = obj(v);
  if (!o || typeof o['modeKey'] !== 'string') return null;
  return {
    modeKey: o['modeKey'],
    title: str(o['title']),
    playerTeamName: str(o['playerTeamName']),
    playerTeam: arr(o['playerTeam']).filter(isDex),
    stageLabels: arr(o['stageLabels']).filter((x): x is string => typeof x === 'string'),
    format: o['format'] === 'doubles' ? 'doubles' : 'singles',
    runs: Math.min(SIM_MAX_RUNS, num(o['runs'])),
    variants: num(o['variants']),
    seed: str(o['seed']),
  };
}

function sanitizeStats(v: unknown): SimulationStats | null {
  const o = obj(v);
  if (!o) return null;
  const outcomes = typeof o['outcomes'] === 'string' ? o['outcomes'].replace(/[^wlt]/g, '').slice(0, SIM_MAX_RUNS) : '';
  const stages = arr(o['stages']).map((s): SimStageStats => {
    const st = obj(s) ?? {};
    return {
      reached: num(st['reached']),
      won: num(st['won']),
      timeouts: num(st['timeouts']),
      turns: num(st['turns']),
      survivors: num(st['survivors']),
    };
  });
  const histogram: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(o['turnHistogram']) ?? {})) {
    if (/^\d+$/.test(k)) histogram[k] = num(n);
  }
  const mons: Record<string, SimMonStats> = {};
  for (const [k, m] of Object.entries(obj(o['mons']) ?? {})) {
    const e = obj(m);
    if (!e || !isDex(e['dexId'])) continue;
    const moves: Record<string, number> = {};
    for (const [id, n] of Object.entries(obj(e['moves']) ?? {})) if (/^[a-z0-9]+$/.test(id)) moves[id] = num(n);
    mons[k] = {
      slot: num(e['slot']),
      dexId: e['dexId'],
      fights: num(e['fights']),
      faints: num(e['faints']),
      kos: num(e['kos']),
      hpLeft: Math.max(0, Number(e['hpLeft']) || 0),
      moves,
    };
  }
  const opponents: Record<string, SimOpponentStats> = {};
  for (const [k, m] of Object.entries(obj(o['opponents']) ?? {})) {
    const e = obj(m);
    if (!e || !isDex(e['dexId'])) continue;
    opponents[k] = { dexId: e['dexId'], fights: num(e['fights']), faints: num(e['faints']) };
  }
  return {
    runs: num(o['runs']),
    wins: num(o['wins']),
    timeouts: num(o['timeouts']),
    battles: num(o['battles']),
    turns: num(o['turns']),
    turnHistogram: histogram,
    stages,
    mons,
    opponents,
    outcomes,
  };
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** A non-negative integer (anything else → 0). */
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function isDex(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2000;
}
