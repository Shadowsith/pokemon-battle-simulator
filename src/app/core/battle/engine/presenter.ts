import { Move } from '../../models/move.model';
import { Slot } from '../battle-format';

/**
 * Everything the battle logic shows or plays, as one port. The logic awaits
 * these calls in order and never touches the DOM, audio or timers itself;
 * the adapter decides what a call looks like:
 *
 * - `DomPresenter`: the battle page's animations, sounds and pacing waits;
 * - a headless adapter (tests): every call resolves at once;
 * - `BroadcastPresenter` (multiplayer): sends each call to the guests, who
 *   replay it on their own `DomPresenter` (`EventPlayer`); on the host it
 *   rides along with the screen in a `FanOutPresenter`.
 *
 * Plain TypeScript (no Angular), like the rest of the engine. Calls name
 * slots and moves, never elements, so they stay serialisable.
 * Callbacks (`swap`) are state changes the logic hands over to be applied
 * at the right moment of the animation; every adapter must call them once.
 */
export interface BattlePresenter {
  /** A pacing pause (lets a log line be read, a sprite settle …). */
  wait(ms: number): Promise<void>;

  /** The move's sound effect (fire-and-forget, runs alongside the animation). */
  moveSound(move: Move): void;
  /** The hit sound for a damaging hit of this effectiveness. */
  hitSound(effectiveness: number): void;
  /** A Pokémon's cry; `faint` plays the lowered faint version. */
  cry(dexId: number, faint?: boolean): void;
  /** Battle music ends (forfeit, leaving the battle). */
  stopMusic(): void;

  /**
   * A move's animation from `user` toward `target`; resolves at the impact.
   * `charge` plays turn 1 of a two-turn move, `release` its turn 2.
   */
  playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void>;
  /** The extra targets of a spread move flash and shake. */
  hitFlash(slot: Slot, move: Move): Promise<void>;
  /** The target sidesteps a missed move. */
  dodge(slot: Slot): Promise<void>;
  /** Whirlwind / Roar: the Pokémon is blown off its side of the screen. */
  blownAway(slot: Slot): Promise<void>;

  /** A protection move succeeds for `user` (`foe` faces it, for hand-made animations). */
  protect(move: Move, user: Slot, foe: Slot): Promise<void>;
  /** Wide / Quick Guard: a shield over each of the given slots at once. */
  guard(move: Move, slots: Slot[]): Promise<void>;
  /** A protection move blocks a hit on `slot`. */
  blocked(slot: Slot): Promise<void>;

  /**
   * A trainer uses bag item `itemId` on the Pokémon in `slot` (null = the
   * target is on the bench, log line only): the item icon pops over the
   * sprite with sparkles, and the `item_use` sound plays.
   */
  useItem(itemId: string, slot: Slot | null): Promise<void>;

  /** A Substitute doll appears; `swap` puts it on the field mid-animation. */
  substitute(slot: Slot, swap: () => void): Promise<void>;
  /** A broken Substitute fades; `swap` takes it off the field mid-animation. */
  substituteFade(slot: Slot, swap: () => void): Promise<void>;

  /** The intro: the slots' sprites start hidden until they are sent out. */
  hide(slots: Slot[]): void;
  /** A new Pokémon was just put in `slot`: clear the old sprite's state before it is sent out. */
  prepareSendOut(slot: Slot): Promise<void>;
  /** Poké Ball send-out. */
  sendOut(slot: Slot): Promise<void>;
  /** Poké Ball recall of a living Pokémon. */
  recall(slot: Slot): Promise<void>;
  /** The Pokémon faints and drops out of view. */
  faint(slot: Slot): Promise<void>;
}

/** A presenter that shows nothing and never waits: headless tests and simulations. */
export class HeadlessPresenter implements BattlePresenter {
  async wait(): Promise<void> {}
  moveSound(): void {}
  hitSound(): void {}
  cry(): void {}
  stopMusic(): void {}
  async playMove(): Promise<void> {}
  async hitFlash(): Promise<void> {}
  async dodge(): Promise<void> {}
  async blownAway(): Promise<void> {}
  async protect(): Promise<void> {}
  async guard(): Promise<void> {}
  async blocked(): Promise<void> {}
  async useItem(): Promise<void> {}
  async substitute(_slot: Slot, swap: () => void): Promise<void> {
    swap();
  }
  async substituteFade(_slot: Slot, swap: () => void): Promise<void> {
    swap();
  }
  hide(): void {}
  async prepareSendOut(): Promise<void> {}
  async sendOut(): Promise<void> {}
  async recall(): Promise<void> {}
  async faint(): Promise<void> {}
}
