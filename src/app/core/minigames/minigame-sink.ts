import { MinigameEvent } from './minigame-types';

/**
 * Where a session delivers the events of each step: the page's sink plays
 * sounds and short effects. Later a broadcast sink sends them to a guest and a
 * fan-out sink feeds both (like the battle engine's presenter port).
 */
export interface MinigameSink {
  handle(events: MinigameEvent[], step: number): void;
}

/** Feeds several sinks in order. */
export class FanOutMinigameSink implements MinigameSink {
  constructor(private readonly sinks: MinigameSink[]) {}

  handle(events: MinigameEvent[], step: number): void {
    for (const s of this.sinks) s.handle(events, step);
  }
}
