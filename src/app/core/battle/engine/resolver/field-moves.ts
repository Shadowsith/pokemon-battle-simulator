import { Move } from '../../../models/move.model';
import { BattlePokemon, Boosts } from '../../../models/pokemon.model';
import { Side, Slot, positions, slotKey } from '../../battle-format';
import { MOVE_DEX } from '../../move-dex';
import { L, LogLine, monRef, moveRef } from '../../log-line';
import {
  FIELD_MOVE_TURNS,
  GRAVITY_BANNED,
  SideTimer,
  TELEKINESIS_TURNS,
  floating,
  forcedGrounded,
  healBlocked,
  isHealingMove,
  itemView,
  itemsSuppressed,
  sideShielded,
} from '../field-move-effects';
import { HitContext } from './resolver-base';
import { StatMoveResolver } from './stat-moves';

/** Side timers set by a self move. */
const SIDE_TIMERS: Record<string, SideTimer> = { mist: 'mist', safeguard: 'safeguard', luckychant: 'luckychant' };

/** Self moves played as a whole by {@link FieldMoveResolver}. */
const FIELD_SELF_MOVES = new Set([
  'mist',
  'safeguard',
  'luckychant',
  'gravity',
  'wonderroom',
  'magicroom',
  'aquaring',
  'ingrain',
  'magnetrise',
  'magiccoat',
]);

/** Moves Gravity pulls out of the sky mid-move. */
const AIRBORNE_CHARGES = new Set(['fly', 'bounce', 'skydrop']);

function teamLine(side: Side): LogLine {
  return L(side === 'player' ? 'battle.log.teamPlayer' : 'battle.log.teamOpponent');
}

/**
 * Field, side and per-Pokémon timer moves (Gen 8 rules,
 * `docs/exotic-moves.md`): Mist, Safeguard, Lucky Chant, Gravity, Wonder
 * Room, Magic Room, Aqua Ring, Ingrain, Magnet Rise, Magic Coat on the user's
 * side; Telekinesis, Heal Block and Embargo on a target. Also the checks
 * they leave for every other move (Gravity's ban, Heal Block, Mist,
 * Safeguard, Lucky Chant, floating, Magic Coat's bounce, Feint lifting
 * protection). The timers and their end lines are in field-move-effects.ts.
 */
export abstract class FieldMoveResolver extends StatMoveResolver {
  /** Plays a move (the move resolver's entry point) - Magic Coat sends one back with it. */
  abstract performMove(
    move: Move,
    user: Slot,
    chosen: Slot | null,
    chase?: boolean,
    called?: boolean,
    powerBoost?: number,
    fixedOverride?: number,
  ): Promise<void>;

  protected override async performExoticMove(move: Move, user: Slot): Promise<boolean> {
    if (!FIELD_SELF_MOVES.has(move.showdownId)) return super.performExoticMove(move, user);
    return this.playWholeMove(move, user, () => this.fieldEffect(move.showdownId, user));
  }

  /** What one of the {@link FIELD_SELF_MOVES} does; null when it fails. */
  private fieldEffect(id: string, user: Slot): LogLine[] | null {
    const s = this.state;
    const me = s.monAt(user)!;
    const key = slotKey(user);
    const timer = SIDE_TIMERS[id];
    if (timer) {
      if (sideShielded(s, user.side, timer)) return null;
      s.fx.side[user.side][timer] = FIELD_MOVE_TURNS;
      return [L(`battle.log.fx.${timer}.start`, { team: teamLine(user.side) })];
    }
    switch (id) {
      case 'gravity':
        if (s.fx.field.gravity > 0) return null;
        s.fx.field.gravity = FIELD_MOVE_TURNS;
        return [L('battle.log.fx.gravity.start'), ...this.pullDown()];
      case 'wonderroom':
      case 'magicroom': {
        // Using the room again while it stands ends it (like Trick Room).
        const room = id === 'wonderroom' ? 'wonderRoom' : 'magicRoom';
        const ends = s.fx.field[room] > 0;
        s.fx.field[room] = ends ? 0 : FIELD_MOVE_TURNS;
        return [L(`battle.log.fx.${room}.${ends ? 'end' : 'start'}`)];
      }
      case 'aquaring':
      case 'ingrain': {
        const set = id === 'aquaring' ? s.fx.aquaRing : s.fx.ingrained;
        if (set.has(key)) return null;
        set.add(key);
        if (id === 'ingrain') {
          delete s.fx.magnetRise[key];
          delete s.fx.telekinesis[key];
        }
        return [L(id === 'aquaring' ? 'battle.log.fx.aquaRing.start' : 'battle.log.fx.ingrain.start', { name: monRef(me) })];
      }
      case 'magnetrise':
        if ((s.fx.magnetRise[key] ?? 0) > 0 || forcedGrounded(s, user)) return null;
        s.fx.magnetRise[key] = FIELD_MOVE_TURNS;
        return [L('battle.log.fx.magnetRise.start', { name: monRef(me) })];
      case 'magiccoat':
        s.fx.magicCoat.add(key);
        return [L('battle.log.fx.magicCoat.start', { name: monRef(me) })];
      default:
        return null;
    }
  }

