import { Move } from '../../../models/move.model';
import { Slot, livingFoes, slotKey } from '../../battle-format';
import { MOVE_DEX } from '../../move-dex';
import { L, monRef, moveRef } from '../../log-line';
import { statChangeMessage } from '../battle-messages';
import { floating } from '../field-move-effects';
import { HitContext } from './resolver-base';
import { PowerPlan } from './power-moves';
import { ItemTypeMoveResolver } from './item-type-moves';

/** Moves that hit a minimized Pokémon for double damage and never miss it (Gen 6+). */
const MINIMIZE_PUNISHERS = new Set(['stomp', 'steamroller', 'bodyslam', 'dragonrush', 'flyingpress', 'heatcrash', 'heavyslam']);

/** Triple Kick: the three hits' powers. */
const TRIPLE_KICK_POWERS = [10, 20, 30];

/** Sky Drop can't lift a Pokémon of this weight or more. */
const SKY_DROP_MAX_KG = 200;

/** Tri Attack's 20 % secondary: one of these, picked at random. */
const TRI_ATTACK_STATUS = ['par', 'brn', 'frz'] as const;

/** Fusion Flare and Fusion Bolt power each other up. */
const FUSION_PARTNER: Record<string, string> = { fusionflare: 'fusionbolt', fusionbolt: 'fusionflare' };

/**
 * Damaging moves with rules of their own (Gen 8, `docs/exotic-moves.md`):
 * Brine, Triple Kick, Echoed Voice, Fusion Flare / Bolt, Belch, Last Resort,
 * Charge's boost, Stomp & co. vs Minimize, Rollout after Defense Curl, False
 * Swipe / Hold Back, Tri Attack, Fell Stinger, Smack Down / Thousand Arrows,
 * Rage and Sky Drop. The bookkeeping they need (moves used, the last move
 * this round, Rage) is done here for every move that gets past the gates.
 */
export abstract class AttackMoveResolver extends ItemTypeMoveResolver {
  /** The move used before the current one this round (Fusion Flare / Bolt). */
  private previousInTurn = { turn: -1, id: '' };

  protected override async performExoticMove(move: Move, user: Slot): Promise<boolean> {
    const s = this.state;
    const key = slotKey(user);
    const id = move.showdownId;
    (s.fx.usedMoves[key] ??= new Set()).add(id);
    if (id === 'rage') s.fx.raging.add(key);
    else s.fx.raging.delete(key);
    this.previousInTurn = s.fx.lastInTurn;
    s.fx.lastInTurn = { turn: s.turnCount, id };
    return super.performExoticMove(move, user);
  }

  /** Belch and Last Resort fail on their condition; the others decide their power now. */
  protected override async planPower(move: Move, user: Slot): Promise<PowerPlan | null> {
    const s = this.state;
    const id = move.showdownId;
    const key = slotKey(user);
    if (id === 'skydrop') {
      // The release: the carried Pokémon is let go as it is hit.
      for (const [carried, carrier] of Object.entries(s.fx.skyDropped)) if (carrier === key) delete s.fx.skyDropped[carried];
    }
    if (
      (id === 'belch' && !s.fx.ateBerry.has(s.streakKey(user))) ||
      (id === 'lastresort' && !this.lastResortReady(user))
    ) {
      s.log.set(L('battle.log.usesMove', { name: monRef(s.monAt(user)!), move: moveRef(move) }));
      await this.presenter.wait(650);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return null;
    }
    const plan = await super.planPower(move, user);
    if (!plan) return null;
    if (id === 'triplekick') plan.hitPowers = TRIPLE_KICK_POWERS;
    if (id === 'echoedvoice') {
      // +40 power for each consecutive round anyone used it (up to 200).
      const { turn, count } = s.fx.echo;
      const next = turn === s.turnCount ? count : turn === s.turnCount - 1 ? Math.min(4, count + 1) : 0;
      s.fx.echo = { turn: s.turnCount, count: next };
      plan.basePower = 40 * (next + 1);
    }
    const partner = FUSION_PARTNER[id];
    const prev = this.previousInTurn;
    if (partner && prev.turn === s.turnCount && prev.id === partner) plan.basePower = 200;
    // Charge: the user's next Electric move this turn or the next deals double damage.
    const charged = s.fx.charged[key];
    if (charged !== undefined && charged >= s.turnCount && (this.battleType(move, user) ?? move.type) === 'Electric') {
      delete s.fx.charged[key];
      plan.basePower = (plan.basePower ?? this.damageCalc.basePower(move)) * 2;
    }
    return plan;
  }

  /** Last Resort works once every other move the user knows has been used since it came in. */
  private lastResortReady(user: Slot): boolean {
    const s = this.state;
    const others = s.movesFor(user.side, s.partyIdxAt(user)).filter((m) => m.showdownId !== 'lastresort');
    const used = s.fx.usedMoves[slotKey(user)] ?? new Set();
    return others.length > 0 && others.every((m) => used.has(m.showdownId));
  }

  /** Power factor that depends on the target: Brine, Stomp & co. vs Minimize, Rollout after Defense Curl. */
  protected targetPowerMult(move: Move, user: Slot, t: Slot): number {
    const s = this.state;
    const id = move.showdownId;
    const tm = s.monAt(t)!;
    let mult = 1;
    if (id === 'brine' && tm.currentHp * 2 <= tm.maxHp) mult *= 2;
    if (MINIMIZE_PUNISHERS.has(id) && s.fx.minimized.has(slotKey(t))) mult *= 2;
    if ((id === 'rollout' || id === 'iceball') && s.fx.curled.has(slotKey(user))) mult *= 2;
    return mult;
  }

