import { Move } from '../../../models/move.model';
import { Slot, livingFoes, positions, resolveTargets, slotKey } from '../../battle-format';
import { abilityDefenseMods } from '../../ability-effects';
import { critItemBonus, defenseMods, focusSashCap } from '../../item-effects';
import { bellyDrumCost, canBellyDrum } from '../../belly-drum';
import { NON_GHOST_CURSE, castsGhostCurse, curseCost } from '../../curse';
import { FUTURE_ATTACK_TURNS, FutureAttack } from '../../future-sight';
import {
  bypassesSubstitute,
  canAffordSubstitute,
  hitSubstitute,
  substituteCost,
} from '../../substitute';
import { terrainPowerMult } from '../../field-effects';
import { damageRoll } from '../../../services/damage-calc.service';
import { statChangeMessage } from '../battle-messages';
import { L, LogLine, itemRef, joinLines, monRef, moveRef } from '../../log-line';
import { ResolverBase } from './resolver-base';


/**
 * Moves with their own rules: Future Sight / Doom Desire, Destiny Bond,
 * Curse, Belly Drum, Baton Pass and Substitute.
 */
export class SpecialMoveResolver extends ResolverBase {
  /**
   * Future Sight / Doom Desire, the turn it's used: the user foresees an
   * attack on the target's position (fails if one is already coming there).
   */
  protected async performFutureSight(move: Move, user: Slot, chosen: Slot | null): Promise<void> {
    const s = this.state;
    const name = monRef(s.monAt(user)!);
    s.log.set(L('battle.log.usesMove', { name, move: moveRef(move) }));
    this.presenter.moveSound(move);
    const res = resolveTargets(move, user, chosen, s.field(), s.rng);
    const target = res.kind === 'targets' ? res.targets[0] : undefined;
    if (!target || s.futureAttacks[slotKey(target)]) {
      await this.presenter.wait(650);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }
    await this.presenter.playMove(move, user, target, 'charge');
    s.futureAttacks[slotKey(target)] = {
      move,
      target,
      side: user.side,
      partyIdx: s.partyIdxAt(user),
      turns: FUTURE_ATTACK_TURNS,
    };
    s.log.set(
      L(
        move.showdownId === 'doomdesire' ? 'battle.log.doomDesire' : 'battle.log.futureSight',
        { name },
      ),
    );
    await this.presenter.wait(850);
  }

