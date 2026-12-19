import { BattleFormat, Side, Slot, SlotPos, slotKey } from '../battle-format';
import { BattleBackground } from '../battle-background';
import { LogLine } from '../log-line';
import { WeatherKind } from '../weather';
import { SideConditions } from '../side-conditions';
import { TerrainKind } from '../field-effects';
import { BattlePokemon } from '../../models/pokemon.model';
import { NatureId } from '../../models/nature.model';
import { TeamPokemon } from '../../models/team.model';
import type { RunCarry } from '../../services/trainer-run.service';
import { BattlePhase } from './types';

/**
 * The battle engine's wire contract (docs/multiplayer-concept.md): what the
 * host sends its guests and what they answer. Plain, serialisable data.
 *
 * The host's engine shows a battle through its {@link BattlePresenter};
 * the `BroadcastPresenter` turns every presenter call into a
 * {@link BattleEvent}: the call itself plus the part of the {@link BattleView}
 * that changed since the previous event. A guest applies the patch to its own
 * view and replays the call on its own presenter, so both screens show the
 * same battle without the guest calculating anything.
 *
 * Slots, sides and outcomes are always written from the host engine's point
 * of view (`player` = seat 0 in 1 vs 1); a guest flips them (perspective.ts).
 */

/** A slot reference that survives JSON: "p0", "p1", "o0", "o1". */
export type SlotRef = string;

export function refOf(slot: Slot): SlotRef {
  return slotKey(slot);
}

export function slotFromRef(ref: SlotRef): Slot | null {
  if (!/^[po][01]$/.test(ref)) return null;
  return { side: ref[0] === 'p' ? 'player' : 'opponent', pos: Number(ref[1]) as SlotPos };
}

// --- events -------------------------------------------------------------------

/** One {@link BattlePresenter} call; moves travel as their showdown id. */
export type PresenterCall =
  | { m: 'wait'; ms: number }
  | { m: 'moveSound'; move: string }
  | { m: 'hitSound'; effectiveness: number }
  | { m: 'cry'; dexId: number; faint?: boolean }
  | { m: 'stopMusic' }
  | { m: 'playMove'; move: string; user: SlotRef; target: SlotRef; phase?: 'charge' | 'release' }
  | { m: 'hitFlash'; slot: SlotRef; move: string }
  | { m: 'dodge'; slot: SlotRef }
  | { m: 'blownAway'; slot: SlotRef }
  | { m: 'protect'; move: string; user: SlotRef; foe: SlotRef }
  | { m: 'guard'; move: string; slots: SlotRef[] }
  | { m: 'blocked'; slot: SlotRef }
  | { m: 'substitute'; slot: SlotRef }
  | { m: 'substituteFade'; slot: SlotRef }
  | { m: 'useItem'; item: string; slot: SlotRef | null }
  | { m: 'hide'; slots: SlotRef[] }
  | { m: 'prepareSendOut'; slot: SlotRef }
  | { m: 'sendOut'; slot: SlotRef }
  | { m: 'recall'; slot: SlotRef }
  | { m: 'faint'; slot: SlotRef };

