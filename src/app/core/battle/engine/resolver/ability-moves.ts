import { Move } from '../../../models/move.model';
import type { BattlePokemon, Boosts, MajorStatus } from '../../../models/pokemon.model';
import { MOVE_DEX } from '../../move-dex';
import { Slot, isContactMove, livingFoes, livingSlots, slotKey } from '../../battle-format';
import { L, LogLine, abilityRef, itemRef, joinLines, monRef, moveRef } from '../../log-line';
import {
  AROMA_VEIL_MOVES,
  CONTACT_STATUS,
  OBLIVIOUS_MOVES,
  SYNCHRONIZED,
  abilityAccuracyMods,
  abilityBlocksStatus,
  abilityCritBonus,
  abilityDefenseMods,
  abilityMoveType,
  abilityOffenseMods,
  abilityTargetView,
  blocksCrits,
  effectSporeStatus,
  guardedStats,
  hitStatReaction,
  noGuard,
  noIndirectDamage,
  skillLinkHits,
} from '../../ability-effects';
import type { AbilityDefenseMods, AbilityOffenseMods } from '../../ability-effects';
import { abilityFlag } from '../../abilities/ability-core';
import { isRemovableItem } from '../../item-disruption';
import { DISABLE_TURNS, canDisable } from '../move-effects';
import { statChangeMessage } from '../battle-messages';
import { allyAbilityOf, effectiveWeather, fieldAuras, patchAbilityState, retortLines } from '../ability-field';
import type { SecondaryRules, StatChange } from '../../../services/stat-change.service';
import type { Inflicted, StatusField } from '../../../services/status.service';
import { HitContext } from './resolver-base';
import { AttackMoveResolver } from './attack-moves';

/** Self-destructing moves Damp stops. */
const DAMP_MOVES = new Set(['explosion', 'selfdestruct', 'mindblown']);

/** What abilities decided for the hit being resolved (read by the hooks that follow it). */
interface CurrentHit {
  user: Slot;
  t: Slot;
  crit: boolean;
  moveType: string;
  /** Sturdy left the target at 1 HP. */
  sturdy: boolean;
}

/**
 * The abilities inside a move (Gen 8, `docs/abilities.md`): immunities and
 * move-blocking abilities, accuracy, critical hits and damage modifiers,
 * secondary effects, contact and hit reactions, type changes (Protean,
 * Pixilate …), stat-stage guards and the item abilities (Klutz, Unnerve,
 * Cheek Pouch). Sits between the attack moves and `MoveResolver`, which
 * calls the `ability*` helpers at the matching points of a hit.
 */
export abstract class AbilityMoveResolver extends AttackMoveResolver {
  private hit: CurrentHit | null = null;

  /** The target in `t` as a move from `user` sees it (Mold Breaker ignores its breakable ability). */
  protected abilityView(user: Slot, t: Slot): BattlePokemon {
    const s = this.state;
    return abilityTargetView(s.monAt(user), s.monAt(t)!);
  }

  /** The weather the rules see (none while Air Lock / Cloud Nine is active). */
  protected weatherNow() {
    return effectiveWeather(this.state);
  }

  /** Reveal `slot`'s ability and queue its trigger line. */
  private trigger(slot: Slot, logs: LogLine[], ...after: (LogLine | null)[]): void {
    const mon = this.state.monAt(slot)!;
    this.state.patchSlot(slot, { abilityRevealed: true });
    logs.push(joinLines(L('battle.log.ability.trigger', { name: monRef(mon), ability: abilityRef(mon.ability!) }), ...after)!);
  }

  // --- move type ----------------------------------------------------------

  /** Pixilate, Refrigerate and Normalize change the move's type. */
  protected override battleType(move: Move, user: Slot): string | undefined {
    const own = super.battleType(move, user);
    const mon = this.state.monAt(user);
    if (!mon || this.damageCalc.isStatusMove(move) && mon.ability !== 'normalize') return own;
    return abilityMoveType(mon, move, own ?? MOVE_DEX.moves.get(move.showdownId)?.type ?? move.type) ?? own;
  }

