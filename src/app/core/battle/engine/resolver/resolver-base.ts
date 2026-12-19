import { Move } from '../../../models/move.model';
import type { Boosts } from '../../../models/pokemon.model';
import type { ItemMoveUse } from '../../item-moves';
import { Slot, isContactMove, isSpreadMove, protectBlocks, slotKey } from '../../battle-format';
import { berryCheck } from '../../item-effects';
import { bypassesSubstitute } from '../../substitute';
import { DamageCalcService } from '../../../services/damage-calc.service';
import { SecondaryRules, StatChange, StatChangeService } from '../../../services/stat-change.service';
import { StatusService } from '../../../services/status.service';
import { statChangeMessage } from '../battle-messages';
import { BattleState } from '../battle-state';
import { BattlePresenter } from '../presenter';
import { L, LogLine, joinLines, monRef } from '../../log-line';

/** Shared bookkeeping while one move hits its targets. */
export interface HitContext {
  spread: boolean;
  helped: boolean;
  /**
   * Multiplier on the move's base power for this whole move; 2 for Pursuit
   * chasing a switching target, 1 otherwise.
   */
  powerMult: number;
  statLogs: LogLine[];
  itemLogs: LogLine[];
  /** The user's own stat changes (Overheat …) apply once, not per target. */
  userChangesDone: boolean;
  /** Reactive moves (Counter …): the exact damage to return. */
  fixedDamage?: number;
  /** Exact base power (Spit Up, Magnitude, Present, Trump Card, Natural Gift, Fling). */
  basePower?: number;
  /** One base power per hit (Beat Up: each healthy party member strikes). */
  hitPowers?: number[];
  /** Present's 20 % roll: the move heals the target by ¼ instead of hurting it. */
  presentHeal?: boolean;
  /** Natural Gift / Fling: how the user's item is used (type, thrown effect). */
  itemMove?: ItemMoveUse;
  /** Weather Ball / Judgment / Techno Blast: the type the move takes this time. */
  moveType?: string;
}

/** What one target took from a hit; `sub` is set when its Substitute soaked it up. */
export interface HitResult {
  dealt: number;
  statusMsg: LogLine | null;
  lifeOrb: boolean;
  /** The hit was a critical hit (×1.5, stages ignored per Gen 8). */
  crit: boolean;
  sub?: 'hit' | 'broke';
}

/**
 * Shared ground of the move resolver: its dependencies and the helpers every
 * kind of move uses (stat changes, Substitute checks, berries, protection,
 * recharge). The resolver is split by kind of move into a chain of classes:
 * {@link ResolverBase} → `SpecialMoveResolver` → `SupportMoveResolver` → …
 * → `AttackMoveResolver` → `MoveResolver` (see CLAUDE.md). Plain classes, no DI.
 */
export class ResolverBase {
  constructor(
    protected readonly state: BattleState,
    protected readonly presenter: BattlePresenter,
    protected readonly damageCalc: DamageCalcService,
    protected readonly status: StatusService,
    protected readonly statChange: StatChangeService,
  ) {}

  /** Remember a foe's damaging hit for Counter / Mirror Coat / Metal Burst. */
  protected noteHitTaken(move: Move, user: Slot, t: Slot, amount: number): void {
    if (amount <= 0 || user.side === t.side) return;
    const category = this.damageCalc.categoryOf(move);
    if (category === 'Status') return;
    this.state.lastHitTaken[slotKey(t)] = { category, amount, from: user };
    const bide = this.state.bide[slotKey(t)];
    if (bide) {
      bide.stored += amount;
      bide.from = user;
    }
  }

  /** Stockpile / Swallow / Spit Up: drop every layer and the Defense / Sp. Def it gave. Returns the log line. */
  protected releaseStockpile(user: Slot): LogLine | null {
    const s = this.state;
    const key = slotKey(user);
    const sp = s.stockpile[key];
    if (!sp) return null;
    delete s.stockpile[key];
    const me = s.monAt(user);
    if (!me) return null;
    const res = this.statChange.apply(me.boosts, { def: -sp.def, spd: -sp.spd });
    s.patchSlot(user, { boosts: res.boosts });
    return L('battle.log.stockpileEnd', { name: monRef(me) });
  }

  /**
   * Stat-stage changes of a hit (Growl, Crunch's chance, Overheat's own drop …).
   * The user's own changes apply once per move; the target's only when
   * `toTarget` (not when a Substitute took the hit).
   */
  protected applyStatChanges(
    move: Move,
    user: Slot,
    t: Slot,
    dealt: number,
    ctx: HitContext,
    toTarget: boolean,
  ): void {
    const s = this.state;
    const me = s.monAt(user)!;
    const sc = this.statChange.resolve(move, s.monAt(t)!.types, dealt, s.rng, this.secondaryRules(move, user, t));
    if (!ctx.userChangesDone && Object.keys(sc.toUser).length) {
      const res = this.statChange.apply(me.boosts, sc.toUser, me.ability);
      s.patchSlot(user, { boosts: res.boosts });
      for (const ch of res.changes) ctx.statLogs.push(statChangeMessage(monRef(me), ch));
      ctx.userChangesDone = true;
    }
    const tgt = s.monAt(t)!;
    const toTgt = toTarget && tgt.currentHp > 0 ? this.guardTargetChanges(user, t, sc.toTarget, ctx) : {};
    if (Object.keys(toTgt).length) {
      const res = this.statChange.apply(tgt.boosts, toTgt, tgt.ability);
      s.patchSlot(t, { boosts: res.boosts });
      for (const ch of res.changes) ctx.statLogs.push(statChangeMessage(monRef(tgt), ch));
      if (user.side !== t.side) this.afterFoeStatChange(t, res.changes, ctx.statLogs);
    }
  }

