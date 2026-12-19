import { Move } from '../../../models/move.model';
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
  abilityDefenseMods,
  abilityOffenseMods,
} from '../../ability-effects';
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
import { ENCORE_TURNS, canEncore } from '../../encore';
import { leechSeedImmune, tauntTurns, trapImmune } from '../../volatiles';
import { painSplitHp } from '../../pain-split';
import { isFutureMove } from '../../future-sight';
import { hitSubstitute } from '../../substitute';
import { moveSetsWeather } from '../../weather';
import { screenDamageMult } from '../../side-conditions';
import { terrainPowerMult } from '../../field-effects';
import { isItemSwapMove, isKnockOffMove, isRemovableItem, itemSwap, knockOffPowerMult } from '../../item-disruption';
import { damageRoll } from '../../../services/damage-calc.service';
import { chargeMessage } from '../battle-messages';
import { L, LogLine, abilityRef, itemRef, joinLines, monRef, moveRef } from '../../log-line';
import { SupportMoveResolver } from './support-moves';
import { HitContext, HitResult } from './resolver-base';


/** Plays out a single move: gates, animation, damage, items, status, stats and log lines. */
export class MoveResolver extends SupportMoveResolver {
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

    // Destiny Bond only lasts until its user moves again: any other move
    // takes it down. Using Destiny Bond again while the previous one is
    // still up fails (Gen 7+) — handled at the dispatch below.
    if (id !== 'destinybond') s.destinyBonds.delete(slotKey(user));

    // --- status gate: sleep / freeze / paralysis / confusion may stop the move ---
    const pre = this.status.resolvePreMove(attacker, s.rng);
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
    if (!pre.canAct) return;

