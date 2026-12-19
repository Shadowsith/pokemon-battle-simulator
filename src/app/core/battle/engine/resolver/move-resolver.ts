import { Move } from '../../../models/move.model';
import { ROLLOUT_HITS, chainPowerMult, isChainMove, isRampageMove, isUproar, locksUser, rampageTurns } from '../../chain-moves';
import { ME_FIRST_BOOST, MIMIC_PP, canCopycat, canMeFirst, canMirror, canMimic, pickMetronome, pickSleepTalk } from '../../call-moves';
import { MOVE_LIBRARY } from '../../../models/move.model';
import { bindTurns, isBindMove } from '../../binding';
import { conditionalPowerMult, curedByHit } from '../../conditional-power';
import { isReactiveDamage, reactiveDamage } from '../../variable-power';
import {
  PROTECT_MOVES,
  REDIRECT_MOVES,
  SIDE_GUARD_MOVES,
  Slot,
  applyRedirection,
  forcesSwitch,
  isPivotMove,
  livingFoes,
  otherSide,
  resolveTargets,
  slotKey,
} from '../../battle-format';
import {
  balloonPops,
  critItemBonus,
  defenseMods,
  focusSashCap,
  hasPowerHerb,
  isChoiceItem,
  lifeOrbRecoil,
  offenseMods,
  retaliation,
  shellBellHeal,
} from '../../item-effects';
import { weatherBallPower } from '../../move-type-rules';
import { painSplitHp } from '../../pain-split';
import { isFutureMove } from '../../future-sight';
import { hitSubstitute } from '../../substitute';
import { moveSetsWeather } from '../../weather';
import { screenDamageMult } from '../../side-conditions';
import { terrainPowerMult } from '../../field-effects';
import { isItemSwapMove, isKnockOffMove, isRemovableItem, knockOffPowerMult } from '../../item-disruption';
import { damageRoll } from '../../../services/damage-calc.service';
import { chargeMessage } from '../battle-messages';
import { L, LogLine, abilityRef, itemRef, joinLines, monRef, moveRef } from '../../log-line';
import { AbilityMoveResolver } from './ability-moves';
import { HitContext, HitResult } from './resolver-base';