  /** Protean: the user becomes the type of the move it is about to use. */
  protected override async performExoticMove(move: Move, user: Slot): Promise<boolean> {
    const s = this.state;
    const me = s.monAt(user)!;
    if (me.ability === 'protean' && move.showdownId !== 'struggle') {
      const type = this.battleType(move, user) ?? MOVE_DEX.moves.get(move.showdownId)?.type ?? move.type;
      const own = this.damageCalc.battleTypes(me) ?? [];
      if (type && type !== '???' && (own.length !== 1 || own[0] !== type)) {
        s.patchSlot(user, { types: [type.toLowerCase()], baseTypes: me.baseTypes ?? me.types, abilityRevealed: true });
        s.log.set(joinLines(
          L('battle.log.ability.trigger', { name: monRef(me), ability: abilityRef('protean') }),
          L('battle.log.ability.typeChange', { name: monRef(me), type: L(`type.${type}`) }),
        ));
        await this.presenter.wait(800);
      }
    }
    return super.performExoticMove(move, user);
  }

  // --- gates ----------------------------------------------------------------

  /** Truant loafs every other turn; Damp stops Explosion and Self-Destruct. */
  protected override async userGateStops(move: Move, user: Slot, called: boolean): Promise<boolean> {
    const s = this.state;
    const me = s.monAt(user)!;
    if (!called && me.ability === 'truant') {
      if (me.abilityState?.loafing) {
        patchAbilityState(s, user, { loafing: false });
        s.patchSlot(user, { abilityRevealed: true });
        s.log.set(L('battle.log.ability.truant', { name: monRef(me) }));
        await this.presenter.wait(950);
        return true;
      }
      patchAbilityState(s, user, { loafing: true });
    }
    if (DAMP_MOVES.has(move.showdownId)) {
      const damp = [...livingSlots('player', s.field()), ...livingSlots('opponent', s.field())].find(
        (x) => s.monAt(x)?.ability === 'damp' && !(slotKey(x) !== slotKey(user) && this.breaks(user)),
      );
      if (damp) {
        s.patchSlot(damp, { abilityRevealed: true });
        s.log.set(joinLines(
          L('battle.log.usesMove', { name: monRef(me), move: moveRef(move) }),
          L('battle.log.ability.prevents', { name: monRef(s.monAt(damp)!), ability: abilityRef('damp'), move: moveRef(move) }),
        ));
        await this.presenter.wait(950);
        return true;
      }
    }
    return super.userGateStops(move, user, called);
  }

  /** The user has Mold Breaker & co. */
  private breaks(user: Slot): boolean {
    const a = this.state.monAt(user)?.ability;
    return a === 'moldbreaker' || a === 'teravolt' || a === 'turboblaze';
  }

