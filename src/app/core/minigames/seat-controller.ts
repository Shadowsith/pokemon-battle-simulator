import { NpcBrain } from './npc-brain';
import { MinigameInput, MinigameViewBase, SeatKind } from './minigame-types';

/**
 * Drives one seat of a minigame (the counterpart of the battle engine's
 * `SideController`). The session polls every seat once per step with the
 * seat's own view; the seat returns the inputs it makes in that step.
 *
 * Phase 1 has `LocalSeat` (the player on this device) and `NpcSeat`. A later
 * `RemoteSeat` (inputs that arrived from a guest over the session) only needs
 * to extend this class; games and pages stay unchanged.
 */
export abstract class SeatController<V extends MinigameViewBase = MinigameViewBase> {
  abstract readonly kind: SeatKind;

  constructor(readonly slot: number) {}

  abstract poll(view: V, step: number): MinigameInput[];
}

/**
 * The player on this device. The page pushes button events in as they
 * happen; they are released to the game at the next step. Keyboard auto-repeat
 * is filtered by the page; a second `down` while already held is dropped here.
 */
export class LocalSeat<V extends MinigameViewBase = MinigameViewBase> extends SeatController<V> {
  readonly kind = 'local' as const;
  private queue: { button: string; kind: 'down' | 'up' }[] = [];
  private readonly held = new Set<string>();

  press(button: string): void {
    if (this.held.has(button)) return;
    this.held.add(button);
    this.queue.push({ button, kind: 'down' });
  }

  release(button: string): void {
    if (!this.held.has(button)) return;
    this.held.delete(button);
    this.queue.push({ button, kind: 'up' });
  }

  isHeld(button: string): boolean {
    return this.held.has(button);
  }

  poll(_view: V, step: number): MinigameInput[] {
    const out = this.queue.map((q) => ({ slot: this.slot, button: q.button, kind: q.kind, step }));
    this.queue = [];
    return out;
  }
}

/** A computer player: forwards its brain's decisions. */
export class NpcSeat<V extends MinigameViewBase = MinigameViewBase> extends SeatController<V> {
  readonly kind = 'npc' as const;

  constructor(private readonly brain: NpcBrain<V>) {
    super(brain.slot);
  }

  poll(view: V, step: number): MinigameInput[] {
    return this.brain.think(view, step).map((a) => ({ slot: this.slot, button: a.button, kind: a.kind, step }));
  }
}
