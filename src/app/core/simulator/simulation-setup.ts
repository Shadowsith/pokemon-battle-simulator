import type { BattleFormat } from '../battle/battle-format';
import type { CupConfig } from '../cups/cup-config';
import { defaultCustomBattleConfig, type CustomBattleConfig } from '../models/custom-battle.model';
import { DEFAULT_RUN_OPTIONS, type RunOptions } from '../models/run-options.model';
import { isTournamentSize, type TournamentSize } from '../models/tournament.model';
import { SIM_MAX_RUNS, SIM_MAX_VARIANTS } from './simulation.model';

/** Where the opponents of a simulation come from. */
export type SimOpponentSource = 'team' | 'preset' | 'custom' | 'challenge';

/** The challenges a simulation can play through. */
export type SimChallengeKind = 'gyms' | 'elite-four' | 'masters' | 'cup' | 'tournament';

export const SIM_CHALLENGE_KINDS: readonly SimChallengeKind[] = [
  'gyms',
  'elite-four',
  'masters',
  'cup',
  'tournament',
];

/** A challenge and the rules it is played under. */
export interface SimChallengeSetup {
  kind: SimChallengeKind;
  /** Gyms / Top-Vier: the region played. */
  regionId: string;
  /** The options card of the run modes (HP / PP refresh, NPC items). */
  options: RunOptions;
  /** Top-Vier: also fight the region's champion as a final trainer. */
  champion: boolean;
  /** Cups: the ruleset and its settings; null until a ruleset is chosen. */
  cup: CupConfig | null;
  /** Tournament: number of entrants. */
  tournamentSize: TournamentSize;
}

/** Everything the simulator page lets the player set. */
export interface SimulationSetup {
  /** The player's saved team (TeamService id). */
  playerTeamId: string;
  source: SimOpponentSource;
  /** Format for team fights and the trainer runs (a preset and a cup bring their own). */
  format: BattleFormat;
  /** source 'team': the opponent's saved team. */
  opponentTeamId: string;
  /** source 'preset': the Custom Battle configuration. */
  presetId: string;
  /** source 'custom': opponents built right in the simulator. */
  custom: CustomBattleConfig;
  /**
   * source 'custom' with random opponents: how many different teams are rolled
   * (the runs cycle through them); 0 = every run gets a freshly rolled team.
   */
  randomTeams: number;
  challenge: SimChallengeSetup;
  runs: number;
}

export function defaultSimulationSetup(playerTeamId = ''): SimulationSetup {
  return {
    playerTeamId,
    source: 'team',
    format: 'singles',
    opponentTeamId: '',
    presetId: '',
    custom: defaultCustomBattleConfig(),
    randomTeams: SIM_MAX_VARIANTS,
    challenge: {
      kind: 'gyms',
      regionId: 'kanto',
      options: { ...DEFAULT_RUN_OPTIONS },
      champion: false,
      cup: null,
      tournamentSize: 8,
    },
    runs: 1000,
  };
}

/** Runs clamped to 1..{@link SIM_MAX_RUNS} (non-numbers become 1). */
export function clampRuns(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(SIM_MAX_RUNS, Math.round(n)));
}

/** Random team count clamped to 0..`runs` (0 = a new team every run; non-numbers become 0). */
export function clampRandomTeams(v: unknown, runs: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(runs, Math.round(n)));
}

/** A tournament's rounds for `size` entrants (4 → 2, 8 → 3, 16 → 4). */
export function tournamentRounds(size: TournamentSize): number {
  return Math.round(Math.log2(size));
}

/** A tournament size from untrusted data (default 8). */
export function sanitizeTournamentSize(v: unknown): TournamentSize {
  return isTournamentSize(v) ? v : 8;
}