  /**
   * Abilities that make a move fail on its target: Soundproof, Bulletproof,
   * Overcoat (powder), Sturdy (one-hit KO moves), Telepathy (the partner's
   * attacks), Prankster's status moves on Dark types (Gen 7+), Oblivious /
   * Aroma Veil (Attract, Taunt …), Suction Cups (Roar, Whirlwind), Magic
   * Bounce (reflects status moves) and a status the ability keeps off.
   */
  protected override async targetGateFails(move: Move, user: Slot, t: Slot): Promise<boolean> {
    const s = this.state;
    const id = move.showdownId;
    const md = MOVE_DEX.moves.get(id);
    const me = s.monAt(user)!;
    const view = this.abilityView(user, t);
    const ability = view.ability ?? null;
    const foe = user.side !== t.side;
    const prevents = async (holder: Slot, ab: string) => {
      s.patchSlot(holder, { abilityRevealed: true });
      await this.presenter.wait(500);
      s.log.set(L('battle.log.ability.prevents', { name: monRef(s.monAt(holder)!), ability: abilityRef(ab), move: moveRef(move) }));
      await this.presenter.wait(700);
      return true;
    };
    if (slotKey(user) !== slotKey(t) && md) {
      if (ability === 'soundproof' && md.flags['sound']) return prevents(t, ability);
      if (ability === 'bulletproof' && md.flags['bullet']) return prevents(t, ability);
      if (ability === 'overcoat' && md.flags['powder']) return prevents(t, ability);
      if (ability === 'sturdy' && md.ohko) return prevents(t, ability);
      if (ability === 'telepathy' && !foe && md.category !== 'Status') return prevents(t, ability);
      if (foe && me.ability === 'prankster' && md.category === 'Status' && s.monAt(t)!.types.some((x) => x.toLowerCase() === 'dark') && md.target !== 'all' && md.target !== 'foeSide') {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.noEffect', { move: moveRef(move) }));
        await this.presenter.wait(700);
        return true;
      }
      if (ability === 'oblivious' && OBLIVIOUS_MOVES.has(id)) return prevents(t, ability);
      if (foe && AROMA_VEIL_MOVES.has(id)) {
        if (ability === 'aromaveil') return prevents(t, ability);
        if (allyAbilityOf(s, t) === 'aromaveil') return prevents(t, 'aromaveil');
      }
      if (ability === 'suctioncups' && (id === 'roar' || id === 'whirlwind')) return prevents(t, ability);
      if (
        foe && ability === 'magicbounce' && !s.fx.bouncing && md.flags['reflectable']
      ) {
        s.patchSlot(t, { abilityRevealed: true });
        await this.presenter.wait(400);
        s.log.set(L('battle.log.ability.bounce', { name: monRef(s.monAt(t)!), ability: abilityRef(ability), move: moveRef(move) }));
        await this.presenter.wait(800);
        s.fx.bouncing = true;
        try {
          await this.performMove(move, t, user, false, true);
        } finally {
          s.fx.bouncing = false;
        }
        return true;
      }
      // A status move whose own status the ability keeps off (Thunder Wave on Limber …).
      const status = (md.status as MajorStatus | undefined) ?? (md.volatileStatus === 'confusion' ? 'confusion' : id === 'yawn' ? 'slp' : undefined);
      if (md.category === 'Status' && status) {
        if (abilityBlocksStatus(ability, status, view, this.weatherNow())) return prevents(t, ability!);
        const ally = this.allyOf(t);
        const allyAbility = allyAbilityOf(s, t);
        if (ally && allyAbility && abilityBlocksStatus(null, status, view, this.weatherNow(), allyAbility)) return prevents(ally, allyAbility);
      }
    }
    return super.targetGateFails(move, user, t);
  }

  private allyOf(t: Slot): Slot | null {
    const ally: Slot = { side: t.side, pos: t.pos === 0 ? 1 : 0 };
    return this.state.alive(ally) ? ally : null;
  }

  /**
   * An ability that soaks the move up (Levitate, Volt Absorb, Flash Fire,
   * Lightning Rod, Wonder Guard …): it heals, raises a stat or just blocks.
   * True (after its log line) when the hit lands nowhere.
   */
  protected async abilityImmunityBlocks(move: Move, user: Slot, t: Slot, moveType: string | undefined, pinned: boolean): Promise<boolean> {
    const s = this.state;
    if (slotKey(user) === slotKey(t)) return false;
    const view = this.abilityView(user, t);
    const tm = s.monAt(t)!;
    const eff = this.effectivenessFor(move, user, t, moveType, pinned);
    const aim = abilityDefenseMods(view, move, eff, { moveType });
    if (!aim.immune || !view.ability || (pinned && view.ability === 'levitate')) return false;
    s.patchSlot(t, { abilityRevealed: true });
    await this.presenter.wait(500);
    const params = { name: monRef(tm), ability: abilityRef(view.ability), move: moveRef(move) };
    if (aim.absorb && tm.currentHp < tm.maxHp) {
      s.applyHp(t, Math.max(1, Math.floor(tm.maxHp / 4)));
      s.log.set(L('battle.log.ability.absorb', params));
    } else if (aim.boost) {
      const res = this.statChange.apply(tm.boosts, aim.boost, tm.ability);
      s.patchSlot(t, { boosts: res.boosts });
      s.log.set(joinLines(L('battle.log.ability.immune', params), ...res.changes.map((ch) => statChangeMessage(monRef(tm), ch))));
    } else if (aim.flashFire) {
      patchAbilityState(s, t, { flashFire: true });
      s.log.set(L('battle.log.ability.flashFire', params));
    } else {
      s.log.set(L('battle.log.ability.immune', params));
    }
    await this.presenter.wait(750);
    return true;
  }

  /** Type effectiveness of `move` on `t`, with Scrappy. */
  protected effectivenessFor(move: Move, user: Slot, t: Slot, moveType: string | undefined, grounded = false): number {
    return this.damageCalc.effectiveness(move, this.state.monAt(t)!, moveType, grounded, this.state.monAt(user)?.ability === 'scrappy');
  }