  /** Gravity sets in: Pokémon mid Fly / Bounce / Sky Drop fall down, Magnet Rise and Telekinesis end. */
  private pullDown(): LogLine[] {
    const s = this.state;
    const lines: LogLine[] = [];
    for (const pos of positions(s.format())) {
      for (const side of ['player', 'opponent'] as const) {
        const slot: Slot = { side, pos };
        const mon = s.monAt(slot);
        if (!mon || mon.currentHp <= 0) continue;
        const key = slotKey(slot);
        const charge = s.chargeOf(slot);
        const airborne = !!charge && AIRBORNE_CHARGES.has(charge.move.showdownId);
        if (airborne) s.setCharge(slot, null);
        const carried = s.fx.skyDropped[key] !== undefined;
        delete s.fx.skyDropped[key];
        const lifted = (s.fx.magnetRise[key] ?? 0) > 0 || (s.fx.telekinesis[key] ?? 0) > 0;
        delete s.fx.magnetRise[key];
        delete s.fx.telekinesis[key];
        if (airborne || carried || lifted) lines.push(L('battle.log.fx.gravity.fall', { name: monRef(mon) }));
      }
    }
    return lines;
  }

  protected override async userGateStops(move: Move, user: Slot, called: boolean): Promise<boolean> {
    const s = this.state;
    const me = s.monAt(user)!;
    const id = move.showdownId;
    const banned =
      (s.fx.field.gravity > 0 && GRAVITY_BANNED.has(id) && 'battle.log.fx.gravity.blocked') ||
      (healBlocked(s, user) && isHealingMove(id) && 'battle.log.fx.healBlock.blocked');
    if (banned) {
      s.log.set(L(banned, { name: monRef(me), move: moveRef(move) }));
      await this.presenter.wait(950);
      return true;
    }
    return super.userGateStops(move, user, called);
  }

  protected override async targetGateFails(move: Move, user: Slot, t: Slot): Promise<boolean> {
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
    // Magic Coat: a reflectable status move aimed at the coated Pokémon goes back to its user.
    if (
      t.side !== user.side &&
      s.fx.magicCoat.has(key) &&
      !s.fx.bouncing &&
      MOVE_DEX.moves.get(id)?.flags?.reflectable
    ) {
      await this.presenter.wait(400);
      s.log.set(L('battle.log.fx.magicCoat.bounce', { name: monRef(tm), move: moveRef(move) }));
      await this.presenter.wait(800);
      s.fx.bouncing = true;
      try {
        await this.performMove(move, t, user, false, true);
      } finally {
        s.fx.bouncing = false;
      }
      return true;
    }
    // Magnet Rise / Telekinesis: Ground attacks miss a floating Pokémon (Thousand Arrows hits and grounds it).
    const type = this.battleType(move, user) ?? move.type;
    if (type === 'Ground' && !this.damageCalc.isStatusMove(move) && id !== 'thousandarrows' && floating(s, t)) {
      return failWith(L('battle.log.fx.levitating', { name: monRef(tm) }));
    }
    // Safeguard keeps Yawn off the shielded side.
    if (id === 'yawn' && t.side !== user.side && sideShielded(s, t.side, 'safeguard')) {
      return failWith(L('battle.log.fx.safeguard.block', { name: monRef(tm) }));
    }
    // Ingrain roots the Pokémon: Roar / Whirlwind can't blow it away.
    if (id === 'roar' || id === 'whirlwind') {
      if (s.fx.ingrained.has(key)) return failWith(L('battle.log.failed'));
    }
    if (id === 'telekinesis' && ((s.fx.telekinesis[key] ?? 0) > 0 || forcedGrounded(s, t))) {
      return failWith(L('battle.log.failed'));
    }
    if (id === 'healblock' && healBlocked(s, t)) return failWith(L('battle.log.failed'));
    if (id === 'embargo' && (s.fx.embargo[key] ?? 0) > 0) return failWith(L('battle.log.failed'));
    return super.targetGateFails(move, user, t);
  }

  protected override volatileResultLine(move: Move, user: Slot, t: Slot): LogLine | null | undefined {
    const s = this.state;
    const key = slotKey(t);
    const name = monRef(s.monAt(t)!);
    switch (move.showdownId) {
      case 'telekinesis':
        s.fx.telekinesis[key] = TELEKINESIS_TURNS;
        return L('battle.log.fx.telekinesis.start', { name });
      case 'healblock':
        s.fx.healBlock[key] = FIELD_MOVE_TURNS;
        return L('battle.log.fx.healBlock.start', { name });
      case 'embargo':
        s.fx.embargo[key] = FIELD_MOVE_TURNS;
        return L('battle.log.fx.embargo.start', { name });
      default:
        return super.volatileResultLine(move, user, t);
    }
  }

