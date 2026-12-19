import { Move } from '../models/move.model';
import { Slot } from '../battle/battle-format';
import { BattlePresenter } from '../battle/engine/presenter';

/**
 * The playback's control layer around the page's presenter (concept section
 * 5.4): implements the control bar's pause (a promise gate before each call,
 * so an animation is never frozen halfway), the speed rules (2x halves every
 * `wait`, 4x quarters them and skips the long animations, only their patches
 * and sounds remain) and retiring a playback when the player jumps (the call
 * in flight may finish, every later call freezes, so the old playback's pump
 * writes nothing more into the state).
 *
 * Angular-free, like the rest of `core/replay`.
 */

/** The control bar's playback speeds. */
export type ReplaySpeed = 1 | 2 | 4;

/** Never resolves: a retired playback's pump stops for good. */
function hang(): Promise<void> {
  return new Promise<void>(() => undefined);
}

export class ReplayPresenter implements BattlePresenter {
  private gate: Promise<void> = Promise.resolve();
  private resumeGate: (() => void) | null = null;
  private speedValue: ReplaySpeed = 1;
  private retired = false;

  constructor(private readonly dom: BattlePresenter) {}

  /** True while the playback is held at the gate before the next call. */
  get paused(): boolean {
    return this.resumeGate !== null;
  }

  get speed(): ReplaySpeed {
    return this.speedValue;
  }

  /** Hold the next call (the one playing finishes first). */
  pause(): void {
    if (this.resumeGate) return;
    this.gate = new Promise<void>((resolve) => (this.resumeGate = resolve));
  }

  /** Release a held call (and with it the rest of the queue). */
  play(): void {
    const resume = this.resumeGate;
    this.resumeGate = null;
    this.gate = Promise.resolve();
    resume?.();
  }

  setSpeed(speed: ReplaySpeed): void {
    this.speedValue = speed;
  }

  /**
   * A jump retires this presenter: the call in flight may still finish (its
   * tail animation), every later call freezes for good, so the old playback
   * drains its queue without touching the presenter again.
   */
  retire(): void {
    this.retired = true;
    this.play(); // a call waiting at the gate must not hang there forever
  }

  /** The calls 4x skips entirely (patches and sounds still play). */
  private async run(call: () => Promise<unknown> | void, long = false): Promise<void> {
    if (this.retired) await hang();
    await this.gate; // pause holds the next call, never the one playing
    if (this.retired) await hang();
    if (long && this.speedValue === 4) return; // "Schnell": no long animations
    await call();
  }

  /** A pacing pause, scaled by the speed. */
  private scaled(ms: number): number {
    return this.speedValue === 1 ? ms : Math.ceil(ms / this.speedValue);
  }

  wait(ms: number): Promise<void> {
    return this.run(() => this.dom.wait(this.scaled(ms)));
  }

  playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void> {
    return this.run(() => this.dom.playMove(move, user, target, phase), true);
  }

  hitFlash(slot: Slot, move: Move): Promise<void> {
    return this.run(() => this.dom.hitFlash(slot, move), true);
  }

  protect(move: Move, user: Slot, foe: Slot): Promise<void> {
    return this.run(() => this.dom.protect(move, user, foe), true);
  }

  guard(move: Move, slots: Slot[]): Promise<void> {
    return this.run(() => this.dom.guard(move, slots), true);
  }

  sendOut(slot: Slot): Promise<void> {
    return this.run(() => this.dom.sendOut(slot), true);
  }

  recall(slot: Slot): Promise<void> {
    return this.run(() => this.dom.recall(slot), true);
  }

  // Fire-and-forget calls keep their place in the stream: they pass straight
  // through (the player never awaits them), so a pause never delays a sound
  // into a later scene.
  moveSound(move: Move): void {
    if (!this.retired) this.dom.moveSound(move);
  }

  hitSound(effectiveness: number): void {
    if (!this.retired) this.dom.hitSound(effectiveness);
  }

  cry(dexId: number, faint?: boolean): void {
    if (!this.retired) this.dom.cry(dexId, faint);
  }

  stopMusic(): void {
    if (!this.retired) this.dom.stopMusic();
  }

  hide(slots: Slot[]): void {
    if (!this.retired) this.dom.hide(slots);
  }

  dodge(slot: Slot): Promise<void> {
    return this.run(() => this.dom.dodge(slot));
  }

  blownAway(slot: Slot): Promise<void> {
    return this.run(() => this.dom.blownAway(slot));
  }

  blocked(slot: Slot): Promise<void> {
    return this.run(() => this.dom.blocked(slot));
  }

  useItem(itemId: string, slot: Slot | null): Promise<void> {
    return this.run(() => this.dom.useItem(itemId, slot));
  }

  substitute(slot: Slot, swap: () => void): Promise<void> {
    return this.run(() => this.dom.substitute(slot, swap));
  }

  substituteFade(slot: Slot, swap: () => void): Promise<void> {
    return this.run(() => this.dom.substituteFade(slot, swap));
  }

  prepareSendOut(slot: Slot): Promise<void> {
    return this.run(() => this.dom.prepareSendOut(slot));
  }

  faint(slot: Slot): Promise<void> {
    return this.run(() => this.dom.faint(slot));
  }
}