  // --- accuracy, hits, crits ------------------------------------------------

  /** No Guard on either side: the move can't miss. */
  protected override alwaysHits(move: Move, user: Slot, t: Slot): boolean {
    const s = this.state;
    if (noGuard(s.monAt(user)!, s.monAt(t)!)) return true;
    return super.alwaysHits(move, user, t);
  }

  /** The accuracy roll with the abilities' modifiers (Compound Eyes, Hustle, Sand Veil, Keen Eye …). */
  protected rollAccuracy(move: Move, user: Slot, t: Slot): boolean {
    const s = this.state;
    const weather = this.weatherNow();
    const mods = abilityAccuracyMods(s.monAt(user)!, this.abilityView(user, t), move, weather, allyAbilityOf(s, user));
    return this.damageCalc.rollHit(move, s.monAt(user)!, s.monAt(t)!, s.rng, weather, this.gravityOn(), mods);
  }

  /** Skill Link: a 2-5 hit move hits five times. */
  protected hitCountFor(move: Move, user: Slot): number {
    const rolled = this.damageCalc.rollHitCount(move, this.state.rng);
    return skillLinkHits(this.state.monAt(user)!, move, rolled, this.damageCalc.multihit(move));
  }

  /** Super Luck's extra critical-hit stage. */
  protected abilityCritBonus(user: Slot): number {
    return abilityCritBonus(this.state.monAt(user)!);
  }

  /** Battle Armor / Shell Armor (and Lucky Chant) keep critical hits off. */
  protected override critBlocked(t: Slot): boolean {
    return blocksCrits(this.state.monAt(t)!) || super.critBlocked(t);
  }

  /**
   * The ability multipliers of one hit, after the crit roll: the attacker's
   * (Adaptability, Sheer Force, Sniper, auras, Plus / Minus …) and the
   * defender's (Thick Fat, Heatproof, Multiscale, Friend Guard …), plus
   * Unaware and Scrappy for the damage calc.
   */
  protected abilityHitMods(move: Move, user: Slot, t: Slot, eff: number, crit: boolean, moveType: string | undefined) {
    const s = this.state;
    const me = s.monAt(user)!;
    const view = this.abilityView(user, t);
    const type = moveType ?? MOVE_DEX.moves.get(move.showdownId)?.type ?? move.type;
    const others = [...livingSlots('player', s.field()), ...livingSlots('opponent', s.field())].filter((x) => slotKey(x) !== slotKey(user));
    const base = {
      moveType: type,
      weather: this.weatherNow(),
      terrain: s.terrain()?.kind ?? null,
      crit,
      auras: fieldAuras(s),
    };
    const own = MOVE_DEX.moves.get(move.showdownId)?.type;
    const am: AbilityOffenseMods = abilityOffenseMods(me, move, eff, {
      ...base,
      movesLast: others.every((x) => s.moved.has(slotKey(x))),
      typeChanged: !!abilityMoveType(me, move, own ?? type),
      allyAbility: allyAbilityOf(s, user),
    });
    const adm: AbilityDefenseMods = abilityDefenseMods(view, move, eff, { ...base, allyAbility: allyAbilityOf(s, t) });
    this.hit = { user, t, crit, moveType: type, sturdy: false };
    return {
      am,
      adm,
      ignoreAtkStage: view.ability === 'unaware',
      ignoreDefStage: me.ability === 'unaware',
      scrappy: me.ability === 'scrappy',
    };
  }

  /** Sheer Force drops a move's secondaries (and Life Orb's recoil with them). */
  protected sheerForced(move: Move, user: Slot): boolean {
    const md = MOVE_DEX.moves.get(move.showdownId);
    return this.state.monAt(user)?.ability === 'sheerforce' && !!(md?.secondaries?.length || md?.secondary);
  }

  /** Secondary rules of `move` on `t`: Sheer Force / Shield Dust drop them, Serene Grace doubles them. */
  protected override secondaryRules(move: Move, user: Slot, t: Slot): SecondaryRules {
    const s = this.state;
    const shield = slotKey(user) !== slotKey(t) && this.abilityView(user, t).ability === 'shielddust';
    return {
      none: this.sheerForced(move, user) || shield,
      chanceMult: s.monAt(user)?.ability === 'serenegrace' ? 2 : 1,
    };
  }

