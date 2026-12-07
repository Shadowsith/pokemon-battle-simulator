import { MgButtonInput, MinigameInput, MinigameViewBase, SeatKind } from './minigame-types';
import { SeatController } from './seat-controller';

/**
 * A seat driven by a remote player (docs/minigames-concept.md, section 7):
 * the host polls it like any other seat; its inputs are the button events
 * that arrived from the guest's device. Buffered like a `LocalSeat` and
 * released at the next step, so network jitter never changes the rules.
 */
export class RemoteSeat<V extends MinigameViewBase = MinigameViewBase> extends SeatController<V> {
  readonly kind = 'remote' as const;
  private queue: MgButtonInput[] = [];

  /** Inputs that arrived from the guest's device (order kept). */
  handle(inputs: readonly MgButtonInput[]): void {
    this.queue.push(...inputs);
  }

  poll(_view: V, step: number): MinigameInput[] {
    const out = this.queue.map((q) => ({ slot: this.slot, button: q.button, kind: q.kind, step }));
    this.queue = [];
    return out;
  }
}