  /**
   * A foreseen attack lands (end of round): it strikes whoever now stands in
   * the targeted position, with damage worked out from the user's current
   * stats - even if the user has left the field or fainted. An empty or
   * fainted position lets it fizzle.
   */
  async performFutureHit(attack: FutureAttack): Promise<void> {
    const s = this.state;
    const t = attack.target;
    const defender = s.monAt(t);
    if (!defender || defender.currentHp <= 0) return;
    const { move } = attack;
    const attacker = s.teamOf(attack.side)[attack.partyIdx];
    const eff = this.damageCalc.effectiveness(move, defender);
    // Critical hit roll (Gen 7/8 rates), before the damage roll; the user's
    // Focus Energy counts only while it still stands in its slot.
    const userPos = positions(s.format()).find((p) => s.activeOf(attack.side)[p] === attack.partyIdx);
    const critBonus =
      (userPos !== undefined && s.focusEnergy.has(slotKey({ side: attack.side, pos: userPos })) ? 2 : 0) +
      (attacker ? critItemBonus(attacker) : 0);
    const weather = s.weather()?.kind ?? null;
    const crit = attacker && eff > 0 ? this.damageCalc.rollCrit(move, critBonus, s.rng) : false;
    s.log.set(
      joinLines(
        crit ? L('battle.log.crit') : null,
        L('battle.log.hit', { move: moveRef(move), name: monRef(defender) }),
      ),
    );
    if (!attacker || eff === 0) {
      await this.presenter.wait(650);
      s.log.set(L('battle.log.noEffect', { move: moveRef(move) }));
      await this.presenter.wait(750);
      return;
    }
    await this.presenter.playMove(move, t, t, 'release');

    const dm = defenseMods(defender, move, eff);
    const adm = abilityDefenseMods(defender, move, eff);
    // A semi-invulnerable Pokémon (mid Fly / Dig / …) sits the terrain
    // modifiers out, like @pkmn/sim's onBasePower handlers.
    const attackerSlot = userPos !== undefined ? { side: attack.side, pos: userPos } : null;
    const terrain = terrainPowerMult(
      s.terrain()?.kind ?? null,
      move,
      attacker,
      defender,
      !!(attackerSlot && s.chargeOf(attackerSlot)?.semiInvuln),
      !!s.chargeOf(t)?.semiInvuln,
    );
    const raw = this.damageCalc.calculateDamage(attacker, defender, move, {
      powerMult: terrain,
      atkStatMult: adm.atkStatMult,
      defStatMult: dm.defStatMult * adm.defStatMult,
      finalMult: dm.finalMult * adm.finalMult,
      crit,
      weather,
    }, damageRoll(s.rng));

    // A Substitute takes the hit instead.
    if (s.substituteOf(t) > 0 && !bypassesSubstitute(move)) {
      const { absorbed, left } = hitSubstitute(s.substituteOf(t), raw);
      if (absorbed <= 0) return;
      this.presenter.hitSound(eff);
      s.log.set(
        joinLines(crit ? L('battle.log.crit') : null, L('battle.log.subTakes', { name: monRef(defender) })),
      );
      if (left > 0) {
        s.setSubstitute(t, left);
        await this.presenter.wait(800);
        return;
      }
      await this.presenter.wait(750);
      await this.removeSubstitute(t);
      s.log.set(L('battle.log.subGone', { name: monRef(defender) }));
      await this.presenter.wait(600);
      return;
    }

    const sash = focusSashCap(defender, raw);
    const dealt = Math.min(sash.damage, defender.currentHp);
    if (dealt > 0) {
      s.applyHp(t, -dealt);
      this.presenter.hitSound(eff);
    }
    const itemLogs: LogLine[] = [];
    if (dm.berry && dealt > 0) {
      s.consumeItem(t);
      itemLogs.push(
        L('battle.log.berryWeaken', { name: monRef(defender), berry: itemRef(dm.berry.id) }),
      );
    }
    if (sash.used) {
      s.consumeItem(t);
      itemLogs.push(L('battle.log.focusSash', { name: monRef(defender) }));
    }
    // A KO here is logged once by BattleEngine.settleFaints, the single settle point.
    for (const msg of itemLogs) {
      await this.presenter.wait(850);
      s.log.set(msg);
    }
    await this.presenter.wait(850);
    await this.runBerryChecks([t]);
  }

  /** Destiny Bond: until it moves again, whoever knocks the user out faints with it. */

  protected async performDestinyBond(move: Move, user: Slot): Promise<void> {
    const s = this.state;
    const name = monRef(s.monAt(user)!);
    s.log.set(L('battle.log.usesMove', { name, move: moveRef(move) }));
    this.presenter.moveSound(move);
    const foe = livingFoes(user, s.field())[0] ?? user;
    await this.presenter.playMove(move, user, foe);
    s.destinyBonds.add(slotKey(user));
    s.log.set(L('battle.log.destinyBond', { name }));
    await this.presenter.wait(800);
  }

  /** A target under Destiny Bond that this hit knocked out takes the attacker down with it. */

  protected async checkDestinyBonds(user: Slot, results: { slot: Slot }[]): Promise<void> {
    const s = this.state;
    for (const r of results) {
      const key = slotKey(r.slot);
      if (key === slotKey(user) || !s.destinyBonds.has(key) || s.alive(r.slot) || !s.alive(user))
        continue;
      s.destinyBonds.delete(key);
      await this.presenter.wait(700);
      s.applyHp(user, -s.monAt(user)!.currentHp);
      s.log.set(
        L('battle.log.takesWith', {
          name: monRef(s.monAt(r.slot)!),
          user: monRef(s.monAt(user)!),
        }),
      );
      await this.presenter.wait(900);
    }
  }