/** What a battle screen shows: the part of the battle state guests mirror. */
export interface BattleView {
  format: BattleFormat;
  phase: BattlePhase;
  outcome: 'win' | 'loss' | null;
  log: LogLine | null;
  /** The current round (1-based once the first round runs), for the event log. Older hosts leave it out. */
  turn?: number;
  playerTeam: BattlePokemon[];
  opponentTeam: BattlePokemon[];
  activePlayer: number[];
  activeOpponent: number[];
  /** Substitute HP per slot key. */
  substitutes: Record<string, number>;
  /** The weather on the field and its remaining turns; null under clear sky. */
  weather: { kind: WeatherKind; turns: number } | null;
  /** The terrain on the field and its remaining turns; null without one. */
  terrain: { kind: TerrainKind; turns: number } | null;
  /** Trick Room and its remaining turns; null while inactive. */
  trickRoom: { turns: number } | null;
  /** Tailwind turns left per side (0 = none). */
  tailwind: Record<Side, number>;
  /** Taunted slots with the turns left, keyed by slot ("p0", "o1" …). */
  taunts: Record<string, { turns: number }>;
  /** Leech Seed: seeded slot key → the seeder's slot key. */
  leechSeed: Record<string, string>;
  /** Perish Song counters per slot key (3 … 0). */
  perishSong: Record<string, number>;
  /** Trapped slots → the party member that trapped them. */
  trappers: Record<string, { side: Side; partyIdx: number }>;
  /** The player side's field conditions (entry hazards, screens). */
  playerConditions: SideConditions;
  /** The opponent side's field conditions (entry hazards, screens). */
  opponentConditions: SideConditions;
  /** Bag contents per owner position ("p0", "o1" …): item id → count. */
  bags: Record<string, Record<string, number>>;
}

/** The view fields that changed (each sent whole). */
export type ViewPatch = Partial<BattleView>;

/**
 * One step of the battle as the host showed it. `patch` is applied before
 * the call; `swap` is the state change a `substitute` / `substituteFade`
 * call applies mid-animation. A `call` of null only carries a patch (the
 * battle's end, a forfeit).
 */
export interface BattleEvent {
  seq: number;
  call: PresenterCall | null;
  patch?: ViewPatch;
  swap?: ViewPatch;
}

// --- requests and answers -------------------------------------------------------

/** One move the commanded Pokémon may pick, with its PP and why it is locked (i18n key). */
export interface WireMoveOption {
  moveId: string;
  pp: number | null;
  locked: string | null;
}

/** One bag item a position may use, with its valid target party indices. */
export interface WireItemOffer {
  itemId: string;
  targets: number[];
}

/** What one position may do this turn. */
export interface WireCommandRequest {
  slot: SlotRef;
  moves: WireMoveOption[];
  /** Party indices the position may switch to. */
  switches: number[];
  /** Bag items the position's trainer may use (empty = none allowed / left). */
  items: WireItemOffer[];
}

/**
 * What the host asks a guest to decide. `afterSeq` is the last event sent
 * before the question: the guest asks its player only once it has played that far.
 */
export type WireRequest = { requestId: string; afterSeq: number } & (
  | { kind: 'commands'; announce: boolean; requests: WireCommandRequest[] }
  | { kind: 'replacement' | 'baton' | 'pivot'; slot: SlotRef; options: number[] }
);

/** A command for one position. */
export type EngineCommand =
  | { kind: 'move'; moveId: string; target: SlotRef | null }
  | { kind: 'switch'; to: number }
  | { kind: 'item'; itemId: string; target: number; moveId?: string };

/** A guest's answer to a {@link WireRequest}: commands per position, a party pick, or giving up. */
export type WireAnswer =
  | { kind: 'commands'; cmds: (EngineCommand | null)[] }
  | { kind: 'pick'; partyIdx: number }
  | { kind: 'forfeit' };

// --- session config ----------------------------------------------------------------

/** Which seat stands where: seat index → side / position (multi battles bind owners). */
export interface SeatAssignment {
  seat: number;
  side: Side;
  /** One position in multi battles (2 vs 2, coop); null = the owner runs the whole side (1 vs 1). */
  pos: SlotPos | null;
  name: string;
  avatarId: string;
  /** True when this seat is driven by the NPC instead of a device. */
  npc: boolean;
}

export type MultiplayerMode = 'pvp-1v1' | 'pvp-2v2' | 'coop' | 'coop-run' | 'tournament' | 'minigame';

/** Battles with one player per side, each with their whole team (PvP 1 vs 1, a tournament final). */
export function isOneVsOneMode(mode: MultiplayerMode): boolean {
  return mode === 'pvp-1v1' || mode === 'tournament';
}

