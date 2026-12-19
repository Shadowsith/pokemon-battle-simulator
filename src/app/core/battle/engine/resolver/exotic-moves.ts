import { effectiveWeather } from '../ability-field';
import { Move } from '../../../models/move.model';
import { freshBoosts } from '../../../models/pokemon.model';
import { Slot, livingFoes, livingSlots, protectSuccessChance, slotKey } from '../../battle-format';
import { isRemovableItem } from '../../item-disruption';
import { battleMoveType } from '../../move-type-rules';
import { WISH_TICKS } from '../move-effects';
import { L, LogLine, itemRef, monRef, moveRef } from '../../log-line';
import { HitContext } from './resolver-base';
import { VolatileMoveResolver } from './volatile-moves';

/** Moves played as a whole by {@link ExoticMoveResolver.performExoticMove}. */
const WHOLE_MOVES = new Set(['endure', 'wish', 'healingwish', 'lunardance', 'haze', 'teleport']);

/** Moves that steal the target's item when the user has none (Gen 8). */
const ITEM_STEAL_MOVES = new Set(['thief', 'covet']);

/**
 * Less common moves with rules of their own (Gen 8): Endure, Wish, Healing
 * Wish / Lunar Dance, Haze, Clear Smog, Thief / Covet, Focus Punch's
 * announcement and the battle-decided type of Weather Ball / Judgment /
 * Techno Blast. The lasting state is in `state.fx` (move-effects-state.ts),
 * the end-of-turn and switch-in parts in move-effects.ts.
 */
export class ExoticMoveResolver extends VolatileMoveResolver {
  /**
   * Plays `move` when it is one of the moves handled here as a whole
   * (Endure, Wish, Healing Wish, Lunar Dance, Haze, Teleport). False otherwise.
   */
  protected async performExoticMove(move: Move, user: Slot): Promise<boolean> {
    const id = move.showdownId;
    if (!WHOLE_MOVES.has(id)) return false;
    const s = this.state;
    const me = s.monAt(user)!;
    const key = slotKey(user);
    s.log.set(L('battle.log.usesMove', { name: monRef(me), move: moveRef(move) }));
    this.presenter.moveSound(move);
    const fail = async () => {
      await this.presenter.wait(500);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return true;
    };
    const foe = livingFoes(user, s.field())[0] ?? user;

    if (id === 'endure') {
      // Endure shares the protection moves' chain: 1/3ⁿ after n successes in a row.
      const streakKey = s.streakKey(user);
      const streak = s.protectStreak[streakKey] ?? 0;
      if (s.rng() >= protectSuccessChance(streak)) {
        s.protectStreak[streakKey] = 0;
        return fail();
      }
      s.protectStreak[streakKey] = streak + 1;
      s.fx.enduring.add(key);
      await this.presenter.playMove(move, user, user);
      s.log.set(L('battle.log.fx.endure.start', { name: monRef(me) }));
      await this.presenter.wait(700);
      return true;
    }

    if (id === 'wish') {
      // A second Wish on the position while one is pending fails.
      if (s.fx.wishes[key]) return fail();
      await this.presenter.playMove(move, user, foe);
      s.fx.wishes[key] = { turns: WISH_TICKS, heal: Math.max(1, Math.floor(me.maxHp / 2)) };
      s.log.set(L('battle.log.fx.wish.start', { name: monRef(me) }));
      await this.presenter.wait(800);
      return true;
    }

    if (id === 'healingwish' || id === 'lunardance') {
      // The user faints for the next Pokémon in its position; with nobody
      // left to come in, the move fails.
      if (!s.bench(user.side, user.pos).length) return fail();
      await this.presenter.playMove(move, user, foe);
      s.fx.healingWishes[key] = id;
      s.applyHp(user, -me.currentHp);
      await this.presenter.wait(500);
      return true;
    }

    if (id === 'teleport') {
      // Gen 8: the user switches out for a reserve of its trainer's choice.
      if (!s.bench(user.side, user.pos).length) return fail();
      await this.presenter.playMove(move, user, user);
      s.pivotOuts.push(user);
      return true;
    }

    // Haze: every stat stage on the field is reset.
    await this.presenter.playMove(move, user, foe);
    for (const slot of [...livingSlots('player', s.field()), ...livingSlots('opponent', s.field())]) {
      s.patchSlot(slot, { boosts: freshBoosts() });
    }
    s.log.set(L('battle.log.fx.haze'));
    await this.presenter.wait(800);
    return true;
  }

