import { Move } from '../../models/move.model';
import { Slot } from '../battle-format';
import { BattleState } from './battle-state';
import { ViewTracker } from './battle-view';
import { BattleEvent, PresenterCall, refOf } from './events';
import { BattlePresenter } from './presenter';

/**
 * Shows the battle to guests: every presenter call becomes a
 * {@link BattleEvent} with the view fields that changed since the previous
 * one, handed to `emit` (the session sends it). It never waits, so on its own
 * (a dedicated server) the engine runs at full speed; on the host it rides
 * along with the screen's presenter in a {@link FanOutPresenter}.
 */
export class BroadcastPresenter implements BattlePresenter {
  private lastSeq = 0;
  private readonly tracker: ViewTracker;

  constructor(
    private readonly state: BattleState,
    private readonly emit: (event: BattleEvent) => void,
  ) {
    this.tracker = new ViewTracker(state);
  }

  /** The sequence number of the last event sent. */
  get seq(): number {
    return this.lastSeq;
  }

  /** Send what changed without a call (the battle's end, a forfeit). */
  flush(): void {
    const patch = this.tracker.diff();
    if (patch) this.emit({ seq: ++this.lastSeq, call: null, patch });
  }

  /**
   * The last event once everything is sent: a question to the guest carries
   * this as `afterSeq`, so its screen also shows changes made after the last
   * presenter call (end-of-turn HP, items) before it decides.
   */
  settledSeq(): number {
    this.flush();
    return this.lastSeq;
  }

  /**
   * Begin a call whose state change lands mid-animation: the returned
   * function is called right after that change and sends the event with it.
   */
  open(call: PresenterCall): () => void {
    const patch = this.tracker.diff();
    return () => this.emit({ seq: ++this.lastSeq, call, patch, swap: this.tracker.diff() });
  }

  private send(call: PresenterCall): void {
    this.emit({ seq: ++this.lastSeq, call, patch: this.tracker.diff() });
  }

  /**
   * A call that names `move` of `user` is about to go on the wire: the move
   * is revealed from that moment (the one central hook — the wire only ever
   * names a move when its holder uses it).
   */
  private reveal(user: Slot, move: Move): void {
    this.state.revealMove(user, move.showdownId);
  }

  async wait(ms: number): Promise<void> {
    this.send({ m: 'wait', ms });
  }
  moveSound(move: Move): void {
    this.send({ m: 'moveSound', move: move.showdownId });
  }
  hitSound(effectiveness: number): void {
    this.send({ m: 'hitSound', effectiveness });
  }
  cry(dexId: number, faint?: boolean): void {
    this.send(faint ? { m: 'cry', dexId, faint } : { m: 'cry', dexId });
  }
  stopMusic(): void {
    this.send({ m: 'stopMusic' });
  }
  async playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void> {
    this.reveal(user, move);
    const call: PresenterCall = { m: 'playMove', move: move.showdownId, user: refOf(user), target: refOf(target) };
    this.send(phase ? { ...call, phase } : call);
  }
  async hitFlash(slot: Slot, move: Move): Promise<void> {
    this.send({ m: 'hitFlash', slot: refOf(slot), move: move.showdownId });
  }
  async dodge(slot: Slot): Promise<void> {
    this.send({ m: 'dodge', slot: refOf(slot) });
  }
  async blownAway(slot: Slot): Promise<void> {
    this.send({ m: 'blownAway', slot: refOf(slot) });
  }
  async protect(move: Move, user: Slot, foe: Slot): Promise<void> {
    this.reveal(user, move);
    this.send({ m: 'protect', move: move.showdownId, user: refOf(user), foe: refOf(foe) });
  }
  async guard(move: Move, slots: Slot[]): Promise<void> {
    this.send({ m: 'guard', move: move.showdownId, slots: slots.map(refOf) });
  }
  async blocked(slot: Slot): Promise<void> {
    this.send({ m: 'blocked', slot: refOf(slot) });
  }
  async substitute(slot: Slot, swap: () => void): Promise<void> {
    const sent = this.open({ m: 'substitute', slot: refOf(slot) });
    swap();
    sent();
  }
  async substituteFade(slot: Slot, swap: () => void): Promise<void> {
    const sent = this.open({ m: 'substituteFade', slot: refOf(slot) });
    swap();
    sent();
  }
  async useItem(itemId: string, slot: Slot | null): Promise<void> {
    this.send({ m: 'useItem', item: itemId, slot: slot ? refOf(slot) : null });
  }
  hide(slots: Slot[]): void {
    this.send({ m: 'hide', slots: slots.map(refOf) });
  }
  async prepareSendOut(slot: Slot): Promise<void> {
    this.send({ m: 'prepareSendOut', slot: refOf(slot) });
  }
  async sendOut(slot: Slot): Promise<void> {
    this.send({ m: 'sendOut', slot: refOf(slot) });
  }
  async recall(slot: Slot): Promise<void> {
    this.send({ m: 'recall', slot: refOf(slot) });
  }
  async faint(slot: Slot): Promise<void> {
    this.send({ m: 'faint', slot: refOf(slot) });
  }
}