/** Plays out a single move: gates, animation, damage, items, status, stats and log lines. */
export class MoveResolver extends AbilityMoveResolver {
  /**
   * Plays one move from `user`. Protection / support moves (Protect, Wide
   * Guard, Helping Hand, Follow Me) set up this turn's volatiles; everything
   * else resolves its targets now (retargeting and redirection included) and
   * hits each one: Protect / guard check, accuracy, damage (0.75× when it hits
   * several targets, 1.5× after Helping Hand), status and stat changes.
   * `chase` marks Pursuit running before its target's switch: double base power.
   */
  async performMove(
    move: Move,
    user: Slot,
    chosen: Slot | null,
    chase = false,
    called = false,
    powerBoost = 1,
    fixedOverride?: number,
  ): Promise<void> {
    const s = this.state;
    const side = user.side;
    const attacker = s.monAt(user)!;
    const me = () => s.monAt(user)!;
    const id = move.showdownId;
    const myCharge = s.chargeOf(user);

    // --- recharge turn: a move like Hyper Beam forces its user to sit out ---
    if (myCharge?.recharge) {
      s.setCharge(user, null);
      s.log.set(L('battle.log.recharge', { name: monRef(attacker) }));
      await this.presenter.wait(900);
      return;
    }

    // Rollout / Ice Ball / Fury Cutter: take the running chain (any early exit
    // below ends it); a connecting hit re-arms it at the end of the move.
    const prevChain = s.chain[slotKey(user)];
    const chainHits = prevChain && prevChain.move.showdownId === id ? prevChain.hits : 0;
    delete s.chain[slotKey(user)];
    if (id !== 'bide') delete s.bide[slotKey(user)];

    // Destiny Bond only lasts until its user moves again: any other move
    // takes it down. Using Destiny Bond again while the previous one is
    // still up fails (Gen 7+) — handled at the dispatch below.
    if (id !== 'destinybond') s.destinyBonds.delete(slotKey(user));

    // --- status gate: sleep / freeze / paralysis / confusion may stop the move ---
    const pre = called
      ? { status: attacker.status, message: null, confusionSelfHit: false, canAct: true }
      : this.status.resolvePreMove(attacker, s.rng);
    s.patchSlot(user, { status: pre.status });
    if (pre.message) {
      s.log.set(pre.message);
      await this.presenter.wait(950);
    }
    if (pre.confusionSelfHit) {
      s.applyHp(user, -this.damageCalc.confusionSelfDamage(attacker, s.rng));
      await this.runBerryChecks([user]);
      return;
    }
    // Sleep Talk and Snore are the moves a sleeping Pokémon can still use.
    if (!pre.canAct && !((id === 'sleeptalk' || id === 'snore') && pre.status.major === 'slp')) return;

    // --- flinch gate (Gen 8): a flinched Pokémon that hasn't moved yet can't act ---
    if (!called && s.flinches.has(slotKey(user))) {
      s.flinches.delete(slotKey(user));
      s.log.set(L('battle.log.status.flinch', { name: monRef(attacker) }));
      await this.presenter.wait(950);
      await this.steadfast(user); // Steadfast: +1 Speed
      return;
    }

    // --- Taunt gate: a taunted Pokémon cannot use status moves, not even one
    // chosen before the Taunt landed (@pkmn/sim's `onBeforeMove` fails it at
    // use time) ---
    if (s.tauntOf(user) > 0 && this.damageCalc.isStatusMove(move)) {
      s.log.set(
        joinLines(
          L('battle.log.usesMove', { name: monRef(attacker), move: moveRef(move) }),
          L('battle.log.taunt.blocked', { name: monRef(attacker), move: moveRef(move) }),
        ),
      );
      await this.presenter.wait(950);
      return;
    }
    // Disable, Attract, Focus Punch's lost focus, Snore while awake.
    if (await this.userGateStops(move, user, called)) return;

    // Whether the user already moved in a previous turn (for Fake Out's first-turn-only rule).
    const movedBeforeThisTurn = !!s.lastMoves[slotKey(user)];
    const copyable = s.lastAnyMove;
    if (!called) {
      s.lastMoves[slotKey(user)] = id; // the move Encore would lock in
      if (id !== 'copycat') s.lastAnyMove = move;
    }

    // A Choice item locks its holder into the first move it uses - Struggle
    // ignores (and does not set) the Choice lock.
    const lockKey = s.streakKey(user);
    if (!called && id !== 'struggle' && isChoiceItem(attacker) && !s.choiceLocks()[lockKey]) {
      s.choiceLocks.update((l) => ({ ...l, [lockKey]: id }));
    }

    // Any move other than a protection move resets the consecutive-use counter.
    const streakKey = s.streakKey(user);
    if (!PROTECT_MOVES.has(id) && id !== 'endure') s.protectStreak[streakKey] = 0;

    if (
      PROTECT_MOVES.has(id) ||
      SIDE_GUARD_MOVES.has(id) ||
      id === 'helpinghand' ||
      REDIRECT_MOVES.has(id)
    ) {
      await this.performSupportMove(move, user, streakKey);
      return;
    }
    if (id === 'substitute') {
      await this.performSubstitute(move, user);
      return;
    }
    if (id === 'batonpass') {
      await this.performBatonPass(move, user);
      return;
    }
    if (id === 'bide' && !called) {
      await this.performBide(move, user, prevChain?.move.showdownId === 'bide');
      return;
    }
    if (['metronome', 'sleeptalk', 'mimic', 'copycat', 'mirrormove', 'mefirst'].includes(id)) {
      await this.performCallMove(move, user, chosen, copyable);
      return;
    }
    if (id === 'bellydrum') {
      await this.performBellyDrum(move, user);
      return;
    }
    if (id === 'curse') {
      await this.performCurse(move, user, chosen);
      return;
    }
    if (await this.performExoticMove(move, user)) return;
    if (id === 'destinybond') {
      // Gen 7+: a Destiny Bond used again while the previous one is still
      // up fails and takes the old bond down with it (the next one after a
      // different move - or after this failure - works again).
      if (s.destinyBonds.has(slotKey(user))) {
        s.destinyBonds.delete(slotKey(user));
        s.log.set(L('battle.log.usesMove', { name: monRef(attacker), move: moveRef(move) }));
        this.presenter.moveSound(move);
        const foe = livingFoes(user, s.field())[0] ?? user;
        await this.presenter.playMove(move, user, foe);
        await this.presenter.wait(500);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
      } else {
        await this.performDestinyBond(move, user);
      }
      return;
    }
    if (isFutureMove(move)) {
      await this.performFutureSight(move, user, chosen);
      return;
    }
    if (moveSetsWeather(move)) {
      await this.performWeatherMove(move, user);
      return;
    }
    // Fake Out only works on the user's first turn on the field (Gen 8):
    // if it already moved in a previous turn, the move fails.
    if (id === 'fakeout' && movedBeforeThisTurn) {
      s.log.set(L('battle.log.usesMove', { name: monRef(attacker), move: moveRef(move) }));
      await this.presenter.wait(650);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }

    // Sucker Punch (+1 priority, power 70) only strikes a target that has
    // committed to a damaging move it has not used yet: it fails against a
    // status move choice, a switch or bag item, or a target that already
    // acted or must recharge (@pkmn/sim's `onTry`).
    if (id === 'suckerpunch') {
      const aimed = chosen && chosen.side !== side ? chosen : livingFoes(user, s.field())[0] ?? null;
      const key = aimed ? slotKey(aimed) : '';
      if (
        !aimed ||
        s.chosenActions[key] !== 'damaging' ||
        s.moved.has(key) ||
        !!s.chargeOf(aimed)?.recharge
      ) {
        s.log.set(L('battle.log.usesMove', { name: monRef(attacker), move: moveRef(move) }));
        await this.presenter.wait(650);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        return;
      }
    }

    // --- two-turn move, turn 1: start charging, deal nothing (Power Herb skips it) ---
    let phase: 'release' | undefined;
    let aim = chosen;
    if (this.damageCalc.isChargeMove(move) && !myCharge && hasPowerHerb(attacker)) {
      s.consumeItem(user);
      s.log.set(L('battle.log.powerHerb', { name: monRef(attacker) }));
      await this.presenter.wait(800);
      phase = 'release';
    } else if (this.damageCalc.isChargeMove(move) && !myCharge) {
      const semiInvuln = this.damageCalc.isSemiInvulnMove(move);
      const carried = id === 'skydrop' ? await this.startSkyDrop(move, user, chosen) : undefined;
      if (carried === null) return; // Sky Drop found nobody it can lift
      s.setCharge(user, { move, semiInvuln, target: carried ?? chosen });
      s.log.set(chargeMessage(monRef(attacker), move));
      this.presenter.moveSound(move);
      const foe = livingFoes(user, s.field())[0] ?? user;
      await this.presenter.playMove(move, user, foe, 'charge');
      await this.presenter.wait(350);
      return;
    }

    // --- two-turn move, turn 2: release (skip the charge visual, then hit) ---
    if (myCharge && myCharge.move.showdownId === id) {
      s.setCharge(user, null);
      phase = 'release';
      aim = myCharge.target ?? chosen;
    }

    // Counter / Mirror Coat / Metal Burst answer the last foe hit of the right
    // category this turn with 2× / 2× / 1.5× its damage; with none they fail.
    let reactive: number | undefined = fixedOverride;
    if (isReactiveDamage(id)) {
      const taken = s.lastHitTaken[slotKey(user)];
      const answer = taken ? reactiveDamage(id, taken.category, taken.amount) : null;
      if (!taken || answer === null || !s.field().alive(taken.from)) {
        s.log.set(L('battle.log.usesMove', { name: monRef(attacker), move: moveRef(move) }));
        await this.presenter.wait(650);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        return;
      }
      reactive = answer;
      aim = taken.from;
    }

    if (id === 'uproar') await this.startUproar();

    // Spit Up, Natural Gift, Fling, Magnitude, Present, Trump Card, Beat Up: this use's power.
    const plan = await this.planPower(move, user);
    if (!plan) return;
    const { basePower: spitPower, itemMove, magnitude, presentHeal, hitPowers } = plan;

    // Weather Ball / Judgment / Techno Blast: the type decided now.
    const moveType = this.battleType(move, user);
    const field = s.field();
    const res = resolveTargets(move, user, aim, field, s.rng);
    if (res.kind === 'self') {
      await this.performSelfMove(move, user, phase);
      return;
    }
    const targets = applyRedirection(
      res.targets,
      move,
      user,
      attacker.types,
      s.redirector[otherSide(side)],
      field,
    );

    s.log.set(L('battle.log.usesMove', { name: monRef(attacker), move: moveRef(move) }));
    this.presenter.moveSound(move);

    if (!targets.length) {
      await this.presenter.wait(650);
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      this.queueRecharge(user, move);
      return;
    }

    // --- per-target gates: off the field, Protect, Wide / Quick Guard, accuracy ---
    const spread = targets.length > 1;
    const hits: Slot[] = [];
    let missed = 0;
    for (const t of targets) {
      const tm = s.monAt(t)!;
      if (s.chargeOf(t)?.semiInvuln || this.hiddenInSky(t)) {
        await this.presenter.wait(650);
        s.log.set(L('battle.log.notVisible', { name: monRef(tm) }));
        await this.presenter.wait(700);
        continue;
      }
      if (await this.blockedByProtection(move, user, t)) continue;
      if (await this.targetGateFails(move, user, t)) continue;
      if (this.damageCalc.isStatusMove(move) && this.behindSubstitute(move, user, t)) {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        continue;
      }
      const pinned = this.pinnedDown(move, user, t); // Gravity, Smack Down, Ingrain, Thousand Arrows
      if (!pinned && defenseMods(this.heldView(t), move, this.damageCalc.effectiveness(move, tm, moveType)).immune) {
        s.patchSlot(t, { itemRevealed: true });
        await this.presenter.wait(500);
        s.log.set(L('battle.log.airBalloonFloat', { name: monRef(tm) }));
        await this.presenter.wait(750);
        continue;
      }
      // Ability-granted immunity (Levitate, Volt Absorb, Wonder Guard …): the hit lands nowhere.
      if (await this.abilityImmunityBlocks(move, user, t, moveType, pinned)) continue;
      if (!this.alwaysHits(move, user, t) && !this.rollAccuracy(move, user, t)) {
        await this.presenter.wait(480);
        await this.presenter.dodge(t);
        s.log.set(
          spread
            ? L('battle.log.evaded', { name: monRef(tm) })
            : L('battle.log.missed', { name: monRef(attacker) }),
        );
        await this.presenter.wait(650);
        missed++;
        continue;
      }
      hits.push(t);
    }

    if (!hits.length) {
      const crash = missed ? this.damageCalc.crashDamage(move, me()) : 0; // Jump Kick / Hi Jump Kick
      if (crash > 0) {
        s.applyHp(user, -crash);
        s.log.set(L('battle.log.crash', { name: monRef(attacker) }));
        await this.presenter.wait(650);
        await this.runBerryChecks([user]);
      }
      this.queueRecharge(user, move); // a missed / blocked Hyper Beam still exhausts its user (Gen 4+)
      return;
    }

    await this.breakScreens(move, hits[0]);
    await this.presenter.playMove(move, user, hits[0], phase);
    for (const t of hits.slice(1))
      await this.presenter.hitFlash(t, move);
    if (magnitude !== undefined) {
      s.log.set(L('battle.log.magnitude', { level: magnitude }));
      await this.presenter.wait(800);
    }

    // Defog (Gen 8): the hazards on both sides and the target side's screens
    // vanish; its dex data carries no further effect.
    if (id === 'defog') {
      await this.presenter.wait(600);
      const cleared = s.defogField(hits[0].side);
      s.log.set(cleared ? L('battle.log.hazard.defog') : L('battle.log.noEffect', { move: moveRef(move) }));
      await this.presenter.wait(800);
      return;
    }

    // Trick / Switcheroo (Gen 8): the user's and the target's items trade
    // places. The gates above already failed the move on a Substitute, a
    // protected or a hidden target; the swap itself decides the rest.
    if (isItemSwapMove(move)) {
      await this.performItemSwap(move, user, hits);
      return;
    }

    // --- damage, status and stat changes per target ---
    const ctx: HitContext = {
      spread,
      helped: s.helpingHand.has(slotKey(user)),
      powerMult: (chase ? 2 : 1) * powerBoost * (isChainMove(id) ? chainPowerMult(id, chainHits) : 1),
      fixedDamage: reactive,
      basePower: spitPower ?? (id === 'weatherball' ? weatherBallPower(this.weatherNow()) : undefined),
      moveType,
      hitPowers,
      presentHeal,
      itemMove,
      statLogs: [],
      itemLogs: [],
      userChangesDone: false,
    };
    const { statLogs, itemLogs } = ctx;
    const results: {
      slot: Slot;
      dealt: number;
      statusMsg: LogLine | null;
      crit: boolean;
      sub?: 'hit' | 'broke';
      hitNumber?: number;
      totalHits?: number;
    }[] = [];
    let totalDealt = 0;

    // A gem boosts the whole move (every target) and is used up afterwards.
    const gem = offenseMods(this.heldView(user), move, 1).gem;
    if (gem) {
      s.log.set(
        L('battle.log.gemBoost', { gem: itemRef(gem.id), move: moveRef(move) }),
      );
      await this.presenter.wait(750);
    }
    let lifeOrb = false;

    // Multi-hit moves (Bullet Seed, Rock Blast …): roll the hit count once,
    // then each target is hit that many times (Gen 5+ distribution). The loop
    // breaks early when the target faints or its Substitute breaks and the
    // Pokémon behind it faints.
    const hitCount = hitPowers ? hitPowers.length : this.hitCountFor(move, user);
    const boostsBefore = hits.map((h) => JSON.stringify(s.monAt(h)!.boosts)); // Parting Shot's switch

    for (const t of hits) {
      let targetFainted = false;
      for (let hitIdx = 0; hitIdx < hitCount; hitIdx++) {
        if (hitPowers) ctx.basePower = hitPowers[hitIdx];
        const hit = this.resolveHit(move, user, t, ctx);
        lifeOrb ||= hit.lifeOrb;
        totalDealt += hit.dealt;
        results.push({
          slot: t,
          dealt: hit.dealt,
          statusMsg: hit.statusMsg,
          crit: hit.crit,
          sub: hit.sub,
          hitNumber: hitIdx + 1,
          totalHits: hitCount,
        });
        // Stop hitting a target that just fainted (Gen 8: remaining hits are lost).
        if (!s.alive(t)) {
          targetFainted = true;
          break;
        }
        // If the Substitute broke, the next hit goes to the Pokémon behind it.
        // If the doll absorbed the hit, continue hitting the doll.
      }
      if (targetFainted) continue;
    }

    const recovery = this.damageCalc.calculateRecovery(move, me(), totalDealt, this.weatherNow());
    // Liquid Ooze: the drained HP hurts the drainer instead.
    const oozed = recovery.kind === 'drain' && totalDealt > 0 && this.liquidOoze(user, hits);
    if (oozed) {
      const raw = this.damageCalc.calculateRecovery(move, { ...me(), currentHp: 0 }, totalDealt).amount;
      if (!this.noIndirect(user)) s.applyHp(user, -raw);
    } else if (recovery.amount > 0 && !this.healBlockedAt(user)) s.applyHp(user, recovery.amount);
    const selfDamage = this.damageCalc.calculateSelfDamage(move, me(), totalDealt);
    const recoil = { ...selfDamage, amount: this.recoilAfterAbility(user, selfDamage.amount, selfDamage.kind) };
    if (recoil.amount > 0) s.applyHp(user, -recoil.amount);

    // --- attacker items after the move ---
    if (gem && totalDealt > 0) s.consumeItem(user);
    // Natural Gift eats the berry, Fling throws the item - only when the move landed.
    if (itemMove && totalDealt > 0 && me().item) s.consumeItem(user);
    if (totalDealt > 0 && me().currentHp > 0) {
      const bell = shellBellHeal(this.heldView(user), totalDealt);
      if (bell > 0 && me().currentHp < me().maxHp) {
        s.applyHp(user, bell);
        s.patchSlot(user, { itemRevealed: true });
        itemLogs.push(L('battle.log.shellBell', { name: monRef(me()) }));
      }
      if (lifeOrb && !this.noIndirect(user) && !this.sheerForced(move, user)) {
        s.applyHp(user, -lifeOrbRecoil(me()));
        s.patchSlot(user, { itemRevealed: true });
        itemLogs.push(L('battle.log.lifeOrb', { name: monRef(me()) }));
      }
    }

    // --- one log line per target ---
    // A target knocked out by the hit still logs its 'hit' line here; the
    // faint itself is logged exactly once by BattleEngine.settleFaints.
    // Partial trapping moves hold a target they actually hurt.
    const bound = new Set<string>();
    if (isBindMove(id) && me().currentHp > 0) {
      for (const r of results) {
        const key = slotKey(r.slot);
        if (r.dealt > 0 && !r.sub && s.alive(r.slot) && s.bindTurns[key] === undefined && !s.isTrapped(r.slot)) {
          s.bind(r.slot, user, bindTurns(s.rng(), me().item === 'gripclaw'));
          bound.add(key);
        }
      }
    }
    const lines = results.map((r) => {
      const foe = s.monAt(r.slot)!;
      const critLine = r.crit ? L('battle.log.crit') : null;
      let line: LogLine;
      let volatile: LogLine | null | undefined;
      if (r.sub) {
        return joinLines(critLine, L('battle.log.subTakes', { name: monRef(foe) }));
      } else if (oozed && r.dealt > 0) {
        line = L('battle.log.ability.ooze', { name: monRef(me()), move: moveRef(move), target: monRef(foe) });
      } else if (recovery.kind === 'drain' && recovery.amount > 0) {
        line = L('battle.log.drain', {
          move: moveRef(move),
          name: monRef(foe),
          user: monRef(me()),
        });
      } else if (r.dealt > 0) {
        line = joinLines(
          L('battle.log.hit', { move: moveRef(move), name: monRef(foe) }),
          bound.has(slotKey(r.slot)) ? L('battle.log.bind.start', { name: monRef(foe) }) : null,
        ) as LogLine;
      } else if (r.statusMsg) {
        return joinLines(critLine, r.statusMsg);
      } else if ((volatile = this.volatileResultLine(move, user, r.slot)) !== undefined) {
        return volatile; // Encore, Taunt, Leech Seed, Yawn, Disable, Transform …
      } else if (forcesSwitch(move)) {
        return null; // Whirlwind / Roar: the drag-out below has its own line
      } else if (statLogs.length > 0) {
        line = statLogs.shift() as LogLine; // a pure stat move - lead with the first change
      } else {
        line = L('battle.log.noEffect', { move: moveRef(move) });
      }
      return joinLines(critLine, line, r.statusMsg);
    });
    let line = joinLines(...lines);

    const anyAlive = results.some((r) => s.alive(r.slot));
    if (recoil.kind === 'selfKo' && anyAlive) {
      line = L('battle.log.finalGambit', { name: monRef(me()) });
    } else if (recoil.kind === 'recoil' && recoil.amount > 0) {
      line = joinLines(
        line,
        me().currentHp <= 0
          ? L('battle.log.recoilCrash', { name: monRef(me()) })
          : L('battle.log.recoil', { name: monRef(me()) }),
      );
    }
    if (line) s.log.set(line);
    // A multi-target summary needs a beat to be read before faint messages replace it.
    if (results.length > 1) await this.presenter.wait(900);

    // Broken Substitutes vanish and the Pokémon behind them comes back into view.
    for (const r of results.filter((x) => x.sub === 'broke')) {
      await this.presenter.wait(750);
      await this.removeSubstitute(r.slot);
      s.log.set(L('battle.log.subGone', { name: monRef(s.monAt(r.slot)!) }));
      await this.presenter.wait(400);
    }

    const followUps = [...statLogs, ...itemLogs];
    for (const msg of followUps) {
      await this.presenter.wait(850);
      s.log.set(msg);
    }
    // Let the last follow-up be read before a faint message replaces it.
    if (followUps.length) await this.presenter.wait(850);
    // Rapid Spin (Gen 8): a successful hit clears every hazard from the
    // user's own side and shakes off a Leech Seed (its +1 Speed comes from
    // its dex secondary above).
    if (id === 'spitup' && s.stockpile[slotKey(user)]) {
      const end = this.releaseStockpile(user);
      if (end) {
        await this.presenter.wait(500);
        s.log.set(end);
        await this.presenter.wait(700);
      }
    }
    if ((isRampageMove(id) || isUproar(id)) && me().currentHp > 0) {
      const limit = prevChain && prevChain.move.showdownId === id && prevChain.limit ? prevChain.limit : rampageTurns(s.rng(), id);
      const turns = chainHits + 1;
      if (results.some((r) => r.dealt > 0) && turns < limit) {
        s.chain[slotKey(user)] = { move, hits: turns, locked: true, limit };
      } else if (!isUproar(id) && me().status.confusionTurns === 0) {
        // The rampage is over (or fizzled): the user is confused.
        s.patchSlot(user, { status: { ...me().status, confusionTurns: 2 + Math.floor(s.rng() * 4) } });
        s.log.set(L('battle.log.status.inflict.confusion', { name: monRef(me()) }));
        await this.presenter.wait(800);
      }
    }
    if (isChainMove(id) && me().currentHp > 0 && results.some((r) => r.dealt > 0)) {
      const hits = chainHits + 1;
      if (!locksUser(id) || hits < ROLLOUT_HITS) {
        s.chain[slotKey(user)] = { move, hits, locked: locksUser(id) };
      }
    }
    if (id === 'rapidspin' && results.some((r) => r.dealt > 0)) {
      s.releaseBind(user);
      const spunOff = s.seededBy(user);
      if (spunOff) s.clearLeechSeed(user);
      const clearedHazards = s.clearHazards(side);
      await this.presenter.wait(700);
      if (spunOff) {
        s.log.set(L('battle.log.leechSeed.spin', { name: monRef(me()) }));
        await this.presenter.wait(700);
      }
      if (clearedHazards) {
        s.log.set(L('battle.log.hazard.spin', { name: monRef(me()) }));
        await this.presenter.wait(800);
      }
    }
    // U-turn / Volt Switch (Gen 8): a hit - a Substitute taking the damage
    // counts - sends the user off the field for a chosen reserve. A miss, an
    // immunity or a blocked move leaves it where it is, and so does fainting.
    if (isPivotMove(move) && me().currentHp > 0 && results.some((r) => r.dealt > 0)) {
      s.pivotOuts.push(user);
    }
    // Parting Shot (Gen 7+ rule): the user switches out only when it lowered a stat.
    if (id === 'partingshot' && me().currentHp > 0 && hits.some((h, i) => JSON.stringify(s.monAt(h)?.boosts) !== boostsBefore[i])) {
      s.pivotOuts.push(user);
    }
    await this.runBerryChecks([...hits, user]);
    await this.checkDestinyBonds(user, results);
    if (forcesSwitch(move)) await this.dragOut(move, user, results);

    // Hyper Beam & co.: lock the user into a recharge turn (unless it just fainted).
    if (me().currentHp > 0) this.queueRecharge(user, move);
  }

