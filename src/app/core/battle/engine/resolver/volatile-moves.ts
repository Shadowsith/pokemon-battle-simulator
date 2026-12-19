import { Move } from '../../../models/move.model';
import { Slot, forcesSwitch, slotKey } from '../../battle-format';
import { ENCORE_TURNS, canEncore } from '../../encore';
import { leechSeedImmune, tauntTurns, trapImmune } from '../../volatiles';
import {
  DISABLE_TURNS,
  YAWN_TICKS,
  applyTransform,
  attractFails,
  canDisable,
  isTransformed,
} from '../move-effects';
import { terrainBlocksStatus } from '../../field-effects';
import { L, LogLine, joinLines, monRef, moveRef } from '../../log-line';
import { statChangeMessage } from '../battle-messages';
import { MOVE_LIBRARY } from '../../../models/move.model';
import { DisplacementMoveResolver } from './displacement-moves';

/**
 * Moves that put a volatile on their target (Gen 8 rules): Encore, Taunt,
 * Leech Seed, Mean Look / Block, Yawn, Disable, Attract, Torment, Nightmare,
 * Transform and Parting Shot's drop - their per-target fail checks and the line they leave once
 * they land - plus the user-side gates that stop a move before it starts
 * (Disable, Attract, Focus Punch, Snore). Split out of move-resolver.ts.
 */
export class VolatileMoveResolver extends DisplacementMoveResolver {
  /**
   * Checks on the user before `move` starts. Returns true (after its log
   * line) when the move does not happen: a disabled move, infatuation
   * (50 %), a Focus Punch whose user was hit this turn, Snore while awake.
   */
  protected async userGateStops(move: Move, user: Slot, called: boolean): Promise<boolean> {
    const s = this.state;
    const key = slotKey(user);
    const me = s.monAt(user)!;
    const id = move.showdownId;
    const stop = async (line: LogLine) => {
      s.log.set(line);
      await this.presenter.wait(950);
      return true;
    };
    if (!called && s.fx.disabled[key]?.move === id) {
      return stop(L('battle.log.fx.disable.blocked', { name: monRef(me), move: moveRef(move) }));
    }
    const lover = s.fx.attractedBy[key];
    if (lover) {
      const partner = s.teamOf(lover.side)[lover.partyIdx];
      if (partner && s.activeOf(lover.side).includes(lover.partyIdx)) {
        s.log.set(L('battle.log.fx.attract.inLove', { name: monRef(me), target: monRef(partner) }));
        await this.presenter.wait(850);
        if (s.rng() < 0.5) return stop(L('battle.log.fx.attract.immobilized', { name: monRef(me) }));
      } else {
        delete s.fx.attractedBy[key];
      }
    }
    if (id === 'focuspunch' && s.fx.hurtThisTurn.has(key)) {
      return stop(L('battle.log.fx.focusPunch.lost', { name: monRef(me) }));
    }
    if (id === 'snore' && me.status.major !== 'slp') {
      s.log.set(L('battle.log.usesMove', { name: monRef(me), move: moveRef(move) }));
      await this.presenter.wait(650);
      return stop(L('battle.log.failed'));
    }
    return false;
  }

