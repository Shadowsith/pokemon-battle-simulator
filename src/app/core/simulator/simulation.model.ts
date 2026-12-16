import type { BattleFormat } from '../battle/battle-format';
import type { RunRecoveryRules } from '../models/run-recovery-rules.model';
import type { RunMon } from '../models/trainer-run.model';

/**
 * Data shapes of the simulator (docs/simulator-concept.md): the plan the
 * worker plays through and the statistics it hands back. Everything here is
 * plain JSON, so plans and results cross the worker boundary and are stored /
 * exported as they are.
 */

/** Rounds after which a simulated battle counts as a draw (time limit). */
export const SIM_TURN_LIMIT = 300;
/** Runs per simulation: at least 1, at most this many. */
export const SIM_MAX_RUNS = 10_000;
/** How many differently rolled opponent sets a simulation with random opponents uses. */
export const SIM_MAX_VARIANTS = 25;

/** One NPC trainer of a simulated run: a fixed party and an optional bag. */
export interface SimOpponent {
  name: string;
  team: RunMon[];
  /** Bag items (id → count) the trainer may use; absent = none. */
  bag?: Record<string, number>;
}

/** One playable version of the scenario: the player's party and the fights in order. */
export interface SimVariant {
  player: RunMon[];
  fights: SimOpponent[];
}

/** How the fights of a run are played and what survives between them. */
export interface SimRules {
  /** What carries over between fights of a run (ignored with a single fight). */
  recovery: RunRecoveryRules;
  /** Bag the player's AI starts every fight with; null = none. */
  playerBag: Record<string, number> | null;
  /** Max items one trainer may use per battle (0 = unlimited). */
  maxItemUses: number;
}

/** Everything the worker needs to play a simulation (Angular-free, JSON). */
export interface SimPlan {
  format: BattleFormat;
  /** Run `i` plays `variants[i % variants.length]`. */
  variants: SimVariant[];
  rules: SimRules;
  /** Names the runs' seeds: run `i` uses `${seed}:${i}`, fight `k` `${seed}:${i}:${k}`. */
  seed: string;
  turnLimit: number;
}

// --- statistics --------------------------------------------------------------

/** One fight position of the scenario (stage `k` of every run). */
export interface SimStageStats {
  /** Runs that reached this fight. */
  reached: number;
  /** ... and won it. */
  won: number;
  /** ... and hit the time limit. */
  timeouts: number;
  /** Sum of rounds over every played fight at this stage. */
  turns: number;
  /** Sum of the player's Pokémon still standing after a won fight. */
  survivors: number;
}

/** One of the player's Pokémon over every fight it was part of. */
export interface SimMonStats {
  /** Party slot (0-based). */
  slot: number;
  dexId: number;
  /** Fights in which this Pokémon was in the party. */
  fights: number;
  /** Fights it ended fainted. */
  faints: number;
  /** Opposing Pokémon it knocked out (credited to the last attacker). */
  kos: number;
  /** Sum of its HP fraction (0..1) at the end of each fight. */
  hpLeft: number;
  /** Uses per move id. */
  moves: Record<string, number>;
}

/** One opposing species over every fight it took part in. */
export interface SimOpponentStats {
  dexId: number;
  fights: number;
  /** Fights it ended fainted. */
  faints: number;
}

/** The aggregated result of a simulation (mergeable; workers send partial ones). */
export interface SimulationStats {
  /** Finished runs. */
  runs: number;
  /** Runs where every fight was won. */
  wins: number;
  /** Runs that ended on the time limit. */
  timeouts: number;
  /** Fights played over all runs. */
  battles: number;
  /** Rounds over all fights. */
  turns: number;
  /** Fights per round count ("12" → 37 fights lasted 12 rounds). */
  turnHistogram: Record<string, number>;
  /** Per fight position of the scenario. */
  stages: SimStageStats[];
  /** Keyed by party slot and dex number (`monKey`). */
  mons: Record<string, SimMonStats>;
  /** Keyed by dex number. */
  opponents: Record<string, SimOpponentStats>;
  /** Per run, in run order: 'w' won, 'l' lost, 't' time limit. */
  outcomes: string;
}

/** The result of one fight, as the runner reports it. */
export interface SimFightResult {
  outcome: 'win' | 'loss' | 'timeout';
  turns: number;
}

/** Outcome letter of a run in {@link SimulationStats.outcomes}. */
export type SimRunOutcome = 'w' | 'l' | 't';