  /** The status rules the target's ability adds (Insomnia, Limber …, Leaf Guard, Sweet Veil). */
  protected abilityStatusField(move: Move, user: Slot, t: Slot): StatusField {
    const rules = this.secondaryRules(move, user, t);
    return {
      targetAbility: this.abilityView(user, t).ability ?? null,
      allyAbility: allyAbilityOf(this.state, t),
      weather: this.weatherNow(),
      noSecondaries: rules.none,
      secondaryChanceMult: rules.chanceMult,
    };
  }

  /** The flinch chance of `move` on `t` (Stench adds 10 %, Serene Grace doubles, Inner Focus / Shield Dust / Sheer Force drop it). */
  protected flinchChanceFor(move: Move, user: Slot, t: Slot): number {
    const s = this.state;
    const rules = this.secondaryRules(move, user, t);
    if (this.abilityView(user, t).ability === 'innerfocus') return 0;
    let chance = this.status.flinchChance(move);
    if (rules.none && chance > 0) return 0;
    if (!chance && s.monAt(user)?.ability === 'stench') chance = 10;
    return Math.min(100, chance * (rules.chanceMult ?? 1));
  }

  /** Recoil after Rock Head (none) and Magic Guard (no recoil, no Life Orb). */
  protected recoilAfterAbility(user: Slot, amount: number, kind: string): number {
    const a = this.state.monAt(user)?.ability;
    if (kind === 'recoil' && (a === 'rockhead' || a === 'magicguard')) return 0;
    return amount;
  }

  /** Magic Guard keeps Life Orb's and Rocky Helmet's chip off. */
  protected noIndirect(slot: Slot): boolean {
    return noIndirectDamage(this.state.monAt(slot));
  }

  /** Liquid Ooze: draining it hurts the drainer instead. */
  protected liquidOoze(user: Slot, hits: Slot[]): boolean {
    return hits.some((t) => this.abilityView(user, t).ability === 'liquidooze');
  }

  // --- after the hit ------------------------------------------------------

  /** Steadfast: flinching raises the holder's Speed. */
  protected async steadfast(slot: Slot): Promise<void> {
    const s = this.state;
    const mon = s.monAt(slot)!;
    if (mon.ability !== 'steadfast') return;
    const res = this.statChange.apply(mon.boosts, { spe: 1 }, mon.ability);
    if (!res.changes.some((c) => !c.capped)) return;
    s.patchSlot(slot, { boosts: res.boosts, abilityRevealed: true });
    s.log.set(joinLines(L('battle.log.ability.trigger', { name: monRef(mon), ability: abilityRef('steadfast') }), ...res.changes.map((ch) => statChangeMessage(monRef(mon), ch))));
    await this.presenter.wait(850);
  }

  /** Sturdy: from full HP, a knock-out hit leaves the holder at 1 HP. */
  protected override endureCap(t: Slot, damage: number, move?: Move): { damage: number; endured: boolean } {
    const mon = this.state.monAt(t)!;
    const hit = this.hit;
    const view = hit && slotKey(hit.t) === slotKey(t) ? this.abilityView(hit.user, t) : mon;
    if (view.ability === 'sturdy' && mon.currentHp === mon.maxHp && damage >= mon.currentHp && mon.maxHp > 1) {
      if (hit) hit.sturdy = true;
      return { damage: mon.currentHp - 1, endured: false };
    }
    return super.endureCap(t, damage, move);
  }

  /** Synchronize: a burn, paralysis or poisoning from a foe goes back to it. */
  protected afterStatusInflicted(user: Slot, t: Slot, inflicted: Inflicted, logs: LogLine[]): void {
    const s = this.state;
    const tm = s.monAt(t)!;
    const um = s.monAt(user);
    if (tm.ability !== 'synchronize' || user.side === t.side || !um || um.currentHp <= 0) return;
    if (inflicted === 'confusion' || !SYNCHRONIZED.has(inflicted) || um.status.major) return;
    if (!MOVE_DEX.getImmunity(inflicted === 'tox' ? 'psn' : inflicted, um.types)) return;
    if (abilityBlocksStatus(um.ability ?? null, inflicted, um, this.weatherNow())) return;
    s.patchSlot(user, { status: this.status.applyInfliction(um, inflicted, s.rng) });
    this.trigger(t, logs, this.status.inflictionMessage(monRef(um), inflicted));
  }

