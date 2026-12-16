import type { Slot, SlotPos } from '../battle/battle-format';
import type { LogLine } from '../battle/log-line';
import type { BattlePresenter } from '../battle/engine/presenter';
import type { Move } from '../models/move.model';
import {
  emptyTally,
  typeComboKey,
  typeName,
  type BattleKind,
  type BattleRecord,
  type BattleTally,
  type ChallengeKey,
  type MonTally,
  type MoveTally,
} from './battle-stats.model';

/** What the recorder reads from the battle (a `BattleState`, mirrored on a guest). */
export interface StatsBattleView {
  monAt(slot: Slot): { dexId: number; types: string[] } | null;
  /** The current log line (tells whose bag item was used on a bench Pokémon). */
  log(): LogLine | null;
}

/** Whose battle this is, fixed when it starts. */
export interface StatsContext {
  kind: BattleKind;
  team: { id: string; name: string } | null;
  challenge: ChallengeKey | null;
  /** Multi battles (coop, 2 vs 2): only this device's position counts; null = the whole player side. */
  myPos: SlotPos | null;
}

/**
 * Counts one battle from the presenter calls it shows: every send-out of one
 * of the player's Pokémon is a use of it and its type combination, every
 * move it uses a use of the move and its type, every damaging hit
 * (`hitSound`) on an opponent a hit for the attacker, its types and the move;
 * a recall is a switch; a bag item on the player's side a use of the item.
 * Works the same on the host (engine calls) and on a guest (replayed events,
 * already mirrored so this device's side is `player`).
 */
export class BattleStatsRecorder {
  private readonly tally: BattleTally = emptyTally();
  /** The attacker of the move being shown and its move. */
  private actor: { slot: Slot; move: Move } | null = null;
  /** The slot the current move last hit (its target or a spread target). */
  private target: Slot | null = null;

  constructor(
    private readonly view: StatsBattleView,
    readonly context: StatsContext,
  ) {}

  /** A Pokémon was sent out (lead, replacement or switch-in). */
  sendOut(slot: Slot): void {
    const mon = this.mine(slot);
    if (!mon) return;
    this.mon(mon).uses++;
    this.combo(mon).uses++;
  }

  /** A living Pokémon was called back (voluntary switch, Baton Pass, U-turn …). */
  recall(slot: Slot): void {
    const mon = this.mine(slot);
    if (!mon) return;
    this.mon(mon).switches++;
    this.combo(mon).switches++;
  }

  /** A move's animation: `user` uses `move` on `target`. */
  move(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): void {
    this.actor = { slot: user, move };
    this.target = target;
    if (phase === 'charge' || !this.mine(user)) return;
    this.moveEntry(this.tally.moves, move.showdownId).uses++;
    this.moveEntry(this.tally.moveTypes, typeName(move.type)).uses++;
  }

  /** A spread move's further target. */
  flash(slot: Slot): void {
    this.target = slot;
  }

  /** A hit that dealt damage (or hit a Substitute). */
  hit(): void {
    const a = this.actor;
    if (!a || !this.target || this.target.side === a.slot.side) return;
    const mon = this.mine(a.slot);
    if (!mon) return;
    this.mon(mon).hits++;
    this.combo(mon).hits++;
    this.moveEntry(this.tally.moves, a.move.showdownId).hits++;
    this.moveEntry(this.tally.moveTypes, typeName(a.move.type)).hits++;
  }

  /** A trainer used a bag item on `slot` (null = a bench Pokémon). */
  item(itemId: string, slot: Slot | null): void {
    const own = slot ? this.ownsPos(slot) : this.logKey() === 'battle.log.bag.useSelf';
    if (own) this.tally.items[itemId] = (this.tally.items[itemId] ?? 0) + 1;
  }

  /** The finished battle's record. */
  result(won: boolean): BattleRecord {
    const { kind, team, challenge } = this.context;
    return { kind, won, team, challenge, tally: structuredClone(this.tally) };
  }

  private ownsPos(slot: Slot): boolean {
    return slot.side === 'player' && (this.context.myPos === null || slot.pos === this.context.myPos);
  }

