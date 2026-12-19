import { Move } from '../../../models/move.model';
import { Slot, slotKey } from '../../battle-format';
import { berryCheck } from '../../item-effects';
import { isRemovableItem } from '../../item-disruption';
import { L, LogLine, itemRef, monRef, moveRef } from '../../log-line';
import { MOVE_LIBRARY } from '../../../models/move.model';
import { setBattleTypes } from '../move-effects';
import { itemsSuppressed } from '../field-move-effects';
import { HitContext } from './resolver-base';
import { FieldMoveResolver } from './field-moves';

/** PP Spite takes from the target's last move (Gen 4+). */
export const SPITE_PP = 4;

/** Trick-or-Treat / Forest's Curse: the type each adds on top. */
const ADDED_TYPES: Record<string, string> = { trickortreat: 'ghost', forestscurse: 'grass' };

const has = (types: string[], type: string) => types.some((t) => t.toLowerCase() === type);
const isBerry = (item: string | null | undefined) => !!item && item.endsWith('berry');
const capital = (type: string) => type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();

/**
 * Moves that change a Pokémon's types or its item (Gen 8 rules,
 * `docs/exotic-moves.md`): Soak, Trick-or-Treat, Forest's Curse, Reflect
 * Type; Bestow, Recycle, Pluck / Bug Bite (eat the target's berry),
 * Incinerate (burns berries and gems); and Spite (PP).
 */
export abstract class ItemTypeMoveResolver extends FieldMoveResolver {
  protected override async performExoticMove(move: Move, user: Slot): Promise<boolean> {
    if (move.showdownId !== 'recycle') return super.performExoticMove(move, user);
    return this.playWholeMove(move, user, () => {
      // The item the user used up last comes back - as long as it holds nothing.
      const s = this.state;
      const me = s.monAt(user)!;
      const key = s.streakKey(user);
      const item = s.fx.lastConsumed[key];
      if (me.item || !item) return null;
      delete s.fx.lastConsumed[key];
      s.patchSlot(user, { item, itemRevealed: true });
      return [L('battle.log.fx.recycle', { name: monRef(me), item: itemRef(item) })];
    });
  }

  protected override async targetGateFails(move: Move, user: Slot, t: Slot): Promise<boolean> {
    const s = this.state;
    const id = move.showdownId;
    const tm = s.monAt(t)!;
    const me = s.monAt(user)!;
    let fails = false;
    if (id === 'soak') fails = tm.types.length === 1 && has(tm.types, 'water');
    else if (ADDED_TYPES[id]) fails = has(tm.types, ADDED_TYPES[id]);
    else if (id === 'reflecttype') fails = [...tm.types].sort().join() === [...me.types].sort().join();
    else if (id === 'bestow') fails = !me.item || !!tm.item || !isRemovableItem(me, tm, 'bestow');
    else if (id === 'spite') fails = this.spiteTarget(t) === null;
    if (fails) {
      await this.presenter.wait(500);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return true;
    }
    return super.targetGateFails(move, user, t);
  }

  /** Spite: the target's last move and the PP it has left, or null (no move, no PP, PP not tracked). */
  private spiteTarget(t: Slot): { move: Move; ppKey: string; left: number } | null {
    const s = this.state;
    const last = s.lastMoves[slotKey(t)];
    const move = last ? MOVE_LIBRARY.find((m) => m.showdownId === last) : undefined;
    if (!move || !s.ppSides[t.side]) return null;
    const ppKey = s.ppKey(t.side, s.partyIdxAt(t), move.showdownId);
    const left = s.movePp()[ppKey] ?? this.damageCalc.maxPp(move);
    return left > 0 ? { move, ppKey, left } : null;
  }

  protected override volatileResultLine(move: Move, user: Slot, t: Slot): LogLine | null | undefined {
    const s = this.state;
    const id = move.showdownId;
    const key = slotKey(t);
    const me = s.monAt(user)!;
    const foe = s.monAt(t)!;
    if (id === 'soak') {
      delete s.fx.addedType[key];
      setBattleTypes(s, t, ['water']);
      return L('battle.log.fx.soak', { name: monRef(foe) });
    }
    const added = ADDED_TYPES[id];
    if (added) {
      // The new type replaces one an earlier Trick-or-Treat / Forest's Curse added.
      const prev = s.fx.addedType[key];
      const own = foe.types.filter((type) => !prev || type.toLowerCase() !== prev);
      s.fx.addedType[key] = added;
      setBattleTypes(s, t, [...own, added]);
      return L('battle.log.fx.addType', { name: monRef(foe), type: L(`type.${capital(added)}`) });
    }
    if (id === 'reflecttype') {
      delete s.fx.addedType[slotKey(user)];
      setBattleTypes(s, user, [...foe.types]);
      return L('battle.log.fx.reflectType', { name: monRef(me), target: monRef(foe) });
    }
    if (id === 'bestow') {
      const item = me.item!;
      s.patchSlot(user, { item: null, itemRevealed: true });
      s.clearChoiceLock(user);
      s.patchSlot(t, { item, itemRevealed: true });
      return L('battle.log.fx.bestow', { name: monRef(me), target: monRef(foe), item: itemRef(item) });
    }
    if (id === 'spite') {
      const spite = this.spiteTarget(t)!;
      const taken = Math.min(SPITE_PP, spite.left);
      s.movePp.update((m) => ({ ...m, [spite.ppKey]: spite.left - taken }));
      return L('battle.log.fx.spite', { name: monRef(foe), move: moveRef(spite.move), amount: taken });
    }
    return super.volatileResultLine(move, user, t);
  }

  /**
   * Pluck / Bug Bite eat the target's berry (its effect goes to the user,
   * whatever its HP), Incinerate burns a berry or a gem away.
   */
  protected override afterHitEffects(move: Move, user: Slot, t: Slot, dealt: number, ctx: HitContext): void {
    super.afterHitEffects(move, user, t, dealt, ctx);
    const s = this.state;
    const id = move.showdownId;
    if (dealt <= 0 || (id !== 'pluck' && id !== 'bugbite' && id !== 'incinerate')) return;
    const me = s.monAt(user)!;
    const target = s.monAt(t)!;
    const item = target.item;
    if (!item || me.currentHp <= 0) return;
    if (id === 'incinerate') {
      if (!isBerry(item) && !item.endsWith('gem')) return;
      s.patchSlot(t, { item: null, itemRevealed: true });
      ctx.itemLogs.push(L('battle.log.fx.incinerate', { name: monRef(target), item: itemRef(item) }));
      return;
    }
    if (!isBerry(item) || !isRemovableItem(target, me, id)) return;
    s.patchSlot(t, { item: null, itemRevealed: true });
    ctx.itemLogs.push(L('battle.log.fx.pluck', { name: monRef(me), item: itemRef(item) }));
    s.fx.ateBerry.add(s.streakKey(user));
    if (itemsSuppressed(s, user)) return;
    const trigger = berryCheck({ ...me, item }, s.rng, true);
    if (!trigger) return;
    s.patchSlot(user, { ...trigger.patch, item: me.item, itemRevealed: me.itemRevealed });
    ctx.itemLogs.push(trigger.message);
  }
}