  /**
   * The hit reached the Pokémon: contact abilities (Rough Skin, Static,
   * Effect Spore, Mummy, Pickpocket …), the attacker's Poison Touch and
   * Magician, hit reactions (Justified, Weak Armor, Anger Point, Color
   * Change, Cursed Body), Aftermath on a knock-out and Moxie.
   */
  protected override afterHitEffects(move: Move, user: Slot, t: Slot, dealt: number, ctx: HitContext): void {
    super.afterHitEffects(move, user, t, dealt, ctx);
    const s = this.state;
    const hit = this.hit;
    this.hit = null;
    const logs = ctx.itemLogs;
    const target = s.monAt(t)!;
    if (hit?.sturdy) this.trigger(t, logs, L('battle.log.ability.sturdy', { name: monRef(target) }));
    if (dealt <= 0 || user.side === t.side) return;
    const me = () => s.monAt(user)!;
    const moveType = hit?.moveType ?? MOVE_DEX.moves.get(move.showdownId)?.type ?? move.type;
    const contact = isContactMove(move) && !(me().item === 'protectivepads');
    const ability = this.abilityView(user, t).ability ?? null;
    const alive = target.currentHp > 0;

    if (contact && me().currentHp > 0) this.contactReactions(move, user, t, ability, logs);

    // Hit reactions of the target.
    if (alive) {
      const reaction = hitStatReaction(target, move, moveType, !!hit?.crit);
      if (reaction) {
        const res = this.statChange.apply(target.boosts, reaction, target.ability);
        if (res.changes.some((c) => !c.capped)) {
          s.patchSlot(t, { boosts: res.boosts });
          this.trigger(t, logs, ...res.changes.map((ch) => statChangeMessage(monRef(target), ch)));
        }
      }
      if (ability === 'colorchange' && moveType !== '???') {
        const own = this.damageCalc.battleTypes(target) ?? [];
        if (own.length !== 1 || own[0] !== moveType) {
          s.patchSlot(t, { types: [moveType.toLowerCase()], baseTypes: target.baseTypes ?? target.types });
          this.trigger(t, logs, L('battle.log.ability.typeChange', { name: monRef(target), type: L(`type.${moveType}`) }));
        }
      }
      if (ability === 'cursedbody' && me().currentHp > 0 && !s.fx.disabled[slotKey(user)] && move.showdownId !== 'struggle' && s.rng() < 0.3) {
        const last = move.showdownId;
        if (canDisable(last)) {
          s.fx.disabled[slotKey(user)] = { move: last, turns: DISABLE_TURNS };
          this.trigger(t, logs, L('battle.log.fx.disable.start', { name: monRef(me()), move: moveRef(move) }));
        }
      }
    } else {
      // Aftermath: a contact knock-out costs the attacker ¼ of its max HP.
      if (ability === 'aftermath' && contact && me().currentHp > 0 && !this.noIndirect(user) && !this.dampOnField()) {
        s.applyHp(user, -Math.max(1, Math.floor(me().maxHp / 4)));
        this.trigger(t, logs, L('battle.log.ability.hurtBy', { name: monRef(me()), target: monRef(target), ability: abilityRef('aftermath') }));
      }
      // Moxie: +1 Attack for each knock-out.
      if (me().ability === 'moxie' && me().currentHp > 0) {
        const res = this.statChange.apply(me().boosts, { atk: 1 }, me().ability);
        if (res.changes.some((c) => !c.capped)) {
          s.patchSlot(user, { boosts: res.boosts });
          this.trigger(user, logs, ...res.changes.map((ch) => statChangeMessage(monRef(me()), ch)));
        }
      }
    }
    // Magician: the attacker takes the target's item when it holds none.
    if (me().ability === 'magician' && me().currentHp > 0 && !me().item && s.monAt(t)!.item && isRemovableItem(s.monAt(t)!, me(), 'magician')) {
      this.takeItem(t, user, logs, user);
    }
  }

  private dampOnField(): boolean {
    const s = this.state;
    return [...livingSlots('player', s.field()), ...livingSlots('opponent', s.field())].some((x) => s.monAt(x)?.ability === 'damp');
  }

