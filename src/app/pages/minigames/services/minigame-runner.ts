import { MinigameSession } from '../../../core/minigames/minigame-session';
import { MinigameStateBase } from '../../../core/minigames/minigame-game';
import { MinigameViewBase } from '../../../core/minigames/minigame-types';

/**
 * Drives a session from requestAnimationFrame: measures the real time between
 * frames, lets the session run the due fixed steps and reports the new view.
 * The only place where minigames touch browser timing.
 */
export class MinigameRunner<V extends MinigameViewBase> {
  private frame = 0;
  private last = 0;

  constructor(
    private readonly session: MinigameSession<MinigameStateBase, V>,
    private readonly viewer: number,
    private readonly onFrame: (view: V) => void,
    private readonly onFinished: () => void,
  ) {}

  start(): void {
    this.stop();
    this.last = performance.now();
    const loop = (now: number) => {
      this.session.advance(now - this.last);
      this.last = now;
      this.onFrame(this.session.game.view(this.viewer));
      if (this.session.finished) {
        this.frame = 0;
        this.onFinished();
        return;
      }
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
}