  /** The type `move` takes when `user` uses it now (Weather Ball, Judgment, Techno Blast), or undefined. */
  protected battleType(move: Move, user: Slot): string | undefined {
    const mon = this.state.monAt(user);
    if (!mon) return undefined;
    return battleMoveType(move.showdownId, mon, effectiveWeather(this.state)) ?? undefined;
  }

  /**
   * Endure: a hit that would knock out an enduring Pokémon leaves it at
   * 1 HP instead (from any HP, unlike Focus Sash).
   */
  protected endureCap(t: Slot, damage: number, _move?: Move): { damage: number; endured: boolean } {
    const mon = this.state.monAt(t)!;
    if (!this.state.fx.enduring.has(slotKey(t)) || damage < mon.currentHp) return { damage, endured: false };
    return { damage: Math.max(0, mon.currentHp - 1), endured: true };
  }

  /**
   * After a hit that reached the Pokémon itself (not its Substitute): the
   * target remembers it was hurt (Focus Punch), Clear Smog resets its stat
   * stages, Thief / Covet take its item when the user holds none.
   */
  protected afterHitEffects(move: Move, user: Slot, t: Slot, dealt: number, ctx: HitContext): void {
    if (dealt <= 0) return;
    const s = this.state;
    if (user.side !== t.side) s.fx.hurtThisTurn.add(slotKey(t));
    const target = s.monAt(t)!;
    const me = s.monAt(user)!;
    const id = move.showdownId;
    if (id === 'clearsmog' && target.currentHp > 0 && Object.values(target.boosts).some((b) => b !== 0)) {
      s.patchSlot(t, { boosts: freshBoosts() });
      ctx.itemLogs.push(L('battle.log.fx.clearSmog', { name: monRef(target) }));
    }
    if (
      ITEM_STEAL_MOVES.has(id) &&
      me.currentHp > 0 &&
      !me.item &&
      target.item &&
      isRemovableItem(target, me, id)
    ) {
      const item = target.item;
      s.patchSlot(t, { item: null, itemRevealed: true });
      s.clearChoiceLock(t);
      s.patchSlot(user, { item, itemRevealed: true });
      ctx.itemLogs.push(
        L('battle.log.fx.steal', { name: monRef(me), target: monRef(target), item: itemRef(item) }) as LogLine,
      );
    }
  }

  /**
   * Brick Break: before it hits, the screens on the target's side shatter
   * (Reflect and Light Screen; not when the move fails or misses).
   */
  protected async breakScreens(move: Move, target: Slot): Promise<void> {
    if (move.showdownId !== 'brickbreak') return;
    const s = this.state;
    const conds = s.conditionsOf(target.side);
    if (!conds.reflect && !conds.lightScreen) return;
    s.setSideConditions(target.side, { ...conds, reflect: 0, lightScreen: 0 });
    s.log.set(L('battle.log.fx.brickBreak'));
    await this.presenter.wait(800);
  }

  /** Focus Punch: at the start of the round each user tightens its focus (before anyone moves). */
  async announceFocusPunches(slots: Slot[]): Promise<void> {
    for (const slot of slots) {
      const mon = this.state.monAt(slot);
      if (!mon || mon.currentHp <= 0) continue;
      this.state.log.set(L('battle.log.fx.focusPunch.start', { name: monRef(mon) }));
      await this.presenter.wait(750);
    }
  }
}