  /** The target's contact abilities and the attacker's Poison Touch. */
  private contactReactions(move: Move, user: Slot, t: Slot, ability: string | null, logs: LogLine[]): void {
    const s = this.state;
    const me = () => s.monAt(user)!;
    const target = s.monAt(t)!;
    if ((ability === 'roughskin' || ability === 'ironbarbs') && !this.noIndirect(user)) {
      s.applyHp(user, -Math.max(1, Math.floor(me().maxHp / 8)));
      this.trigger(t, logs, L('battle.log.ability.hurtBy', { name: monRef(me()), target: monRef(target), ability: abilityRef(ability) }));
    }
    if (ability === 'gooey' && me().currentHp > 0) {
      const res = this.statChange.apply(me().boosts, { spe: -1 }, me().ability);
      if (res.changes.some((c) => !c.capped)) {
        s.patchSlot(user, { boosts: res.boosts });
        this.trigger(t, logs, ...res.changes.map((ch) => statChangeMessage(monRef(me()), ch)));
      }
    }
    // Static, Flame Body, Poison Point (30 %) and Effect Spore (Grass types and Overcoat are immune).
    let status: MajorStatus | null = null;
    if (ability && CONTACT_STATUS[ability] && s.rng() < 0.3) status = CONTACT_STATUS[ability];
    if (ability === 'effectspore' && !me().types.some((x) => x.toLowerCase() === 'grass') && me().ability !== 'overcoat') {
      status = effectSporeStatus(s.rng());
    }
    if (status && ability) this.inflictByAbility(user, t, status, logs);
    // Poison Touch: the attacker's contact poisons 30 % of the time.
    if (me().ability === 'poisontouch' && target.currentHp > 0 && s.rng() < 0.3) {
      this.inflictByAbility(t, user, 'psn', logs);
    }
    // Mummy: the attacker's ability becomes Mummy.
    if (ability === 'mummy' && me().ability !== 'mummy' && !abilityFlag(me().ability, 'cantsuppress')) {
      s.patchSlot(user, { ability: 'mummy', abilityState: { ...me().abilityState, baseAbility: (me().abilityState?.baseAbility ?? me().ability)! } });
      this.trigger(t, logs, L('battle.log.ability.mummy', { name: monRef(me()) }));
    }
    // Pickpocket: the target takes the attacker's item when it holds none.
    if (ability === 'pickpocket' && target.currentHp > 0 && !target.item && me().item && isRemovableItem(me(), target, 'pickpocket')) {
      this.takeItem(user, t, logs, t);
    }
  }

  /** `holder`'s ability puts `status` on the Pokémon in `victim`, if nothing keeps it off. */
  private inflictByAbility(victim: Slot, holder: Slot, status: MajorStatus, logs: LogLine[]): void {
    const s = this.state;
    const vm = s.monAt(victim)!;
    if (vm.currentHp <= 0 || vm.status.major) return;
    if (!MOVE_DEX.getImmunity(status === 'tox' ? 'psn' : status, vm.types)) return;
    if (abilityBlocksStatus(vm.ability ?? null, status, vm, this.weatherNow(), allyAbilityOf(s, victim))) return;
    s.patchSlot(victim, { status: this.status.applyInfliction(vm, status, s.rng) });
    this.trigger(holder, logs, this.status.inflictionMessage(monRef(vm), status));
  }

  /** The Pokémon in `to` takes the item of the one in `from` (Pickpocket, Magician). */
  private takeItem(from: Slot, to: Slot, logs: LogLine[], holder: Slot): void {
    const s = this.state;
    const item = s.monAt(from)!.item!;
    s.patchSlot(from, { item: null, itemRevealed: true });
    s.clearChoiceLock(from);
    s.patchSlot(to, { item, itemRevealed: true });
    this.trigger(holder, logs, L('battle.log.fx.steal', { name: monRef(s.monAt(to)!), target: monRef(s.monAt(from)!), item: itemRef(item) }));
  }

  // --- Infiltrator --------------------------------------------------------

  /** Infiltrator: the user's moves pass screens, Substitute, Safeguard and Mist. */
  protected infiltrates(user: Slot): boolean {
    return this.state.monAt(user)?.ability === 'infiltrator';
  }

