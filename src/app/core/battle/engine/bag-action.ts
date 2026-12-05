import { Slot, SlotPos } from '../battle-format';
import { BagItemContext, applyBagItem } from '../bag-effects';
import { bagItem } from '../../models/bag-item.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import { joinLines, L } from '../log-line';
import { BattleState } from './battle-state';
import { BattlePresenter } from './presenter';
import { TurnAction } from './types';

/**
 * Executes one item action of a round: the trainer's bag loses one item, the
 * effect lands on the target party member (active or benched), and the use is
 * shown through the presenter and the log. Items run first in the round (see
 * `orderActions`), so the target is still in the state it was chosen in.
 */
export async function executeBagAction(
  state: BattleState,
  presenter: BattlePresenter,
  calc: DamageCalcService,
  action: TurnAction & { kind: 'item' },
): Promise<void> {
  const s = state;
  const side = action.slot.side;
  const item = bagItem(action.itemId ?? '');
  const bag = s.bagOf(side, action.slot.pos);
  const targetIdx = action.itemTarget ?? -1;
  const mon = s.teamOf(side)[targetIdx];
  if (!item || !bag || !mon || !bag.take(item.id)) return;

  s.itemUses[side].push({ turn: s.turnCount, itemId: item.id });

  const ctx: BagItemContext = {
    moves: s.movesFor(side, targetIdx),
    ppOf: (moveId) => {
      if (!s.ppSides[side]) return null;
      const move = ctx.moves.find((m) => m.showdownId === moveId);
      return s.movePp()[s.ppKey(side, targetIdx, moveId)] ?? (move ? calc.maxPp(move) : null);
    },
    maxPp: (move) => calc.maxPp(move),
  };
  const result = applyBagItem(item, mon, action.moveId ?? null, ctx);
  s.patchParty(side, targetIdx, result.patch);
  if (result.pp && s.ppSides[side]) {
    s.movePp.update((m) => ({
      ...m,
      ...Object.fromEntries(
        Object.entries(result.pp!).map(([moveId, pp]) => [s.ppKey(side, targetIdx, moveId), pp]),
      ),
    }));
  }

  const useLine =
    side === 'player'
      ? L('battle.log.bag.useSelf', { item: { item: item.id } })
      : L('battle.log.bag.useNpc', { npc: s.npcName(), item: { item: item.id } });
  s.log.set(joinLines(useLine, result.log));

  // Animation on the target's sprite when it is active; a bench target is log-only.
  const activePos = s.activeOf(side).indexOf(targetIdx);
  const targetSlot: Slot | null = activePos >= 0 ? { side, pos: activePos as SlotPos } : null;
  await presenter.useItem(item.id, targetSlot);
  await presenter.wait(450);
}
