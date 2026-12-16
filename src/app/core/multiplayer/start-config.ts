import { BattleFormat, Side, SlotPos } from '../battle/battle-format';
import { background, randomOutdoorScene, timeOfDay } from '../battle/battle-background';
import {
  EngineConfig,
  MULTI_TEAM_SIZE,
  MultiplayerMode,
  SeatAssignment,
  isOneVsOneMode,
} from '../battle/engine/events';
import { randomSeed } from '../battle/engine/rng';
import type { TeamPokemon } from '../models/team.model';
import { matchKey } from './tournament-run';
import { StartExtras } from './coop-run';

/** The battle id of a start config: "round:index" for a tournament PvP match, else 'main'. */
export function battleIdOf(config: EngineConfig): string {
  return config.tournament ? matchKey(config.tournament.round, config.tournament.index) : 'main';
}

/**
 * Where seat `seat` fights for a mode (1 vs 1: one owner per side, pos null).
 * `rank` is the seat's place among the battle's seats in seat order (default:
 * the seat number): an online room has no player on seat 0, so its four 2 vs 2
 * players sit on seats 1–4 and still split 2 + 2.
 */
export function assignmentFor(
  mode: MultiplayerMode,
  seat: number,
  name: string,
  avatarId: string,
  rank: number = seat,
): SeatAssignment {
  if (isOneVsOneMode(mode)) {
    return { seat, side: seat === 0 ? 'player' : 'opponent', pos: null, name, avatarId, npc: false };
  }
  // Multi battles: the first two seats on the player side, the next two on the opponent side.
  const side: Side = rank < 2 ? 'player' : 'opponent';
  const pos = (rank % 2) as SlotPos;
  return { seat, side, pos, name, avatarId, npc: false };
}

/** The seats standing on `side`, ordered by position (a multi battle's party order). */
export function seatsOnSide(config: Pick<EngineConfig, 'seats'>, side: Side): SeatAssignment[] {
  return config.seats.filter((s) => s.side === side).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || a.seat - b.seat);
}

/** A side's trainers as one name ("A & B"), for the 2 vs 2 screens. */
export function teamName(config: Pick<EngineConfig, 'seats'>, side: Side): string {
  return seatsOnSide(config, side)
    .map((s) => s.name)
    .join(' & ');
}

/** What {@link buildStartConfig} needs from the host session. */
export interface StartConfigInput {
  sessionId: string;
  mode: MultiplayerMode;
  format: BattleFormat;
  /** Optional turn timer in seconds (0 = off). */
  turnSeconds: number;
  /** The current field: NPC, run leg, tournament match, items, background. */
  extras: StartExtras;
  /** The seats taking part, with their validated teams. */
  seats: readonly { seat: number; name: string; avatarId: string; team: TeamPokemon[] }[];
  /** Tournament PvP matches: override which seat stands on which engine side. */
  sides?: ReadonlyMap<number, Side>;
}

/** Builds the `start` payload for a battle from the host's session state. */
export function buildStartConfig(input: StartConfigInput): EngineConfig {
  const { sessionId, mode, format, turnSeconds, extras } = input;
  const ranked = [...input.seats].sort((a, b) => a.seat - b.seat);
  return {
    sessionId,
    mode,
    format,
    seed: randomSeed(),
    // The host rolls the field once, so both devices show the same background.
    background: extras.background ?? background(randomOutdoorScene(), timeOfDay(new Date())),
    ...(turnSeconds > 0 ? { turnSeconds } : {}),
    seats: ranked.map((s, rank) => {
      const a = assignmentFor(mode, s.seat, s.name, s.avatarId, rank);
      const side = input.sides?.get(s.seat);
      return side ? { ...a, side } : a;
    }),
    // Multi battles: each player brings their first three.
    teams: Object.fromEntries(
      input.seats.map((s) => [s.seat, isOneVsOneMode(mode) ? s.team : s.team.slice(0, MULTI_TEAM_SIZE)]),
    ),
    ...(extras.npc ? { npc: extras.npc } : {}),
    ...(extras.run ? { run: extras.run } : {}),
    ...(extras.tournament ? { tournament: extras.tournament } : {}),
    // Items: every human seat gets the lobby's bag (both PvP players the same).
    ...(extras.items?.bag
      ? {
          items: {
            bags: Object.fromEntries(
              ranked
                .map((s, rank) => assignmentFor(mode, s.seat, s.name, s.avatarId, rank))
                .filter((a) => !a.npc)
                .map((a) => [a.seat, extras.items!.bag!]),
            ),
            ...(extras.items.maxUsesPerBattle ? { maxUsesPerBattle: extras.items.maxUsesPerBattle } : {}),
          },
        }
      : {}),
  };
}