  protected override behindSubstitute(move: Move, user: Slot, t: Slot): boolean {
    return !this.infiltrates(user) && super.behindSubstitute(move, user, t);
  }

  protected override statusGuarded(user: Slot, t: Slot): boolean {
    return !this.infiltrates(user) && super.statusGuarded(user, t);
  }

  // --- stat stages --------------------------------------------------------

  /** Clear Body & co. keep a foe's drops off (then Mist does, unless Infiltrator slips past it). */
  protected override guardTargetChanges(user: Slot, t: Slot, changes: Partial<Boosts>, ctx: HitContext): Partial<Boosts> {
    if (user.side === t.side) return super.guardTargetChanges(user, t, changes, ctx);
    if (this.infiltrates(user)) return this.abilityGuard(user, t, changes, ctx);
    return super.guardTargetChanges(user, t, this.abilityGuard(user, t, changes, ctx), ctx);
  }

  /** The drops Clear Body, Hyper Cutter, Big Pecks, Keen Eye and Flower Veil keep off. */
  private abilityGuard(user: Slot, t: Slot, changes: Partial<Boosts>, ctx: HitContext): Partial<Boosts> {
    const s = this.state;
    const view = this.abilityView(user, t);
    const guard = guardedStats(view, allyAbilityOf(s, t));
    if (!guard) return changes;
    const kept: Partial<Boosts> = {};
    let blocked = false;
    for (const [k, v] of Object.entries(changes) as [keyof Boosts, number][]) {
      const drop = (view.ability === 'contrary' ? -v : v) < 0;
      if (drop && (guard === 'all' || guard.has(k))) blocked = true;
      else kept[k] = v;
    }
    if (blocked) {
      s.patchSlot(t, { abilityRevealed: true });
      ctx.statLogs.push(L('battle.log.ability.statGuard', { name: monRef(s.monAt(t)!), ability: abilityRef(s.monAt(t)!.ability!) }));
    }
    return kept;
  }

  /** Defiant / Competitive answer a drop a foe made. */
  protected override afterFoeStatChange(t: Slot, changes: StatChange[], logs: LogLine[]): void {
    logs.push(...retortLines(this.state, this.statChange, t, changes));
  }

  /** Suction Cups: Dragon Tail and Circle Throw can't drag the holder out. */
  protected override async dragOut(
    move: Move,
    user: Slot,
    results: { slot: Slot; dealt: number; sub?: 'hit' | 'broke' }[],
  ): Promise<void> {
    await super.dragOut(move, user, results.filter((r) => this.abilityView(user, r.slot).ability !== 'suctioncups'));
  }

  // --- items ----------------------------------------------------------------

  /** Klutz: its held item does nothing. */
  protected override heldView(slot: Slot): BattlePokemon {
    const view = super.heldView(slot);
    return view.ability === 'klutz' && view.item ? { ...view, item: null } : view;
  }

  /**
   * Berries under abilities: Klutz never eats one, Unnerve keeps the foes
   * from eating theirs, Cheek Pouch heals ⅓ on top, an item gone for good
   * arms Unburden.
   */
  override async runBerryChecks(slots: Slot[]): Promise<void> {
    const s = this.state;
    const eligible = slots.filter((slot) => {
      const mon = s.monAt(slot);
      if (!mon || mon.ability === 'klutz') return false;
      return !livingFoes(slot, s.field()).some((f) => s.monAt(f)?.ability === 'unnerve');
    });
    const before = new Map(eligible.map((slot) => [slotKey(slot), s.monAt(slot)?.item ?? null]));
    await super.runBerryChecks(eligible);
    for (const slot of eligible) {
      const mon = s.monAt(slot);
      const had = before.get(slotKey(slot));
      if (!mon || !had || mon.item) continue;
      if (mon.ability === 'cheekpouch' && had.endsWith('berry') && mon.currentHp > 0 && mon.currentHp < mon.maxHp) {
        s.applyHp(slot, Math.max(1, Math.floor(mon.maxHp / 3)));
        s.patchSlot(slot, { abilityRevealed: true });
        s.log.set(L('battle.log.ability.heal', { name: monRef(mon), ability: abilityRef('cheekpouch') }));
        await this.presenter.wait(800);
      }
    }
  }
}
