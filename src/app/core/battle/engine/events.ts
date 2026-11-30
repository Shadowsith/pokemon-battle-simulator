import { BattleFormat, Side, Slot, SlotPos, slotKey } from '../battle-format';
import { MajorStatus, StatKey } from '../../models/pokemon.model';
import { TeamPokemon } from '../../models/team.model';

/**
 * The headless battle engine's output contract (see docs/multiplayer-concept.md,
 * section A). The engine produces an ordered, serialisable stream of
 * {@link BattleEvent}s; clients only render them and never calculate anything.
 * Every event carries `seq`, the engine's global sequence number, so a client
 * can ack its position and ask for a resend after a reconnect.
 *
 * This file is plain TypeScript (no Angular, no DOM) so the same engine code
 * can run on a device, in a browser tab, or on a dedicated server.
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

/** One serialisable battle event. `seq` is assigned by the engine. */
export type BattleEvent =
  | { seq: number; t: 'log'; line: string }
  | { seq: number; t: 'moveUsed'; slot: SlotRef; moveId: string; moveName: string }
  | { seq: number; t: 'hit'; slot: SlotRef; target: SlotRef; damage: number; effectiveness: number; moveId: string }
  | { seq: number; t: 'miss'; slot: SlotRef; target: SlotRef | null; moveId: string }
  | { seq: number; t: 'hp'; slot: SlotRef; hp: number; maxHp: number; delta: number }
  | { seq: number; t: 'status'; slot: SlotRef; status: MajorStatus | null; message?: string }
  | { seq: number; t: 'boosts'; slot: SlotRef; boosts: Partial<Record<StatKey, number>> }
  | { seq: number; t: 'itemUsed'; slot: SlotRef; itemId: string }
  | { seq: number; t: 'itemReveal'; slot: SlotRef; itemId: string }
  | { seq: number; t: 'protect'; slot: SlotRef; moveId: string; blocked: boolean }
  | { seq: number; t: 'faint'; slot: SlotRef }
  | { seq: number; t: 'sendOut'; slot: SlotRef; partyIdx: number; name: string; dragged?: boolean }
  | { seq: number; t: 'recall'; slot: SlotRef }
  | { seq: number; t: 'turnEnd'; turn: number }
  | { seq: number; t: 'battleEnd'; winner: Side | null; reason: string };

/** A command a slot owner submits in answer to a {@link Request}. */
export type EngineCommand =
  | { kind: 'move'; moveId: string; target: SlotRef | null }
  | { kind: 'switch'; to: number };

/** One move the owner of a slot may pick right now. */
export interface MoveOption {
  moveId: string;
  pp: number;
  /** Why the move is forbidden ("Zugabe", "Wahl-Item", "Offensivweste"); null when allowed. */
  disabledReason: string | null;
}

/** What the engine asks a slot owner to decide. */
export interface Request {
  requestId: string;
  kind: 'command' | 'replacement';
  slot: SlotRef;
  owner: number;
  options: {
    moves: MoveOption[];
    /** Party indices the owner may switch to (empty when none / not allowed). */
    switches: number[];
  };
}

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

export type MultiplayerMode = 'pvp-1v1' | 'pvp-2v2' | 'coop' | 'coop-run';

/** The `start` payload: everything a client needs to render the battle. */
export interface EngineConfig {
  sessionId: string;
  mode: MultiplayerMode;
  format: BattleFormat;
  /** Host-chosen seed; with the same commands the event stream is reproducible. */
  seed: string;
  seats: SeatAssignment[];
  /** Sanitised teams per seat (the host validated them in the lobby). */
  teams: Record<number, TeamPokemon[]>;
}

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