  /**
   * Feint / Hyperspace Hole / Hyperspace Fury (`breaksProtect`): the target's
   * Protect and its side's Wide / Quick Guard are lifted, and the move hits.
   */
  protected override async blockedByProtection(move: Move, user: Slot, t: Slot): Promise<boolean> {
    const s = this.state;
    if (!MOVE_DEX.moves.get(move.showdownId)?.breaksProtect || t.side === user.side) {
      return super.blockedByProtection(move, user, t);
    }
    const guard = s.sideGuards[t.side];
    const lifted = s.protectedSlots.delete(slotKey(t)) || guard.wide || guard.quick;
    guard.wide = false;
    guard.quick = false;
    if (lifted) {
      s.log.set(L('battle.log.fx.feint', { name: monRef(s.monAt(t)!) }));
      await this.presenter.wait(700);
    }
    return false;
  }

  /** Mist: stat drops a foe causes on the shielded side do not happen. */
  protected override guardTargetChanges(
    user: Slot,
    t: Slot,
    changes: Partial<Boosts>,
    ctx: HitContext,
  ): Partial<Boosts> {
    if (user.side === t.side || !sideShielded(this.state, t.side, 'mist')) return changes;
    const kept: Partial<Boosts> = {};
    let blocked = false;
    for (const [k, v] of Object.entries(changes) as [keyof Boosts, number][]) {
      if (v < 0) blocked = true;
      else kept[k] = v;
    }
    if (blocked) ctx.statLogs.push(L('battle.log.fx.mist.block', { name: monRef(this.state.monAt(t)!) }));
    return kept;
  }

  /** Whirlwind / Roar / Dragon Tail leave a rooted (Ingrain) Pokémon where it is. */
  protected override async dragOut(
    move: Move,
    user: Slot,
    results: { slot: Slot; dealt: number; sub?: 'hit' | 'broke' }[],
  ): Promise<void> {
    await super.dragOut(move, user, results.filter((r) => !this.state.fx.ingrained.has(slotKey(r.slot))));
  }

  /** Magic Room / Embargo: a suppressed item does not fire. */
  override async runBerryChecks(slots: Slot[]): Promise<void> {
    await super.runBerryChecks(slots.filter((slot) => !itemsSuppressed(this.state, slot)));
  }

  // --- questions the hit itself asks (move-resolver.ts) ---

  /** Lucky Chant on the target's side: no critical hits. */
  protected critBlocked(t: Slot): boolean {
    return sideShielded(this.state, t.side, 'luckychant');
  }

  /** Safeguard on the target's side keeps a foe's status off it. */
  protected statusGuarded(user: Slot, t: Slot): boolean {
    return user.side !== t.side && sideShielded(this.state, t.side, 'safeguard');
  }

  /** `move` inflicts a major status or confusion (what Safeguard keeps off). */
  protected inflictsStatus(move: Move): boolean {
    const md = MOVE_DEX.moves.get(move.showdownId);
    if (!md) return false;
    const secs = md.secondaries ?? (md.secondary ? [md.secondary] : []);
    return !!md.status || md.volatileStatus === 'confusion' || secs.some((x) => !!x.status || x.volatileStatus === 'confusion');
  }

  /** A Ground move reaches `t` despite Levitate / Air Balloon (Gravity, Smack Down, Ingrain, Thousand Arrows). */
  protected pinnedDown(move: Move, user: Slot, t: Slot): boolean {
    if ((this.battleType(move, user) ?? move.type) !== 'Ground' || this.damageCalc.isStatusMove(move)) return false;
    return move.showdownId === 'thousandarrows' || forcedGrounded(this.state, t);
  }

  /** The hit skips its accuracy roll: Telekinesis on the target (not OHKO moves). */
  protected alwaysHits(move: Move, _user: Slot, t: Slot): boolean {
    return (this.state.fx.telekinesis[slotKey(t)] ?? 0) > 0 && !MOVE_DEX.moves.get(move.showdownId)?.ohko;
  }

  /** The Pokémon in `slot` as item rules see it: no item under Magic Room / Embargo. */
  protected heldView(slot: Slot): BattlePokemon {
    return itemView(this.state, slot);
  }

  /** Gravity is on the field (accuracy ×5/3). */
  protected gravityOn(): boolean {
    return this.state.fx.field.gravity > 0;
  }

  /** Heal Block on the Pokémon in `slot` (drain moves restore nothing). */
  protected healBlockedAt(slot: Slot): boolean {
    return healBlocked(this.state, slot);
  }
}