  /** Bide: store damage for two turns, then hit the last attacker for twice the total. */
  private async performBide(move: Move, user: Slot, continuing: boolean): Promise<void> {
    const s = this.state;
    const key = slotKey(user);
    const me = s.monAt(user)!;
    if (!continuing || !s.bide[key]) s.bide[key] = { turns: 3, stored: 0, from: null };
    const st = s.bide[key];
    st.turns--;
    if (st.turns > 0) {
      s.chain[key] = { move, hits: 0, locked: true };
      this.presenter.moveSound(move);
      s.log.set(L(st.turns === 2 ? 'battle.log.bide.start' : 'battle.log.bide.storing', { name: monRef(me) }));
      await this.presenter.wait(800);
      return;
    }
    delete s.bide[key];
    s.log.set(L('battle.log.bide.unleash', { name: monRef(me) }));
    await this.presenter.wait(700);
    if (st.stored <= 0 || !st.from || !s.field().alive(st.from)) {
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
      return;
    }
    await this.performMove(move, user, st.from, false, true, 1, st.stored * 2);
  }

  /** Metronome / Sleep Talk call another move; Mimic copies the foe's last one. */
  private async performCallMove(move: Move, user: Slot, chosen: Slot | null, copyable: Move | null): Promise<void> {
    const s = this.state;
    const id = move.showdownId;
    const me = s.monAt(user)!;
    s.log.set(L('battle.log.usesMove', { name: monRef(me), move: moveRef(move) }));
    this.presenter.moveSound(move);
    await this.presenter.wait(650);
    const fail = async () => {
      s.log.set(L('battle.log.failed'));
      await this.presenter.wait(700);
    };
    if (id === 'mimic') {
      const foe = (chosen && chosen.side !== user.side ? chosen : livingFoes(user, s.field())[0]) ?? null;
      const last = foe ? s.lastMoves[slotKey(foe)] : undefined;
      const copied = canMimic(last) ? MOVE_LIBRARY.find((m) => m.showdownId === last) : undefined;
      if (!copied || !s.applyMimic(user, copied, MIMIC_PP)) return fail();
      s.log.set(L('battle.log.mimic', { name: monRef(me), move: moveRef(copied) }));
      await this.presenter.wait(800);
      return;
    }
    const foeOf = () => (chosen && chosen.side !== user.side ? chosen : livingFoes(user, s.field())[0]) ?? null;
    if (id === 'copycat' || id === 'mirrormove' || id === 'mefirst') {
      let target: Move | null = null;
      let boost = 1;
      if (id === 'copycat') {
        target = copyable && canCopycat(copyable.showdownId) ? copyable : null;
      } else if (id === 'mirrormove') {
        const foe = foeOf();
        const last = foe ? s.lastMoves[slotKey(foe)] : undefined;
        target = canMirror(last) ? (MOVE_LIBRARY.find((m) => m.showdownId === last) ?? null) : null;
      } else {
        const foe = foeOf();
        const key = foe ? slotKey(foe) : '';
        const planned = foe && !s.moved.has(key) ? s.chosenMoves[key] : undefined;
        target = planned && canMeFirst(planned.showdownId) ? planned : null;
        boost = ME_FIRST_BOOST;
      }
      if (!target) return fail();
      await this.performMove(target, user, chosen, false, true, boost);
      return;
    }
    let pick: Move | null;
    if (id === 'sleeptalk') {
      if (me.status.major !== 'slp') return fail();
      const others = s.movesFor(user.side, s.partyIdxAt(user)).filter((m) => m.showdownId !== 'sleeptalk');
      pick = pickSleepTalk(others, s.rng());
    } else {
      pick = pickMetronome(s.rng());
    }
    if (!pick) return fail();
    await this.performMove(pick, user, chosen, false, true);
  }

