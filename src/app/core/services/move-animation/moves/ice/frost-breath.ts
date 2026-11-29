import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { DIM_BACKDROP } from '../../animation.constants';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The scene blacks out by `DARK` (ms); the breath lands at `HIT` (ms); the scene clears by `END` (ms). */
const DARK = 300;
const HIT = 550;
const END = 1350;

/**
 * Frost Breath, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/2/27/Eisesodem_Gen5.png
 *
 * The scene blacks out with white sparkles twinkling (0-0.3 s). A cold
 * white breath cloud then bursts over the target (0.3-0.55 s, hit at
 * 0.55 s) and lingers as mist (0.55-1.05 s) while the target flashes white
 * and shakes; the scene clears (1.05-1.35 s). Always a critical hit.
 */
export class FrostBreath {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);

    const dim = Fx.backdrop(fieldEl, DIM_BACKDROP);
    const effects: Promise<void>[] = [
      Fx.anim(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: DARK, easing: 'ease-out' })
    ];
    // White sparkles twinkle in the dark.
    for (let i = 0; i < 10; i++) {
      const star = FxGlyphs.sparkStar(7 + (i % 3) * 4, '#ffffff');
      effects.push(Fx.spawn(fxEl, star, { x: launch.x + (target.x - launch.x) * (0.2 + (i % 5) * 0.15), y: target.y + (Math.random() * 2 - 1) * r.height * 0.7 }, [
        { transform: 'scale(0) rotate(0deg)', opacity: 0 },
        { transform: 'scale(1) rotate(45deg)', opacity: 1, offset: 0.5 },
        { transform: 'scale(0) rotate(90deg)', opacity: 0 }
      ], { duration: 500, delay: 100 + i * 45, easing: 'ease-in-out' }));
    }
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#EAF6FF', 0.8);
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, FxGlyphs.sparkStar(Math.max(r.width * 0.45, 30) * (0.9 + v.power * 0.3), '#ffffff'), target, [
          { transform: 'scale(0) rotate(0deg)', opacity: 0 },
          { transform: 'scale(1.3) rotate(45deg)', opacity: 1, offset: 0.4 },
          { transform: 'scale(0) rotate(90deg)', opacity: 0 }
        ], { duration: 420, easing: 'ease-out' }),
        FxEffects.smokeCloud(fxEl, target, Math.max(r.width * 1.15, 76), Math.max(r.height * 0.95, 66), ['#FFFFFF', '#CFE6F8'], 10, 550, 220)
      ];
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
    await Fx.anim(dim, [{ opacity: 1 }, { opacity: 0 }], { duration: END - HIT - 250, easing: 'ease-in' });
    dim.remove();
  }
}