/**
 * The host's presenter: its own screen (`local`) shows each call while the
 * {@link BroadcastPresenter} sends it to the guests, who play it in step.
 * The engine waits for the local screen only.
 */
export class FanOutPresenter implements BattlePresenter {
  constructor(
    private readonly local: BattlePresenter,
    private readonly broadcast: BroadcastPresenter,
  ) {}

  wait(ms: number): Promise<void> {
    void this.broadcast.wait(ms);
    return this.local.wait(ms);
  }
  moveSound(move: Move): void {
    this.broadcast.moveSound(move);
    this.local.moveSound(move);
  }
  hitSound(effectiveness: number): void {
    this.broadcast.hitSound(effectiveness);
    this.local.hitSound(effectiveness);
  }
  cry(dexId: number, faint?: boolean): void {
    this.broadcast.cry(dexId, faint);
    this.local.cry(dexId, faint);
  }
  stopMusic(): void {
    this.broadcast.stopMusic();
    this.local.stopMusic();
  }
  playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void> {
    void this.broadcast.playMove(move, user, target, phase);
    return this.local.playMove(move, user, target, phase);
  }
  hitFlash(slot: Slot, move: Move): Promise<void> {
    void this.broadcast.hitFlash(slot, move);
    return this.local.hitFlash(slot, move);
  }
  dodge(slot: Slot): Promise<void> {
    void this.broadcast.dodge(slot);
    return this.local.dodge(slot);
  }
  blownAway(slot: Slot): Promise<void> {
    void this.broadcast.blownAway(slot);
    return this.local.blownAway(slot);
  }
  protect(move: Move, user: Slot, foe: Slot): Promise<void> {
    void this.broadcast.protect(move, user, foe);
    return this.local.protect(move, user, foe);
  }
  guard(move: Move, slots: Slot[]): Promise<void> {
    void this.broadcast.guard(move, slots);
    return this.local.guard(move, slots);
  }
  blocked(slot: Slot): Promise<void> {
    void this.broadcast.blocked(slot);
    return this.local.blocked(slot);
  }
  /** The local animation decides when the doll swaps; the event leaves with that change. */
  substitute(slot: Slot, swap: () => void): Promise<void> {
    const sent = this.broadcast.open({ m: 'substitute', slot: refOf(slot) });
    return this.local.substitute(slot, () => {
      swap();
      sent();
    });
  }
  substituteFade(slot: Slot, swap: () => void): Promise<void> {
    const sent = this.broadcast.open({ m: 'substituteFade', slot: refOf(slot) });
    return this.local.substituteFade(slot, () => {
      swap();
      sent();
    });
  }
  useItem(itemId: string, slot: Slot | null): Promise<void> {
    void this.broadcast.useItem(itemId, slot);
    return this.local.useItem(itemId, slot);
  }
  hide(slots: Slot[]): void {
    this.broadcast.hide(slots);
    this.local.hide(slots);
  }
  prepareSendOut(slot: Slot): Promise<void> {
    void this.broadcast.prepareSendOut(slot);
    return this.local.prepareSendOut(slot);
  }
  sendOut(slot: Slot): Promise<void> {
    void this.broadcast.sendOut(slot);
    return this.local.sendOut(slot);
  }
  recall(slot: Slot): Promise<void> {
    void this.broadcast.recall(slot);
    return this.local.recall(slot);
  }
  faint(slot: Slot): Promise<void> {
    void this.broadcast.faint(slot);
    return this.local.faint(slot);
  }
}