  /** How `move`'s secondary effects roll on `t` (abilities: Sheer Force, Shield Dust, Serene Grace). */
  protected secondaryRules(_move: Move, _user: Slot, _t: Slot): SecondaryRules {
    return {};
  }

  /** A foe changed the stages of the Pokémon in `t` (Defiant / Competitive answer a drop). */
  protected afterFoeStatChange(_t: Slot, _changes: StatChange[], _logs: LogLine[]): void {}

  /** The stage changes a hit may make on its target (Mist filters a foe's drops out). */
  protected guardTargetChanges(_user: Slot, _t: Slot, changes: Partial<Boosts>, _ctx: HitContext): Partial<Boosts> {
    return changes;
  }

  /** `move` from `user` hits the Substitute standing in front of `t` (never the user's own). */

  protected behindSubstitute(move: Move, user: Slot, t: Slot): boolean {
    return (
      slotKey(t) !== slotKey(user) && this.state.substituteOf(t) > 0 && !bypassesSubstitute(move)
    );
  }

  protected async removeSubstitute(slot: Slot): Promise<void> {
    if (this.state.substituteOf(slot) <= 0) return;
    await this.presenter.substituteFade(slot, () => this.state.setSubstitute(slot, 0));
  }

  async runBerryChecks(slots: Slot[]): Promise<void> {
    for (const slot of slots) {
      const mon = this.state.monAt(slot);
      if (!mon || mon.currentHp <= 0) continue;
      const trigger = berryCheck(mon, this.state.rng);
      if (!trigger) continue;
      if (trigger.patch.item === null && mon.item) this.state.noteConsumed(slot, mon.item); // Recycle, Belch
      this.state.patchSlot(slot, trigger.patch);
      await this.presenter.wait(700);
      this.state.log.set(trigger.message);
      await this.presenter.wait(850);
    }
  }

  /**
   * Protect / Detect / King's Shield on the target, or Wide / Quick Guard on its
   * side, stop `move`. Plays the block and returns true when it's stopped.
   */
  protected async blockedByProtection(move: Move, user: Slot, t: Slot): Promise<boolean> {
    const s = this.state;
    const tm = s.monAt(t)!;
    const prot = s.protectedSlots.get(slotKey(t));
    const guard = s.sideGuards[t.side];
    let msg: LogLine | null = null;

    if (prot && t.side !== user.side && protectBlocks(prot, move)) {
      msg = L('battle.log.protectUser', { name: monRef(tm) });
      if (prot === 'kingsshield' && isContactMove(move)) {
        const atk = s.monAt(user)!;
        const res = this.statChange.apply(atk.boosts, { atk: -1 }, atk.ability);
        s.patchSlot(user, { boosts: res.boosts });
        for (const ch of res.changes) msg = joinLines(msg, statChangeMessage(monRef(atk), ch));
      }
      // Spiky Shield: a contact attacker loses 1/8 of its max HP.
      if (prot === 'spikyshield' && isContactMove(move)) {
        const atk = s.monAt(user)!;
        s.applyHp(user, -Math.max(1, Math.floor(atk.maxHp / 8)));
        msg = joinLines(msg, L('battle.log.fx.spikyShield', { name: monRef(atk) }));
      }
    } else if (guard.wide && isSpreadMove(move) && protectBlocks('wideguard', move)) {
      msg = L('battle.log.wideGuard', { name: monRef(tm) });
    } else if (
      guard.quick &&
      t.side !== user.side &&
      this.damageCalc.movePriority(move) > 0 &&
      protectBlocks('quickguard', move)
    ) {
      msg = L('battle.log.quickGuard', { name: monRef(tm) });
    }
    if (!msg) return false;

    await this.presenter.wait(400);
    await this.presenter.blocked(t);
    s.log.set(msg);
    await this.presenter.wait(700);
    return true;
  }

  /** Protect family, Wide / Quick Guard, Helping Hand, Follow Me / Rage Powder. */

  /**
   * If `move` is a recharge move (Hyper Beam …), park it on the acting slot so
   * the next round plays out the mandatory rest turn. Cleared when the Pokémon
   * faints or switches out.
   */
  protected queueRecharge(slot: Slot, move: Move): void {
    if (!this.damageCalc.needsRecharge(move)) return;
    this.state.setCharge(slot, { move, semiInvuln: false, recharge: true });
  }
}
