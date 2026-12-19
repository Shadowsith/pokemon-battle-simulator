import { Move } from '../../../models/move.model';
import { Slot } from '../../battle-format';
import { itemSwap } from '../../item-disruption';
import { L, itemRef, joinLines, monRef } from '../../log-line';
import { PowerMoveResolver } from './power-moves';

/** Moves that shuffle what is on the field: Trick / Switcheroo (items) and Whirlwind / Roar / Dragon Tail (Pokémon). */
export class DisplacementMoveResolver extends PowerMoveResolver {
  /**
   * Trick / Switcheroo (Gen 8): the user's and the target's held items trade
   * places, like the sim's `onHit`. The swap fails per target when both hold
   * nothing or either item cannot leave its holder (its own Mega Stone, a
   * Z-crystal, a species-bound item); one side holding nothing is fine - the
   * other's item simply moves over, with no "received" line for the side that
   * ends up empty (the sim logs that silently). Receiving any item clears a
   * stale Choice lock on both sides: like the sim's `choicelock` volatile,
   * the lock is gone with the item change and only re-set by the next move
   * its holder uses while holding a Choice item.
   */
  protected async performItemSwap(move: Move, user: Slot, targets: Slot[]): Promise<void> {
    const s = this.state;
    const me = () => s.monAt(user)!;
    for (const t of targets) {
      const foe = s.monAt(t)!;
      const swap = itemSwap(me(), foe);
      await this.presenter.wait(600);
      if (!swap) {
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        continue;
      }
      s.patchSlot(user, { item: swap.userItem, itemRevealed: true });
      s.patchSlot(t, { item: swap.targetItem, itemRevealed: true });
      s.clearChoiceLock(user);
      s.clearChoiceLock(t);
      s.log.set(
        joinLines(
          L('battle.log.item.trickSwap', { name: monRef(me()), target: monRef(foe) }),
          swap.targetItem
            ? L('battle.log.item.receiveItem', { name: monRef(foe), item: itemRef(swap.targetItem) })
            : null,
          swap.userItem
            ? L('battle.log.item.receiveItem', { name: monRef(me()), item: itemRef(swap.userItem) })
            : null,
        ),
      );
      await this.presenter.wait(850);
    }
  }

  /**
   * Whirlwind / Roar / Dragon Tail / Circle Throw: every target still standing
   * (and not shielded by a Substitute) is blown off the field; the flow then
   * drags a random reserve in. Without a reserve nothing happens.
   */
  protected async dragOut(
    move: Move,
    user: Slot,
    results: { slot: Slot; dealt: number; sub?: 'hit' | 'broke' }[],
  ): Promise<void> {
    const s = this.state;
    const damaging = !this.damageCalc.isStatusMove(move);
    for (const r of results) {
      if (!s.alive(r.slot) || r.sub || (damaging && r.dealt <= 0) || !s.bench(r.slot.side, r.slot.pos).length)
        continue;
      const name = monRef(s.monAt(r.slot)!);
      await this.presenter.wait(damaging ? 600 : 200);
      await this.presenter.blownAway(r.slot);
      s.log.set(
        L(
          move.showdownId === 'whirlwind' ? 'battle.log.whirlwind' : 'battle.log.forcedOut',
          { name },
        ),
      );
      await this.presenter.wait(800);
      s.dragOuts.push(r.slot);
    }
  }
}