  /**
   * Per-target fail checks of the volatile moves and of moves with their
   * own condition (Dream Eater, Whirlwind / Roar): true (after the line)
   * when `move` fails on `t`.
   */
  protected async targetGateFails(move: Move, user: Slot, t: Slot): Promise<boolean> {
    const s = this.state;
    const id = move.showdownId;
    const key = slotKey(t);
    const tm = s.monAt(t)!;
    const failWith = async (line: LogLine) => {
      await this.presenter.wait(500);
      s.log.set(line);
      await this.presenter.wait(700);
      return true;
    };
    const failed = () => failWith(L('battle.log.failed'));
    // Encore fails on a Pokémon that hasn't moved yet, is already encored, or last used an un-encorable move.
    if (id === 'encore' && !canEncore(s.lastMoves[key], !!s.encores[key])) return failed();
    // Taunt fails on a Pokémon that is taunted already (Gen 8).
    if (id === 'taunt' && s.tauntOf(t) > 0) return failed();
    // Dream Eater and Nightmare only work on a sleeping target.
    if (id === 'dreameater' && tm.status.major !== 'slp') {
      return failWith(L('battle.log.noEffect', { move: moveRef(move) }));
    }
    if (id === 'nightmare' && (tm.status.major !== 'slp' || s.fx.nightmare.has(key))) return failed();
    // Leech Seed: Grass types are immune; an already-seeded target lets it fail.
    if (id === 'leechseed' && (leechSeedImmune(tm.types) || s.seededBy(t))) {
      return failWith(leechSeedImmune(tm.types) ? L('battle.log.noEffect', { move: moveRef(move) }) : L('battle.log.failed'));
    }
    // Mean Look / Block: Ghost types are immune to trapping (Gen 6+), and a
    // target that is trapped already lets the move fail.
    if ((id === 'meanlook' || id === 'block') && (trapImmune(tm.types) || s.isTrapped(t))) return failed();
    // Whirlwind / Roar fail when there's nobody left to drag in.
    if (this.damageCalc.isStatusMove(move) && forcesSwitch(move) && !s.bench(t.side, t.pos).length) return failed();
    // Yawn: fails on a Pokémon with a major status, one already drowsy, and
    // one the terrain keeps awake (Electric / Misty Terrain).
    if (
      id === 'yawn' &&
      (!!tm.status.major ||
        s.fx.yawn[key] !== undefined ||
        terrainBlocksStatus(s.terrain()?.kind ?? null, tm, 'slp', !!s.chargeOf(t)?.semiInvuln))
    ) {
      return failed();
    }
    if (id === 'disable' && (!canDisable(s.lastMoves[key]) || !!s.fx.disabled[key])) return failed();
    if (id === 'torment' && s.fx.tormented.has(key)) return failed();
    if (id === 'attract' && (attractFails(s.monAt(user)!, tm) || !!s.fx.attractedBy[key])) {
      return failWith(L('battle.log.noEffect', { move: moveRef(move) }));
    }
    // Transform fails on a transformed target or user (Gen 5+) and on a
    // target behind a Substitute (the generic status-move check above).
    if (id === 'transform' && (isTransformed(tm) || isTransformed(s.monAt(user)!))) return failed();
    return false;
  }

  /**
   * The line a landed volatile move leaves on `t` (applying its effect), or
   * undefined when `move` is not one of them.
   */
  protected volatileResultLine(move: Move, user: Slot, t: Slot): LogLine | null | undefined {
    const s = this.state;
    const key = slotKey(t);
    const foe = s.monAt(t)!;
    switch (move.showdownId) {
      case 'encore':
        s.encores[key] = { move: s.lastMoves[key], turns: ENCORE_TURNS };
        return L('battle.log.encoreStart', { name: monRef(foe) });
      case 'taunt': {
        // Gen 8: 3 turns, 4 when the target has no queued move left - it
        // already acted this turn, or its chosen action is a bag item
        // (the sim's `!queue.willMove(target)`) - and it has been on the
        // field since an earlier turn (a switch-in never gets the bump).
        const since = s.fieldSince[key] ?? s.turnCount;
        const noQueuedMove = s.moved.has(key) || s.chosenActions[key] === 'other';
        s.startTaunt(t, tauntTurns(noQueuedMove, since < s.turnCount));
        return L('battle.log.taunt.start', { name: monRef(foe) });
      }
      case 'leechseed':
        s.leechSeed(t, user);
        return L('battle.log.leechSeed.start', { name: monRef(foe) });
      case 'meanlook':
      case 'block':
        s.trap(t, user);
        return L('battle.log.trap.start', { name: monRef(foe) });
      case 'yawn':
        s.fx.yawn[key] = YAWN_TICKS;
        return L('battle.log.fx.yawn.start', { name: monRef(foe) });
      case 'disable': {
        const last = s.lastMoves[key];
        s.fx.disabled[key] = { move: last, turns: DISABLE_TURNS };
        const disabled = MOVE_LIBRARY.find((m) => m.showdownId === last);
        return L('battle.log.fx.disable.start', { name: monRef(foe), move: disabled ? moveRef(disabled) : last });
      }
      case 'torment':
        s.fx.tormented.add(key);
        return L('battle.log.fx.torment.start', { name: monRef(foe) });
      case 'attract':
        s.fx.attractedBy[key] = { side: user.side, partyIdx: s.partyIdxAt(user) };
        return L('battle.log.fx.attract.start', { name: monRef(foe) });
      case 'nightmare':
        s.fx.nightmare.add(key);
        return L('battle.log.fx.nightmare.start', { name: monRef(foe) });
      case 'transform':
        return applyTransform(s, user, t);
      case 'partingshot': {
        // Parting Shot's drop lives in its onHit, not in the dex boosts.
        const res = this.statChange.apply(foe.boosts, { atk: -1, spa: -1 }, foe.ability);
        s.patchSlot(t, { boosts: res.boosts });
        return joinLines(...res.changes.map((ch) => statChangeMessage(monRef(foe), ch)));
      }
      default:
        return undefined;
    }
  }
}