  private mine(slot: Slot): { dexId: number; types: string[] } | null {
    return this.ownsPos(slot) ? this.view.monAt(slot) : null;
  }

  private mon(mon: { dexId: number }): MonTally {
    return (this.tally.mons[String(mon.dexId)] ??= { uses: 0, hits: 0, switches: 0 });
  }

  private combo(mon: { types: string[] }): MonTally {
    return (this.tally.combos[typeComboKey(mon.types)] ??= { uses: 0, hits: 0, switches: 0 });
  }

  private moveEntry(map: Record<string, MoveTally>, key: string): MoveTally {
    return (map[key] ??= { uses: 0, hits: 0 });
  }

  private logKey(): string | null {
    let line = this.view.log();
    while (line && 'join' in line) line = line.join[0] ?? null;
    return line?.key ?? null;
  }
}

/**
 * A presenter that passes every call on to `inner` and feeds the running
 * {@link BattleStatsRecorder}, if any. The battle page keeps one for its
 * screen; each battle starts a new recorder (`begin`) and hands its record
 * over once (`end`).
 */
export class StatsRecordingPresenter implements BattlePresenter {
  private recorder: BattleStatsRecorder | null = null;

  constructor(
    private readonly inner: BattlePresenter,
    private readonly view: StatsBattleView,
  ) {}

  /** Starts counting a new battle; null = this battle is not counted (debug, spectator). */
  begin(context: StatsContext | null): void {
    this.recorder = context ? new BattleStatsRecorder(this.view, context) : null;
  }

  /** The battle is decided: its record, once (null when nothing was counted). */
  end(won: boolean): BattleRecord | null {
    const r = this.recorder?.result(won) ?? null;
    this.recorder = null;
    return r;
  }

  wait(ms: number): Promise<void> {
    return this.inner.wait(ms);
  }
  moveSound(move: Move): void {
    this.inner.moveSound(move);
  }
  hitSound(effectiveness: number): void {
    this.recorder?.hit();
    this.inner.hitSound(effectiveness);
  }
  cry(dexId: number, faint?: boolean): void {
    this.inner.cry(dexId, faint);
  }
  stopMusic(): void {
    this.inner.stopMusic();
  }
  playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void> {
    this.recorder?.move(move, user, target, phase);
    return this.inner.playMove(move, user, target, phase);
  }
  hitFlash(slot: Slot, move: Move): Promise<void> {
    this.recorder?.flash(slot);
    return this.inner.hitFlash(slot, move);
  }
  dodge(slot: Slot): Promise<void> {
    return this.inner.dodge(slot);
  }
  blownAway(slot: Slot): Promise<void> {
    return this.inner.blownAway(slot);
  }
  protect(move: Move, user: Slot, foe: Slot): Promise<void> {
    return this.inner.protect(move, user, foe);
  }
  guard(move: Move, slots: Slot[]): Promise<void> {
    return this.inner.guard(move, slots);
  }
  blocked(slot: Slot): Promise<void> {
    return this.inner.blocked(slot);
  }
  useItem(itemId: string, slot: Slot | null): Promise<void> {
    this.recorder?.item(itemId, slot);
    return this.inner.useItem(itemId, slot);
  }
  substitute(slot: Slot, swap: () => void): Promise<void> {
    return this.inner.substitute(slot, swap);
  }
  substituteFade(slot: Slot, swap: () => void): Promise<void> {
    return this.inner.substituteFade(slot, swap);
  }
  hide(slots: Slot[]): void {
    this.inner.hide(slots);
  }
  prepareSendOut(slot: Slot): Promise<void> {
    return this.inner.prepareSendOut(slot);
  }
  sendOut(slot: Slot): Promise<void> {
    this.recorder?.sendOut(slot);
    return this.inner.sendOut(slot);
  }
  recall(slot: Slot): Promise<void> {
    this.recorder?.recall(slot);
    return this.inner.recall(slot);
  }
  faint(slot: Slot): Promise<void> {
    return this.inner.faint(slot);
  }
}
