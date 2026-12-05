import { BattlePokemon } from '../../core/models/pokemon.model';
import { Slot } from '../../core/battle/battle-format';

export type MenuState =
  | 'main'
  | 'fight'
  | 'target'
  | 'pokemon'
  | 'bag'
  | 'bagTarget'
  | 'bagMove'
  | 'forfeit';
export type { BattlePhase, ChargeState, TurnAction } from '../../core/battle/engine/types';
export type { Command } from '../../core/battle/engine/controller';

/** Everything the template needs to draw one battle position. */
export interface SlotView {
  slot: Slot;
  key: string;
  mon: BattlePokemon;
  acting: boolean;
}

/** Hint shown on a move button: effectiveness against one foe. */
export interface MoveHint {
  kind: 'status' | 'immune' | 'weak' | 'neutral' | 'strong';
  label: string;
  short: string;
  foe: string | null;
}

/** One of a trainer's six Poké Ball emblems: owned / on the field / knocked out. */
export interface PartyEmblem {
  owned: boolean;
  active: boolean;
  fainted: boolean;
}
