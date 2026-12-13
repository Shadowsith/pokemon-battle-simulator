import { MOVE_LIBRARY, Move } from '../../models/move.model';
import { Slot, FieldView, targetChoices } from '../battle-format';

/**
 * Struggle (Gen 4+): the only move a Pokémon with no usable move left gets
 * offered. Typeless 50 BP, recoil ¼ of the user's max HP, no PP, ignores
 * Choice lock - the engine resolves it like any other damaging move.
 */
export const STRUGGLE_MOVE: Move = MOVE_LIBRARY.find((m) => m.showdownId === 'struggle')!;

/** A command for one battle position, chosen in the command phase. */
export type Command =
  | { kind: 'move'; move: Move; target: Slot | null }
  | { kind: 'switch'; to: number }
  | { kind: 'item'; itemId: string; target: number /* party idx */; moveId?: string };

/** One move the owner of a slot may pick right now. */
export interface MoveOption {
  move: Move;
  /** PP left; null when the side's PP isn't tracked (the NPC). */
  pp: number | null;
  /** i18n key of why the move is forbidden (Encore, Choice item, Assault Vest); null when allowed. */
  locked: string | null;
}

/** One bag item a position's trainer may use right now, with its valid targets. */
export interface ItemOffer {
  itemId: string;
  /** Party indices the item can be used on (empty = it would have no effect). */
  targets: number[];
}

/** What the battle asks a side for one of its positions in the command phase. */
export interface CommandRequest {
  slot: Slot;
  moves: MoveOption[];
  /** Party indices the slot may switch to. */
  switches: number[];
  /** Consumable bag items this position's trainer may use (empty = bag closed / none left). */
  items: ItemOffer[];
}

/**
 * Who decides for one side of the battle. The battle flow awaits these in
 * order; a controller may answer at once (the NPC), after menu input (the
 * local player), or after a network round trip (a multiplayer guest).
 */
export interface SideController {
  /**
   * Commands for the side's positions that need one this turn, indexed by
   * position (`requests` is never empty). `announce` asks the local player
   * "Was wird X tun?" instead of keeping the last result line.
   */
  chooseCommands(requests: CommandRequest[], announce: boolean): Promise<(Command | null)[]>;
  /** The party index to send into a fainted position (one of `options`). */
  chooseReplacement(slot: Slot, options: number[]): Promise<number>;
  /** The party index that takes over after a Baton Pass (one of `options`). */
  chooseBatonTaker(slot: Slot, options: number[]): Promise<number>;
  /**
   * The party index sent in after a pivot (U-turn, Volt Switch, one of
   * `options`); nothing is passed on, the outgoing Pokémon is just recalled.
   */
  choosePivotTaker(slot: Slot, options: number[]): Promise<number>;
}

/** Usable moves of a request: allowed and with PP left. */
export function usableMoves(req: CommandRequest): MoveOption[] {
  return req.moves.filter((o) => !o.locked && (o.pp === null || o.pp > 0));
}

/**
 * Whether `cmd` is a legal answer to `req`: a usable move with a valid target,
 * or a switch to an offered reserve. The flow checks every command, so a
 * remote controller can't send moves or switches its side doesn't have.
 */
export function isValidCommand(req: CommandRequest, cmd: Command | null, field: FieldView): boolean {
  if (!cmd) return false;
  if (cmd.kind === 'switch') return req.switches.includes(cmd.to);
  if (cmd.kind === 'item') {
    const offer = req.items.find((o) => o.itemId === cmd.itemId);
    return !!offer && offer.targets.includes(cmd.target);
  }
  if (!usableMoves(req).some((o) => o.move.showdownId === cmd.move.showdownId)) return false;
  if (!cmd.target) return true;
  const choices = targetChoices(cmd.move, req.slot, field);
  // Target-agnostic moves (Struggle's randomNormal) offer no choices; the
  // engine picks the foe itself, so any (or no) target is fine.
  if (!choices.length) return true;
  return choices.some((t) => t.side === cmd.target!.side && t.pos === cmd.target!.pos);
}
