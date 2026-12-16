import { Injectable, Injector, inject } from '@angular/core';
import type { Move } from '../../core/models/move.model';
import type { BattleStageRefs } from '../../core/services/move-animation/animation.types';
import type { MoveAnimationService } from '../../core/services/move-animation.service';

/** The loaded battle animation engine plus the move list it reads. */
interface AttackPlayer {
  readonly animation: MoveAnimationService;
  readonly moves: readonly Move[];
}

/**
 * Plays an intro Pokémon's attack with the battle's own move animations.
 * The animation engine (and the move data / `@pkmn/sim` behind it) is loaded
 * on demand, so the app shell's initial bundle stays as small as before; the
 * intro starts the load right away and the first attack is seconds later.
 */
@Injectable({ providedIn: 'root' })
export class IntroAttacks {
  private readonly injector = inject(Injector);
  private loading: Promise<AttackPlayer | null> | null = null;

  /** Start loading the animation engine (idempotent). */
  preload(): void {
    void this.player();
  }

  /**
   * Play `moveId` from `refs.launchEl` onto `refs.targetEl`, then flash the
   * target. Resolves `true` at the moment of the hit, `false` when the move
   * could not be played (engine failed to load, unknown move).
   */
  async play(moveId: string, refs: BattleStageRefs): Promise<boolean> {
    const player = await this.player();
    const move = player?.moves.find((m) => m.showdownId === moveId);
    if (!player || !move) return false;
    await player.animation.playMove(move, refs);
    void player.animation.playHitFlash(refs.targetEl);
    return true;
  }

  private player(): Promise<AttackPlayer | null> {
    this.loading ??= Promise.all([
      import('../../core/services/move-animation.service'),
      import('../../core/models/move.model'),
    ])
      .then(([service, model]) => ({
        animation: this.injector.get(service.MoveAnimationService),
        moves: model.MOVE_LIBRARY,
      }))
      .catch((e: unknown) => {
        console.error('Intro attack animations failed to load', e);
        return null;
      });
    return this.loading;
  }
}
