import { Move } from '../../../models/move.model';
import { Slot, slotKey } from '../../battle-format';
import { FLING, ItemMoveUse, NATURAL_GIFT, itemMoveUse } from '../../item-moves';
import { L, monRef, moveRef } from '../../log-line';
import { beatUpPower, magnitudeRoll, presentRoll, trumpCardPower } from '../../variable-power';
import { SupportMoveResolver } from './support-moves';

/** What {@link PowerMoveResolver.planPower} works out before a move hits. */
export interface PowerPlan {
  /** Exact base power of this use, when it differs from the data. */
  basePower?: number;
  /** Natural Gift / Fling: how the user's item is used. */
  itemMove?: ItemMoveUse;
  /** Magnitude: the rolled level, announced in the log. */
  magnitude?: number;
  /** Present's lucky roll: heals the target instead of hurting it. */
  presentHeal: boolean;
  /** Beat Up: one base power per hit. */
  hitPowers?: number[];
}

/**
 * Moves whose power is decided at use time: Spit Up (Stockpile layers),
 * Natural Gift / Fling (the held item), Magnitude and Present (rolled),
 * Trump Card (PP left) and Beat Up (the healthy party).
 */
export class PowerMoveResolver extends SupportMoveResolver {
  /** The power of this use of `move`, or null when it fails (the failure is already logged). */
  protected async planPower(move: Move, user: Slot): Promise<PowerPlan | null> {
    const s = this.state;
    const id = move.showdownId;
    const plan: PowerPlan = { presentHeal: false };
    let failed = false;

    if (id === 'spitup') {
      const layers = s.stockpile[slotKey(user)]?.layers ?? 0;
      failed = layers <= 0;
      plan.basePower = 100 * layers;
    } else if (id === NATURAL_GIFT || id === FLING) {
      const use = itemMoveUse(id, s.monAt(user)!.item ?? null);
      failed = !use;
      if (use) {
        plan.itemMove = use;
        plan.basePower = use.power;
      }
    } else if (id === 'magnitude') {
      const m = magnitudeRoll(s.rng());
      plan.magnitude = m.level;
      plan.basePower = m.power;
    } else if (id === 'present') {
      const power = presentRoll(s.rng());
      plan.presentHeal = power === null;
      plan.basePower = power ?? 40;
    } else if (id === 'trumpcard') {
      const pp = s.movePp()[s.ppKey(user.side, s.partyIdxAt(user), id)] ?? this.damageCalc.maxPp(move);
      plan.basePower = trumpCardPower(Math.max(0, pp));
    } else if (id === 'beatup') {
      const self = s.partyIdxAt(user);
      plan.hitPowers = s
        .teamOf(user.side)
        .filter((m, i) => m.currentHp > 0 && (!m.status.major || i === self))
        .map((m) => beatUpPower(this.damageCalc.baseAttack(m.dexId)));
    }

    if (!failed) return plan;
    s.log.set(L('battle.log.usesMove', { name: monRef(s.monAt(user)!), move: moveRef(move) }));
    await this.presenter.wait(650);
    s.log.set(L('battle.log.failed'));
    await this.presenter.wait(700);
    return null;
  }

  /** Uproar: wakes every sleeping Pokémon on the field and keeps them awake. */
  protected async startUproar(): Promise<void> {
    const s = this.state;
    s.uproarTurn = s.turnCount;
    for (const side of ['player', 'opponent'] as const) {
      for (const pos of [0, 1] as const) {
        const slot: Slot = { side, pos };
        const mon = s.monAt(slot);
        if (!s.field().alive(slot) || !mon || mon.status.major !== 'slp') continue;
        s.patchSlot(slot, { status: { ...mon.status, major: null, sleepTurns: 0 } });
        s.log.set(L('battle.log.status.wokeUp', { name: monRef(mon) }));
        await this.presenter.wait(700);
      }
    }
  }
}