/** Pokémon each player brings into a multi battle (coop, 2 vs 2), as in the games. */
export const MULTI_TEAM_SIZE = 3;

/** One NPC party member on the wire: species, moves (showdown ids), item and nature. */
export interface NpcMon {
  speciesNum: number;
  name: string;
  types: string[];
  moves: string[];
  item: string | null;
  /** Nature id; absent on old hosts = the neutral default. */
  nature?: NatureId;
}

/** Coop: the NPC trainer both players fight (rolled by the host, or a coop run's authored trainer). */
export interface NpcTrainer {
  avatarId: string;
  /** An authored trainer's name; absent = named after the avatar. */
  name?: string;
  team: NpcMon[];
}

/** Which run a coop run goes through: the Top-Vier, the gym leaders, or the Masters 8. */
export type CoopChallenge = 'elite-four' | 'gyms' | 'masters-eight';

/** Coop run: the run's choice, as the lobby shows it. */
export interface CoopRunChoice {
  challenge: CoopChallenge;
  regionId: string;
  /** Top-Vier only: the region's champion is fought as an extra final trainer. */
  champion?: boolean;
}

/** Coop run: which fight of the run this battle is, and what carries over into it. */
export interface CoopRunLeg extends CoopRunChoice {
  /** Index of this fight's trainer in the region's roster. */
  index: number;
  /** Fights in the run. */
  total: number;
  /** Status and PP of the players' shared party from the previous won fight; null on the first. */
  carry: RunCarry | null;
}

/** The `start` payload: everything a guest needs to set up the battle screen. */
export interface EngineConfig {
  sessionId: string;
  mode: MultiplayerMode;
  format: BattleFormat;
  /** Host-chosen seed for the engine's rng. */
  seed: string;
  /** Host-picked scene and time of day, so both devices show the same field. */
  background?: BattleBackground;
  /** Optional turn timer in seconds (0/absent = off); when it runs out, the engine's AI picks. */
  turnSeconds?: number;
  seats: SeatAssignment[];
  /** Sanitised teams per seat (the host validated them in the lobby; multi battles: at most {@link MULTI_TEAM_SIZE}). */
  teams: Record<number, TeamPokemon[]>;
  /** Coop: the NPC on the other side. */
  npc?: NpcTrainer;
  /** Coop run: this fight's place in the run. */
  run?: CoopRunLeg;
  /** Tournament: the bracket match this PvP battle decides. */
  tournament?: TournamentMatchRef;
  /** Consumable bag items: the starting bag per seat and the per-battle use limit. */
  items?: EngineItems;
}

/** Bag items in a multiplayer battle, chosen by the lobby host (both PvP players get the same). */
export interface EngineItems {
  /** Starting bag per seat (multi battles: one per player). */
  bags?: Record<number, Record<string, number>>;
  /** Max items one trainer may use in one battle (0/absent = unlimited). */
  maxUsesPerBattle?: number;
}

/** A match in a multiplayer tournament's bracket. */
export interface TournamentMatchRef {
  round: number;
  index: number;
}

/** Coop modes: both players on the player side, against an NPC. */
export function isCoopMode(mode: MultiplayerMode): boolean {
  return mode === 'coop' || mode === 'coop-run';
}

/** PvP 2 vs 2: two teams of two players, each player owns one position of their side. */
export function isTeamMode(mode: MultiplayerMode): boolean {
  return mode === 'pvp-2v2';
}

/** Players a 2 vs 2 battle needs (two per side). */
export const TEAM_BATTLE_SEATS = 4;

/** A compact, serialisable view of a seat's team for the lobby list. */
export interface TeamPreview {
  count: number;
  /** National dex numbers, for sprites. */
  species: number[];
  items: (string | null)[];
}

export function teamPreviewOf(team: TeamPokemon[]): TeamPreview {
  return {
    count: team.length,
    species: team.map((p) => p.speciesNum),
    items: team.map((p) => p.item ?? null)
  };
}