    // --- flinch gate (Gen 8): a flinched Pokémon that hasn't moved yet can't act ---
    if (s.flinches.has(slotKey(user))) {
      s.flinches.delete(slotKey(user));
      s.log.set(L('battle.log.status.flinch', { name: monRef(attacker) }));
      await this.presenter.wait(950);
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

    // Whether the user already moved in a previous turn (for Fake Out's first-turn-only rule).
    const movedBeforeThisTurn = !!s.lastMoves[slotKey(user)];
    s.lastMoves[slotKey(user)] = id; // the move Encore would lock in

    // A Choice item locks its holder into the first move it uses - Struggle
    // ignores (and does not set) the Choice lock.
    const lockKey = s.streakKey(user);
    if (id !== 'struggle' && isChoiceItem(attacker) && !s.choiceLocks()[lockKey]) {
      s.choiceLocks.update((l) => ({ ...l, [lockKey]: id }));
    }

    // Any move other than a protection move resets the consecutive-use counter.
    const streakKey = s.streakKey(user);
    if (!PROTECT_MOVES.has(id)) s.protectStreak[streakKey] = 0;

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
    if (id === 'bellydrum') {
      await this.performBellyDrum(move, user);
      return;
    }
    if (id === 'curse') {
      await this.performCurse(move, user, chosen);
      return;
    }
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
      s.setCharge(user, { move, semiInvuln, target: chosen });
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
    let reactive: number | undefined;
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
      if (s.chargeOf(t)?.semiInvuln) {
        await this.presenter.wait(650);
        s.log.set(L('battle.log.notVisible', { name: monRef(tm) }));
        await this.presenter.wait(700);
        continue;
      }
      if (await this.blockedByProtection(move, user, t)) continue;
      // Encore fails on a Pokémon that hasn't moved yet, is already encored, or last used an un-encorable move.
      if (id === 'encore' && !canEncore(s.lastMoves[slotKey(t)], !!s.encores[slotKey(t)])) {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        continue;
      }
      // Taunt fails on a Pokémon that is taunted already (Gen 8).
      if (id === 'taunt' && s.tauntOf(t) > 0) {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        continue;
      }
      // Dream Eater only works on a sleeping target.
      if (id === 'dreameater' && tm.status.major !== 'slp') {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.noEffect', { move: moveRef(move) }));
        await this.presenter.wait(700);
        continue;
      }
      // Leech Seed: Grass types are immune; an already-seeded target lets it fail.
      if (id === 'leechseed' && (leechSeedImmune(tm.types) || s.seededBy(t))) {
        await this.presenter.wait(500);
        s.log.set(
          leechSeedImmune(tm.types)
            ? L('battle.log.noEffect', { move: moveRef(move) })
            : L('battle.log.failed'),
        );
        await this.presenter.wait(700);
        continue;
      }
      // Mean Look / Block: Ghost types are immune to trapping (Gen 6+), and a
      // target that is trapped already lets the move fail.
      if (
        (id === 'meanlook' || id === 'block') &&
        (trapImmune(tm.types) || s.isTrapped(t))
      ) {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        continue;
      }
      // Whirlwind / Roar fail when there's nobody left to drag in.
      if (this.damageCalc.isStatusMove(move) && forcesSwitch(move) && !s.bench(t.side, t.pos).length) {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        continue;
      }
      if (this.damageCalc.isStatusMove(move) && this.behindSubstitute(move, user, t)) {
        await this.presenter.wait(500);
        s.log.set(L('battle.log.failed'));
        await this.presenter.wait(700);
        continue;
      }
      if (defenseMods(tm, move, this.damageCalc.effectiveness(move, tm)).immune) {
        s.patchSlot(t, { itemRevealed: true });
        await this.presenter.wait(500);
        s.log.set(L('battle.log.airBalloonFloat', { name: monRef(tm) }));
        await this.presenter.wait(750);
        continue;
      }
      // Ability-granted immunity (Levitate, Volt Absorb …): the hit lands nowhere.
      const aim = abilityDefenseMods(tm, move, this.damageCalc.effectiveness(move, tm));
      if (aim.immune && tm.ability) {
        s.patchSlot(t, { abilityRevealed: true });
        await this.presenter.wait(500);
        if (aim.absorb) {
          s.applyHp(t, Math.max(1, Math.floor(tm.maxHp / 4)));
          s.log.set(
            L('battle.log.ability.absorb', {
              name: monRef(tm),
              ability: abilityRef(tm.ability),
              move: moveRef(move),
            }),
          );
        } else {
          s.log.set(
            L('battle.log.ability.immune', {
              name: monRef(tm),
              ability: abilityRef(tm.ability),
              move: moveRef(move),
            }),
          );
        }
        await this.presenter.wait(750);
        continue;
      }
      if (!this.damageCalc.rollHit(move, me(), tm, s.rng, s.weather()?.kind ?? null)) {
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

    await this.presenter.playMove(move, user, hits[0], phase);
    for (const t of hits.slice(1))
      await this.presenter.hitFlash(t, move);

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
      powerMult: chase ? 2 : 1,
      fixedDamage: reactive,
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
    const gem = offenseMods(me(), move, 1).gem;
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
    const hitCount = this.damageCalc.rollHitCount(move, s.rng);

    for (const t of hits) {
      let targetFainted = false;
      for (let hitIdx = 0; hitIdx < hitCount; hitIdx++) {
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

    const recovery = this.damageCalc.calculateRecovery(move, me(), totalDealt, s.weather()?.kind ?? null);
    if (recovery.amount > 0) s.applyHp(user, recovery.amount);
    const recoil = this.damageCalc.calculateSelfDamage(move, me(), totalDealt);
    if (recoil.amount > 0) s.applyHp(user, -recoil.amount);

    // --- attacker items after the move ---
    if (gem && totalDealt > 0) s.consumeItem(user);
    if (totalDealt > 0 && me().currentHp > 0) {
      const bell = shellBellHeal(me(), totalDealt);
      if (bell > 0 && me().currentHp < me().maxHp) {
        s.applyHp(user, bell);
        s.patchSlot(user, { itemRevealed: true });
        itemLogs.push(L('battle.log.shellBell', { name: monRef(me()) }));
      }
      if (lifeOrb) {
        s.applyHp(user, -lifeOrbRecoil(me()));
        s.patchSlot(user, { itemRevealed: true });
        itemLogs.push(L('battle.log.lifeOrb', { name: monRef(me()) }));
      }
    }

    // --- one log line per target ---
    // A target knocked out by the hit still logs its 'hit' line here; the
    // faint itself is logged exactly once by BattleEngine.settleFaints.
    const lines = results.map((r) => {
      const foe = s.monAt(r.slot)!;
      const critLine = r.crit ? L('battle.log.crit') : null;
      let line: LogLine;
      if (r.sub) {
        return joinLines(critLine, L('battle.log.subTakes', { name: monRef(foe) }));
      } else if (recovery.kind === 'drain' && recovery.amount > 0) {
        line = L('battle.log.drain', {
          move: moveRef(move),
          name: monRef(foe),
          user: monRef(me()),
        });
      } else if (r.dealt > 0) {
        line = L('battle.log.hit', { move: moveRef(move), name: monRef(foe) });
      } else if (r.statusMsg) {
        return joinLines(critLine, r.statusMsg);
      } else if (id === 'encore') {
        s.encores[slotKey(r.slot)] = { move: s.lastMoves[slotKey(r.slot)], turns: ENCORE_TURNS };
        return L('battle.log.encoreStart', { name: monRef(foe) });
      } else if (id === 'taunt') {
        // Gen 8: 3 turns, 4 when the target has no queued move left - it
        // already acted this turn, or its chosen action is a bag item
        // (the sim's `!queue.willMove(target)`) - and it has been on the
        // field since an earlier turn (a switch-in never gets the bump).
        const key = slotKey(r.slot);
        const since = s.fieldSince[key] ?? s.turnCount;
        const noQueuedMove = s.moved.has(key) || s.chosenActions[key] === 'other';
        s.startTaunt(r.slot, tauntTurns(noQueuedMove, since < s.turnCount));
        return L('battle.log.taunt.start', { name: monRef(foe) });
      } else if (id === 'leechseed') {
        s.leechSeed(r.slot, user);
        return L('battle.log.leechSeed.start', { name: monRef(foe) });
      } else if (id === 'meanlook' || id === 'block') {
        s.trap(r.slot, user);
        return L('battle.log.trap.start', { name: monRef(foe) });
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
    } else if (recoil.kind === 'recoil') {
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
    if (id === 'rapidspin' && results.some((r) => r.dealt > 0)) {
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
    await this.runBerryChecks([...hits, user]);
    await this.checkDestinyBonds(user, results);
    if (forcesSwitch(move)) await this.dragOut(move, user, results);

    // Hyper Beam & co.: lock the user into a recharge turn (unless it just fainted).
    if (me().currentHp > 0) this.queueRecharge(user, move);
  }

  /** Remember a foe's damaging hit for Counter / Mirror Coat / Metal Burst. */
  private noteHitTaken(move: Move, user: Slot, t: Slot, amount: number): void {
    if (amount <= 0 || user.side === t.side) return;
    const category = this.damageCalc.categoryOf(move);
    if (category === 'Status') return;
    this.state.lastHitTaken[slotKey(t)] = { category, amount, from: user };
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
    const eff = this.damageCalc.effectiveness(move, defender);
    const om = offenseMods(me(), move, eff);
    const am = abilityOffenseMods(me(), move, eff);
    const dm = defenseMods(defender, move, eff);
    const adm = abilityDefenseMods(defender, move, eff);
    // Critical hit roll (Gen 7/8 rates), per target, before the damage roll;
    // only damaging moves that aren't resisted into immunity roll at all.
    // Focus Energy adds 2 crit stages (Gen 6+), Scope Lens / Razor Claw 1 each.
    const damaging = !this.damageCalc.isStatusMove(move) && this.damageCalc.basePower(move) > 0;
    const critBonus = (s.focusEnergy.has(slotKey(user)) ? 2 : 0) + critItemBonus(me());
    const crit = damaging && eff > 0 && !this.damageCalc.isFixedDamage(move) ? this.damageCalc.rollCrit(move, critBonus, s.rng) : false;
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
      userHitByTarget: !!hitBy && slotKey(hitBy.from) === targetKey,
      targetDamagedThisTurn: !!s.lastHitTaken[targetKey],
      targetStatus: defender.status.major,
      userPositiveBoosts: Object.values(me().boosts).reduce((n, b) => n + Math.max(0, b), 0),
    });
    const raw = this.damageCalc.calculateDamage(me(), defender, move, {
      spread: ctx.spread,
      helpingHand: ctx.helped,
      powerMult: om.powerMult * am.powerMult * terrain * ctx.powerMult * knockOff * conditional,
      fixedDamage: ctx.fixedDamage,
      atkStatMult: om.atkStatMult * am.atkStatMult * adm.atkStatMult,
      defStatMult: dm.defStatMult * adm.defStatMult,
      finalMult: om.finalMult * dm.finalMult * adm.finalMult,
      crit,
      weather: s.weather()?.kind ?? null,
      screen: screenDamageMult(s.conditionsOf(t.side), move, s.isDoubles(), crit),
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

    const sash = focusSashCap(defender, raw);
    const dealt = Math.min(sash.damage, defender.currentHp);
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
    if (balloonPops(defender, dealt) && s.monAt(t)!.item === 'airballoon') {
      s.consumeItem(t);
      ctx.itemLogs.push(L('battle.log.balloonPop', { name: monRef(defender) }));
    }
    const hurt = retaliation(me(), defender, move, dealt);
    if (hurt) {
      s.applyHp(user, -hurt.damage);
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
      } else {
        const inflicted = this.status.rollInfliction(move, now, dealt, s.rng, {
          terrain: s.terrain()?.kind ?? null,
          targetSemiInvuln: !!s.chargeOf(t)?.semiInvuln,
        });
        if (inflicted) {
          s.patchSlot(t, { status: this.status.applyInfliction(now, inflicted, s.rng) });
          statusMsg = this.status.inflictionMessage(monRef(now), inflicted);
        }
      }
    }

    // --- flinch secondary (Gen 8): volatile, only if the target hasn't moved yet ---
    if (dealt > 0 && !s.moved.has(slotKey(t))) {
      const flinchChance = this.status.flinchChance(move);
      if (flinchChance > 0 && s.rng() * 100 < flinchChance) {
        s.flinches.add(slotKey(t));
        if (!statusMsg) statusMsg = L('battle.log.status.flinchApplied', { name: monRef(now) });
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

    this.applyStatChanges(move, user, t, dealt, ctx, true);
    return { dealt, statusMsg, lifeOrb: om.lifeOrb, crit };
  }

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

  /** A broken Substitute in `slot` fades away and the Pokémon behind it shows again. */
}
