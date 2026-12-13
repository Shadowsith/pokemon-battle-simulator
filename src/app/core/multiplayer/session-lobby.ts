import { BattleFormat } from '../battle/battle-format';
import { CoopRunChoice, MultiplayerMode, teamPreviewOf } from '../battle/engine/events';
import { TeamPokemon } from '../models/team.model';
import { TournamentConfig } from '../models/tournament.model';
import { MinigameDifficulty } from '../minigames/minigame-types';
import { LobbyMessage, LobbySpectator, PROTOCOL_VERSION } from './protocol';
import { PeerId } from './transport';

/** The seat shape the lobby message builder reads (a `SeatState` fits). */
export interface LobbySeatState {
  seat: number;
  peer: PeerId | null;
  name: string;
  avatarId: string;
  team: TeamPokemon[] | null;
  ready: boolean;
  connected: boolean;
  /** Minigame mode: the species this seat picked in the lobby. */
  species?: number;
}

/** Everything the lobby snapshot carries besides the seats and spectators. */
export interface LobbyContext {
  mode: MultiplayerMode;
  format: BattleFormat;
  run?: CoopRunChoice;
  tournament?: TournamentConfig;
  minigame?: { game: string; difficulty: MinigameDifficulty };
}

/**
 * The `lobby` message of one session snapshot, built from plain inputs (split
 * out of session.ts). Seats carry a team preview only; the spectator list comes
 * from the roster.
 */
export function buildLobbyMessage(ctx: LobbyContext, seats: readonly LobbySeatState[], spectators: readonly LobbySpectator[]): LobbyMessage {
  const lobbySeats = seats.map((s) => ({
    seat: s.seat,
    peer: s.peer,
    name: s.name,
    avatarId: s.avatarId,
    teamPreview: s.team ? teamPreviewOf(s.team) : null,
    ready: s.ready,
    connected: s.connected,
    ...(s.species !== undefined ? { species: s.species } : {})
  }));
  return {
    v: PROTOCOL_VERSION,
    t: 'lobby',
    mode: ctx.mode,
    format: ctx.format,
    seats: lobbySeats,
    spectators: [...spectators],
    ...(ctx.run ? { run: ctx.run } : {}),
    ...(ctx.tournament ? { tournament: ctx.tournament } : {}),
    ...(ctx.minigame ? { game: ctx.minigame.game } : {})
  };
}

/**
 * The per-viewer copy of a lobby message: the viewer's own seat keeps its item
 * preview, every other seat's preview carries no items (null). A guest must
 * not learn the foe's held items from the lobby, and a spectator (`viewerSeat`
 * null) gets none at all. The host's own screen reads the unfiltered message.
 */
export function lobbyForViewer(msg: LobbyMessage, viewerSeat: number | null): LobbyMessage {
  return {
    ...msg,
    seats: msg.seats.map((s) => {
      if (s.seat === viewerSeat || !s.teamPreview) return s;
      return {
        ...s,
        teamPreview: { ...s.teamPreview, items: s.teamPreview.items.map(() => null) }
      };
    })
  };
}
