import { MgFrame } from './minigame-types';
import { MinigameSink } from './minigame-sink';

/**
 * The guest's counterpart of the `MinigameSession` loop (docs/minigames-concept.md,
 * section 7): it never simulates. Every `mgFrame` from the host carries the
 * step's events plus the full view for the guest's slot; the player feeds the
 * events into its sink (sounds, effects) and hands the view to the screen.
 * Frames are replayed in order; stale repeats are dropped.
 */
export class MinigameEventPlayer {
  private latest = -1;

  constructor(private readonly sink: MinigameSink) {}

  apply(frame: MgFrame, onView: (view: unknown) => void): void {
    if (frame.step <= this.latest) return;
    this.latest = frame.step;
    if (frame.events.length) this.sink.handle(frame.events, frame.step);
    onView(frame.view);
  }

  /** The last applied step (a reconnecting guest compares it against the host's frames). */
  get appliedStep(): number {
    return this.latest;
  }
}
