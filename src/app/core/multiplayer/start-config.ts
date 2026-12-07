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

/** Where seat `seat` fights for a mode (1 vs 1: one owner per side, pos null). */
export function assignmentFor(mode: MultiplayerMode, seat: number, name: string, avatarId: string): SeatAssignment {
  if (isOneVsOneMode(mode)) {
    return { seat, side: seat === 0 ? 'player' : 'opponent', pos: null, name, avatarId, npc: false };
  }
  // Multi battles: seats 0/1 on the player side, 2/3 on the opponent side.
  const side: Side = seat < 2 ? 'player' : 'opponent';
  const pos = (seat % 2) as SlotPos;
  return { seat, side, pos, name, avatarId, npc: false };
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
  return {
    sessionId,
    mode,
    format,
    seed: randomSeed(),
    // The host rolls the field once, so both devices show the same background.
    background: extras.background ?? background(randomOutdoorScene(), timeOfDay(new Date())),
    ...(turnSeconds > 0 ? { turnSeconds } : {}),
    seats: input.seats.map((s) => {
      const a = assignmentFor(mode, s.seat, s.name, s.avatarId);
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
              input.seats
                .map((s) => assignmentFor(mode, s.seat, s.name, s.avatarId))
                .filter((a) => !a.npc)
                .map((a) => [a.seat, extras.items!.bag!]),
            ),
            ...(extras.items.maxUsesPerBattle ? { maxUsesPerBattle: extras.items.maxUsesPerBattle } : {}),
          },
        }
      : {}),
  };
}