  /**
   * Curse: a Ghost-type pays half its max HP to curse a foe (it then loses ¼
   * of its max HP each turn; fails if it's already cursed). Anyone else raises
   * Attack and Defense and lowers Speed by one stage.
   */
  protected async performCurse(move: Move, user: Slot, chosen: Slot | null): Promise<void> {
    const s = this.state;
    const mon = s.monAt(user)!;
    s.log.set(L('battle.log.usesMove', { name: monRef(mon), move: moveRef(move) }));
    this.presenter.moveSound(move);
    const foes = livingFoes(user, s.field());

    if (!castsGhostCurse(mon)) {
      await this.presenter.playMove(move, user, foes[0] ?? user);
      const res = this.statChange.apply(s.monAt(user)!.boosts, NON_GHOST_CURSE);
      s.patchSlot(user, { boosts: res.boosts });
      for (const [i, ch] of res.changes.entries()) {
        if (i) await this.presenter.wait(850);
        s.log.set(statChangeMessage(monRef(mon), ch));
      }
      await this.presenter.wait(700);
      await this.runBerryChecks([user]); // White Herb resets the Speed drop
      return;
    }

    const t = chosen && chosen.side !== user.side && s.alive(chosen) ? chosen : (foes[0] ?? null);
    if (!t || s.cursed.has(slotKey(t))) {
      await this.presenter.wait(500);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }
    s.applyHp(user, -curseCost(mon));
    await this.presenter.playMove(move, user, t);
    s.cursed.add(slotKey(t));
    s.log.set(L('battle.log.curse', { name: monRef(mon), target: monRef(s.monAt(t)!) }));
    await this.presenter.wait(800);
    await this.runBerryChecks([user]);
  }

  /** Belly Drum: half of max HP for maximum Attack (+6). Fails with too little HP or Attack already maxed. */

  protected async performBellyDrum(move: Move, user: Slot): Promise<void> {
    const s = this.state;
    const mon = s.monAt(user)!;
    s.log.set(L('battle.log.usesMove', { name: monRef(mon), move: moveRef(move) }));
    this.presenter.moveSound(move);
    if (!canBellyDrum(mon)) {
      await this.presenter.wait(500);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }
    s.applyHp(user, -bellyDrumCost(mon));
    const foe = livingFoes(user, s.field())[0] ?? user;
    await this.presenter.playMove(move, user, foe);
    s.patchSlot(user, { boosts: { ...s.monAt(user)!.boosts, atk: 6 } });
    s.log.set(L('battle.log.bellyDrum', { name: monRef(mon) }));
    await this.presenter.wait(800);
    await this.runBerryChecks([user]); // the HP cost can trigger a pinch berry
  }

  /**
   * Baton Pass: the baton is tossed and caught, then the flow swaps the user
   * for a reserve that inherits its stat stages, confusion and Substitute.
   * Fails without a healthy reserve.
   */
  protected async performBatonPass(move: Move, user: Slot): Promise<void> {
    const s = this.state;
    s.log.set(L('battle.log.usesMove', { name: monRef(s.monAt(user)!), move: moveRef(move) }));
    this.presenter.moveSound(move);
    if (!s.bench(user.side, user.pos).length) {
      await this.presenter.wait(500);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }
    const foe = livingFoes(user, s.field())[0] ?? user;
    await this.presenter.playMove(move, user, foe);
    s.batonPasses.push(user);
  }

  /**
   * Substitute: pay a quarter of max HP for a doll with that much HP. Fails
   * with a doll already up or too little HP left.
   */
  protected async performSubstitute(move: Move, user: Slot): Promise<void> {
    const s = this.state;
    const mon = s.monAt(user)!;
    s.log.set(L('battle.log.usesMove', { name: monRef(mon), move: moveRef(move) }));
    this.presenter.moveSound(move);

    let fail: LogLine | null = null;
    if (s.substituteOf(user) > 0) fail = L('battle.log.subExists', { name: monRef(mon) });
    else if (!canAffordSubstitute(mon))
      fail = L('battle.log.subNoHp', { name: monRef(mon) });
    if (fail) {
      await this.presenter.wait(500);
      s.log.set(fail);
      await this.presenter.wait(700);
      return;
    }

    const cost = substituteCost(mon);
    s.applyHp(user, -cost);
    await this.presenter.substitute(user, () => s.setSubstitute(user, cost));
    s.log.set(L('battle.log.subSet', { name: monRef(mon) }));
    await this.presenter.wait(700);
    await this.runBerryChecks([user]); // the HP cost can trigger a pinch berry
  }

  /** Let berries / White Herb react to HP, status or stat changes, one log line each. */
}
