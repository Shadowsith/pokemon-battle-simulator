import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';

/** The rings reach and wrap the target at `HIT` (ms). */
const HIT = 800;
const CYAN = '#7CF0D8';

/**
 * Reflect Type, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/f/fe/Typenspiegel_Gen5.png
 *
 * Cyan-green elliptical rings spin up round the user (0.2-0.6 s), then fly
 * across and wrap the target (0.6-0.8 s, hit at 0.8 s) - the user takes on
 * the target's type. Both flash cyan (0.8-1.1 s), the rings fade
 * (to ~1.5 s).
 */
export class ReflectType {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const effects: Promise<void>[] = [];

    // Rings spin round the user, then travel to the target and close in.
    for (let i = 0; i < 3; i++) {
      const rx = Math.max(lr.width * (0.8 + i * 0.25), 50);
      const ring = Fx.box(rx * 2, rx * 0.9, `border-radius:50%;border:${5 - i}px solid ${CYAN};box-shadow:0 0 8px ${CYAN}`);
      const frames: Keyframe[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        if (t < 0.5) {
          const u = t / 0.5;
          frames.push({ transform: `rotate(${u * 180}deg) scale(${1 - u * 0.3})`, opacity: 1 });
        } else {
          const u = (t - 0.5) / 0.5;
          frames.push({
            transform: `translate(${(target.x - launch.x) * u}px,${(target.y - launch.y) * u}px) rotate(${180 + u * 180}deg) scale(${0.7 + u * 0.3})`,
            opacity: 1 - u * 0.9
          });
        }
      }
      effects.push(Fx.spawn(fxEl, ring, launch, frames, { duration: HIT + 400, delay: 150 + i * 120, easing: 'linear' }));
    }
    await Fx.wait(HIT);
    Fx.flash(launchEl, CYAN, 0.6);
    Fx.flash(targetEl, CYAN, 0.8);
    Fx.shake(targetEl, 5);
    await Promise.all(effects);
  }
}
