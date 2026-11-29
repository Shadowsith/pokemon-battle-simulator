import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';

/** The sound rings reach the target at `HIT` (ms). */
const HIT = 700;

/**
 * Echoed Voice, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/6/67/Widerhall_Gen5.png
 *
 * The user sings: white elliptical sound rings pulse out of it and travel
 * across to the target (0.15-0.7 s), growing as they go. On arrival the
 * target is hit by orange sound rings that close in (0.7-1.15 s) while it
 * flashes orange and shakes.
 */
export class EchoedVoice {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, targetEl } = refs;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const effects: Promise<void>[] = [];

    // White rings travelling from the user to the target.
    for (let i = 0; i < 3; i++) {
      const w = 34 + i * 12;
      effects.push(Fx.spawn(fxEl, Fx.box(w, w * 0.62, 'border-radius:50%;border:3px solid #FFFFFF;box-shadow:0 0 8px #FFFFFFaa'), launch, [
        { transform: 'translate(0,0) scale(.3)', opacity: 0 },
        { transform: `translate(${dx * 0.4}px,${dy * 0.4}px) scale(.7)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px,${dy}px) scale(1.2)`, opacity: 0 }
      ], { duration: HIT - i * 110, delay: 150 + i * 110, easing: 'ease-out' }));
    }
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FFC040', 0.6);
      Fx.shake(targetEl, 5);
      const parts: Promise<void>[] = [];
      // Orange rings closing in on the target.
      for (let i = 0; i < 3; i++) {
        const w = 90 - i * 22;
        parts.push(Fx.spawn(fxEl, Fx.box(w, w * 0.7, 'border-radius:50%;border:3px solid #FF9A2A;box-shadow:0 0 8px #FFB060aa'), target, [
          { transform: 'scale(1.25)', opacity: 0 },
          { transform: 'scale(.85)', opacity: 1, offset: 0.35 },
          { transform: 'scale(.4)', opacity: 0 }
        ], { duration: 380, delay: i * 90, easing: 'ease-in' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