  /**
   * One target of a damaging / status move: damage, the defender's item
   * reactions, status infliction or thaw, and stat-stage changes. Log lines
   * for items and stats go into `ctx`.
   */
  protected resolveHit(move: Move, user: Slot, t: Slot, ctx: HitContext): HitResult {
    const s = this.state;
    const me = () => s.monAt(user)!;
    const defender = s.monAt(t)!;
    if (move.showdownId === 'painsplit') {
      const hp = painSplitHp(me(), defender);
      s.applyHp(user, hp.user - me().currentHp);
      s.applyHp(t, hp.target - defender.currentHp);
      return { dealt: 0, statusMsg: L('battle.log.painSplit'), lifeOrb: false, crit: false };
    }
    if (ctx.presentHeal) {
      // Present's lucky roll: the target is healed by ¼ of its max HP instead.
      if (defender.currentHp >= defender.maxHp) return { dealt: 0, statusMsg: L('battle.log.noEffect', { move: moveRef(move) }), lifeOrb: false, crit: false };
      s.applyHp(t, Math.max(1, Math.floor(defender.maxHp / 4)));
      return { dealt: 0, statusMsg: L('battle.log.present.heal', { name: monRef(defender) }), lifeOrb: false, crit: false };
    }
    const moveType = ctx.itemMove?.type ?? ctx.moveType;
    const grounded = this.pinnedDown(move, user, t);
    const eff = this.effectivenessFor(move, user, t, moveType, grounded);
    const om = offenseMods(this.heldView(user), move, eff);
    const dm = defenseMods(this.heldView(t), move, eff);
    // Critical hit roll (Gen 7/8 rates), per target, before the damage roll;
    // only damaging moves that aren't resisted into immunity roll at all.
    // Focus Energy adds 2 crit stages (Gen 6+), Scope Lens / Razor Claw 1 each.
    const damaging = !this.damageCalc.isStatusMove(move) && this.damageCalc.basePower(move) > 0;
    const critBonus = (s.focusEnergy.has(slotKey(user)) ? 2 : 0) + critItemBonus(this.heldView(user)) + this.abilityCritBonus(user);
    const crit = damaging && eff > 0 && !this.damageCalc.isFixedDamage(move) && !this.critBlocked(t) ? this.damageCalc.rollCrit(move, critBonus, s.rng) : false;
    const { am, adm, ignoreAtkStage, ignoreDefStage, scrappy } = this.abilityHitMods(move, user, t, eff, crit, moveType);
    // Drain and recoil scale with HP actually lost, so cap the roll at the
    // defender's current HP (overkilling a weak target costs less recoil).
    // Terrain power modifiers (Gen 8): Electric / Grassy Terrain boost a
    // grounded attacker's own-type moves (5325/4096), Grassy halves Earthquake
    // / Bulldoze / Magnitude and Misty halves Dragon moves against a grounded
    // defender (all exact 4096 fractions, like @pkmn/sim's chainModify). A
    // semi-invulnerable Pokémon (mid Fly / Dig / …) sits all of these out.
    const terrain = terrainPowerMult(
      s.terrain()?.kind ?? null,
      move,
      me(),
      defender,
      !!s.chargeOf(user)?.semiInvuln,
      !!s.chargeOf(t)?.semiInvuln,
    );
    // Knock Off (Gen 8): ×1.5 base power while the target still holds an item
    // that can be taken - also behind a Substitute, which only stops the
    // removal below, not the boost.
    const knockOff = isKnockOffMove(move) ? knockOffPowerMult(defender) : 1;
    const targetKey = slotKey(t);
    const hitBy = s.lastHitTaken[slotKey(user)];
    const conditional = conditionalPowerMult(move.showdownId, {
      userHasItem: !!me().item,
      targetMoved: s.moved.has(targetKey),
      allyFaintedLastTurn: s.faintTurn[user.side] === s.turnCount - 1,
      userHitByTarget: !!hitBy && slotKey(hitBy.from) === targetKey,
      targetDamagedThisTurn: !!s.lastHitTaken[targetKey],
      targetStatus: defender.status.major,
      userPositiveBoosts: Object.values(me().boosts).reduce((n, b) => n + Math.max(0, b), 0),
    });
    const raw = this.damageCalc.calculateDamage(me(), defender, move, {
      spread: ctx.spread,
      helpingHand: ctx.helped,
      powerMult: om.powerMult * am.powerMult * adm.powerMult * terrain * ctx.powerMult * knockOff * conditional * this.targetPowerMult(move, user, t),
      fixedDamage: ctx.fixedDamage,
      basePower: ctx.basePower,
      moveType,
      atkStatMult: om.atkStatMult * am.atkStatMult * adm.atkStatMult,
      defStatMult: dm.defStatMult * adm.defStatMult,
      finalMult: om.finalMult * dm.finalMult * adm.finalMult * am.finalMult,
      crit,
      weather: this.weatherNow(),
      stab: am.stab,
      ignoreAtkStage,
      ignoreDefStage,
      scrappy,
      screen: this.infiltrates(user) ? 1 : screenDamageMult(s.conditionsOf(t.side), move, s.isDoubles(), crit),
      groundsTarget: grounded,
      wonderRoom: s.fx.field.wonderRoom > 0,
    }, damageRoll(s.rng));
    // A Substitute takes the hit instead: no HP loss, items, status or stat drops on the target.
    if (this.behindSubstitute(move, user, t)) {
      const { absorbed, left } = hitSubstitute(s.substituteOf(t), raw);
      this.noteHitTaken(move, user, t, absorbed);
      if (absorbed > 0) {
        this.presenter.hitSound(eff);
        if (left > 0) s.setSubstitute(t, left); // a broken doll is removed after the log line
      }
      this.applyStatChanges(move, user, t, absorbed, ctx, false);
      return {
        dealt: absorbed,
        statusMsg: null,
        lifeOrb: om.lifeOrb,
        crit,
        sub: absorbed > 0 ? (left > 0 ? 'hit' : 'broke') : undefined,
      };
    }

    const sash = focusSashCap(this.heldView(t), raw);
    const endure = sash.used ? { damage: sash.damage, endured: false } : this.endureCap(t, sash.damage, move);
    const dealt = Math.min(endure.damage, defender.currentHp);
    this.noteHitTaken(move, user, t, dealt);
    if (dealt > 0) {
      s.applyHp(t, -dealt);
      this.presenter.hitSound(eff);
    }

    // --- defender items reacting to the hit ---
    if (dm.berry && dealt > 0) {
      s.consumeItem(t);
      ctx.itemLogs.push(
        L('battle.log.berryWeaken', { name: monRef(defender), berry: itemRef(dm.berry.id) }),
      );
    }
    if (sash.used) {
      s.consumeItem(t);
      ctx.itemLogs.push(L('battle.log.focusSash', { name: monRef(defender) }));
    }
    if (endure.endured) ctx.itemLogs.push(L('battle.log.fx.endure.hold', { name: monRef(defender) }));
    if (balloonPops(this.heldView(t), dealt) && s.monAt(t)!.item === 'airballoon') {
      s.consumeItem(t);
      ctx.itemLogs.push(L('battle.log.balloonPop', { name: monRef(defender) }));
    }
    const hurt = retaliation(me(), this.heldView(t), move, dealt);
    if (hurt) {
      if (!this.noIndirect(user)) s.applyHp(user, -hurt.damage);
      if (hurt.consumed) s.consumeItem(t);
      else s.patchSlot(t, { itemRevealed: true });
      ctx.itemLogs.push(hurt.message);
    }

    // --- status infliction / thaw on the target ---
    let statusMsg: LogLine | null = null;
    const now = s.monAt(t)!;
    if (now.currentHp > 0) {
      const cures = curedByHit(move.showdownId);
      if (cures && dealt > 0 && now.status.major === cures) {
        s.patchSlot(t, { status: { ...now.status, major: null } });
        statusMsg = L(cures === 'par' ? 'battle.log.status.paraCured' : 'battle.log.status.wokeUp', { name: monRef(now) });
      } else if (now.status.major === 'frz' && dealt > 0 && this.status.isFireMove(move)) {
        s.patchSlot(t, { status: { ...now.status, major: null } });
        statusMsg = L('battle.log.status.thawed', { name: monRef(now) });
      } else if (this.statusGuarded(user, t) && this.inflictsStatus(move)) {
        if (this.damageCalc.isStatusMove(move)) statusMsg = L('battle.log.fx.safeguard.block', { name: monRef(now) });
      } else {
        const inflicted = this.status.rollInfliction(move, now, dealt, s.rng, {
          terrain: s.terrain()?.kind ?? null,
          uproar: s.uproarActive(),
          targetSemiInvuln: !!s.chargeOf(t)?.semiInvuln,
          ...this.abilityStatusField(move, user, t),
        });
        if (inflicted) {
          s.patchSlot(t, { status: this.status.applyInfliction(now, inflicted, s.rng) });
          statusMsg = this.status.inflictionMessage(monRef(now), inflicted);
          this.afterStatusInflicted(user, t, inflicted, ctx.itemLogs); // Synchronize
        }
      }
    }

    // --- flinch secondary (Gen 8): volatile, only if the target hasn't moved yet ---
    if (dealt > 0 && !s.moved.has(slotKey(t))) {
      const flinchChance = this.flinchChanceFor(move, user, t);
      if (flinchChance > 0 && s.rng() * 100 < flinchChance) {
        s.flinches.add(slotKey(t));
        if (!statusMsg) statusMsg = L('battle.log.status.flinchApplied', { name: monRef(now) });
      }
    }

    // --- Fling: the thrown item's status / flinch lands on a target the hit left standing ---
    const flung = ctx.itemMove?.fling;
    if (flung && dealt > 0 && s.monAt(t)!.currentHp > 0) {
      const cur = s.monAt(t)!;
      const inflicted = flung.status ? this.status.flingInfliction(cur, flung.status) : null;
      if (inflicted) {
        s.patchSlot(t, { status: this.status.applyInfliction(cur, inflicted, s.rng) });
        statusMsg = this.status.inflictionMessage(monRef(cur), inflicted);
      } else if (flung.flinch && !s.moved.has(slotKey(t))) {
        s.flinches.add(slotKey(t));
        statusMsg ??= L('battle.log.status.flinchApplied', { name: monRef(cur) });
      }
    }

    // --- Knock Off (Gen 8): after a hit that connected (not into a
    // Substitute), the target's removable item is knocked away - but only if
    // the user is still conscious (Rocky Helmet / Jaboca Berry can KO it
    // first). A berry eaten by the hit leaves nothing to knock. The removal
    // is not a consumption (no Unburden / Recycle semantics are modelled).
    const hitMon = s.monAt(t)!;
    if (isKnockOffMove(move) && me().currentHp > 0 && hitMon.item && isRemovableItem(hitMon, hitMon, 'knockoff')) {
      s.patchSlot(t, { item: null, itemRevealed: true });
      s.clearChoiceLock(t); // a stale Choice lock must not outlive the item
      ctx.itemLogs.push(
        L('battle.log.item.knockedOff', {
          name: monRef(me()),
          target: monRef(hitMon),
          item: itemRef(hitMon.item),
        }),
      );
    }

    this.afterHitEffects(move, user, t, dealt, ctx); // Clear Smog, Thief / Covet, Focus Punch's focus
    this.applyStatChanges(move, user, t, dealt, ctx, true);
    return { dealt, statusMsg, lifeOrb: om.lifeOrb, crit };
  }

  /** A broken Substitute in `slot` fades away and the Pokémon behind it shows again. */
}
