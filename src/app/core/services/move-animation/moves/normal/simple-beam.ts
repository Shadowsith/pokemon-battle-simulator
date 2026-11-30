import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { DIM_BACKDROP } from '../../animation.constants';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The beam reaches the target at `HIT` (ms). */
const HIT = 650;
const LIME = '#C8F04A';

/**
 * Simple Beam, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/0/01/Wankelstrahl_Gen5.png
 *
 * The scene dims (0-0.3 s); a yellow-green beam streaks from the user to
 * the target and green-yellow rings wrap it (0.3-0.65 s, hit at 0.65 s)
 * while it flashes and shakes - its ability becomes Simple. Dazed stars
 * twinkle over it, then the scene clears (1.2-1.5 s).
 */
export class SimpleBeam {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, targetEl } = refs;
    const dim = Fx.backdrop(fieldEl, DIM_BACKDROP);
    await Fx.anim(dim, [{ opacity: 0 }, { opacity: 0.85 }], { duration: 300, easing: 'ease-out' });
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const effects: Promise<void>[] = [];

    // Beam streaks fly from the user to the target.
    for (let i = 0; i < 4; i++) {
      const streak = Fx.box(60 + Math.random() * 40, 4, 'border-radius:2px;background:linear-gradient(90deg,#EFFFB0,#C8F04A,#C8F04A00);box-shadow:0 0 6px #C8F04A');
      effects.push(
        Fx.spawn(fxEl, streak, launch, [
          { transform: `translate(-20px,${(i - 1.5) * 10}px)`, opacity: 0 },
          { transform: `translate(${dx}px,${dy + (i - 1.5) * 10}px)`, opacity: 1 }
        ], { duration: HIT - 300, delay: 300 + i * 40, easing: 'linear' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, LIME, 0.8);
    Fx.shake(targetEl, 6);

    // Green-yellow rings wrap the target.
    for (let i = 0; i < 3; i++) {
      const s = 100 - i * 24;
      effects.push(
        Fx.spawn(fxEl, Fx.box(s, s * 0.85, `border-radius:50%;border:5px solid ${i % 2 ? LIME : '#EFFFB0'};box-shadow:0 0 8px ${LIME}`), target, [
          { transform: 'scale(1.5)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.5 },
          { transform: 'scale(.85)', opacity: 0 }
        ], { duration: 550, delay: i * 90, easing: 'ease-out' })
      );
    }
    // Dazed stars twinkle over the target.
    for (let i = 0; i < 4; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(10, '#EFFFB0'), { x: target.x + (Math.random() * 2 - 1) * 30, y: target.y - 40 - Math.random() * 20 }, [
          { transform: 'scale(0) rotate(0deg)', opacity: 0 },
          { transform: 'scale(1) rotate(180deg)', opacity: 1, offset: 0.5 },
          { transform: 'scale(.4) rotate(360deg)', opacity: 0 }
        ], { duration: 600, delay: 100 + i * 120, easing: 'ease-in-out' })
      );
    }
    await Promise.all(effects);
    await Fx.anim(dim, [{ opacity: 0.85 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    dim.remove();
  }
}
