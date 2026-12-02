import { Move } from '../../models/move.model';
import { Slot } from '../battle-format';

/** intro = "VS" screen, fight = the battle proper, result = win/loss screen. */
export type BattlePhase = 'intro' | 'fight' | 'result';

/**
 * A move that ties up a slot across turns: a two-turn move being charged
 * (`semiInvuln` = the user is hidden on turn 1), or the mandatory rest turn a
 * recharge move like Hyper Beam forces afterwards (`recharge`). `target` keeps
 * the chosen target for the release turn.
 */
export type ChargeState = { move: Move; semiInvuln: boolean; recharge?: boolean; target?: Slot | null };

/** One queued action of a round, ordered by `orderActions`. */
export interface TurnAction {
  slot: Slot;
  /** Party index of the actor when chosen; the action is dropped if it left the field. */
  partyIdx: number;
  kind: 'move' | 'switch';
  move?: Move;
  target?: Slot | null;
  switchTo?: number;
  priority: number;
  speed: number;
}