  protected override alwaysHits(move: Move, user: Slot, t: Slot): boolean {
    if (MINIMIZE_PUNISHERS.has(move.showdownId) && this.state.fx.minimized.has(slotKey(t))) return true;
    return super.alwaysHits(move, user, t);
  }

  /** False Swipe / Hold Back leave the target at 1 HP; Endure does the same for its user. */
  protected override endureCap(t: Slot, damage: number, move?: Move): { damage: number; endured: boolean } {
    const id = move?.showdownId;
    const mon = this.state.monAt(t)!;
    if ((id === 'falseswipe' || id === 'holdback') && damage >= mon.currentHp) {
      return { damage: Math.max(0, mon.currentHp - 1), endured: false };
    }
    return super.endureCap(t, damage, move);
  }

  protected override afterHitEffects(move: Move, user: Slot, t: Slot, dealt: number, ctx: HitContext): void {
    super.afterHitEffects(move, user, t, dealt, ctx);
    if (dealt <= 0) return;
    const s = this.state;
    const id = move.showdownId;
    const key = slotKey(t);
    const me = s.monAt(user)!;
    const target = s.monAt(t)!;
    const alive = target.currentHp > 0;
    // Tri Attack: 20 % for paralysis, a burn or freezing (one of the three at random).
    if (id === 'triattack' && alive && !target.status.major && s.rng() < 0.2 && !this.statusGuarded(user, t)) {
      const status = TRI_ATTACK_STATUS[Math.floor(s.rng() * 3)];
      if (MOVE_DEX.getImmunity(status, target.types)) {
        s.patchSlot(t, { status: this.status.applyInfliction(target, status, s.rng) });
        ctx.itemLogs.push(this.status.inflictionMessage(monRef(target), status));
      }
    }
    // Fell Stinger (Gen 7+): +3 Attack when it knocks the target out.
    if (id === 'fellstinger' && !alive && me.currentHp > 0) {
      const res = this.statChange.apply(me.boosts, { atk: 3 }, me.ability);
      s.patchSlot(user, { boosts: res.boosts });
      for (const ch of res.changes) ctx.itemLogs.push(statChangeMessage(monRef(me), ch));
    }
    // Smack Down / Thousand Arrows: a Flying or floating Pokémon falls to the ground.
    if ((id === 'smackdown' || id === 'thousandarrows') && alive && !s.fx.grounded.has(key)) {
      const charge = s.chargeOf(t);
      const airborne = !!charge && (charge.move.showdownId === 'fly' || charge.move.showdownId === 'bounce');
      if (target.types.some((type) => type.toLowerCase() === 'flying') || floating(s, t) || airborne) {
        s.fx.grounded.add(key);
        delete s.fx.magnetRise[key];
        delete s.fx.telekinesis[key];
        if (airborne) s.setCharge(t, null);
        ctx.itemLogs.push(L('battle.log.fx.smackDown', { name: monRef(target) }));
      }
    }
    // Rage: every hit from a foe raises the raging Pokémon's Attack.
    if (s.fx.raging.has(key) && alive && user.side !== t.side) {
      const res = this.statChange.apply(target.boosts, { atk: 1 }, target.ability);
      s.patchSlot(t, { boosts: res.boosts });
      ctx.itemLogs.push(L('battle.log.fx.rage', { name: monRef(target) }));
      for (const ch of res.changes) ctx.itemLogs.push(statChangeMessage(monRef(target), ch));
    }
  }

  /**
   * Sky Drop, turn 1: the user carries its target into the air - both are
   * out of reach and the target can't act until the release. Returns the
   * carried slot, or null after logging the failure (a Substitute, 200 kg
   * or more, an ally, nobody there).
   */
  protected async startSkyDrop(move: Move, user: Slot, chosen: Slot | null): Promise<Slot | null> {
    const s = this.state;
    const target = chosen && chosen.side !== user.side && s.alive(chosen) ? chosen : (livingFoes(user, s.field())[0] ?? null);
    const tm = target ? s.monAt(target) : null;
    if (target && tm && s.substituteOf(target) <= 0 && !s.chargeOf(target)?.semiInvuln && this.damageCalc.weightKg(tm) < SKY_DROP_MAX_KG) {
      s.fx.skyDropped[slotKey(target)] = slotKey(user);
      return target;
    }
    const me = s.monAt(user)!;
    s.log.set(L('battle.log.usesMove', { name: monRef(me), move: moveRef(move) }));
    await this.presenter.wait(650);
    s.log.set(L('battle.log.failed'));
    await this.presenter.wait(700);
    return null;
  }

  /** A Pokémon carried by Sky Drop is out of reach. */
  protected hiddenInSky(t: Slot): boolean {
    return this.state.fx.skyDropped[slotKey(t)] !== undefined;
  }

  protected override async userGateStops(move: Move, user: Slot, called: boolean): Promise<boolean> {
    const s = this.state;
    if (s.fx.skyDropped[slotKey(user)] !== undefined) {
      s.log.set(L('battle.log.fx.skyDrop.held', { name: monRef(s.monAt(user)!) }));
      await this.presenter.wait(950);
      return true;
    }
    return super.userGateStops(move, user, called);
  }

  protected override async targetGateFails(move: Move, user: Slot, t: Slot): Promise<boolean> {
    // Sky Drop doesn't hurt a Flying type (Gen 6+): the release does nothing to it.
    if (move.showdownId === 'skydrop' && this.state.monAt(t)!.types.some((type) => type.toLowerCase() === 'flying')) {
      await this.presenter.wait(500);
      this.state.log.set(L('battle.log.noEffect', { move: moveRef(move) }));
      await this.presenter.wait(700);
      return true;
    }
    return super.targetGateFails(move, user, t);
  }
}
