import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The shield flashes up round the user at `HIT` (ms). */
const HIT = 500;
const SHIELD = '#BFE8FF';

/**
 * Quick Guard, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/4/4a/Rapidschutz_Gen5.png
 *
 * The user raises both dark hands in front of itself (0-0.3 s); a pale
 * blue-white shield flashes up round it with white sparkles (0.3-0.5 s, hit
 * at 0.5 s) and a translucent shield veil lingers in front of its side
 * (0.5-1.3 s).
 */
export class QuickGuard {
  static async play(refs: BattleStageRefs, launch: Point) {
    const { fxEl, launchEl } = refs;
    const lr = Fx.rect(launchEl);
    const w = Math.max(lr.width * 0.4, 30);
    const effects: Promise<void>[] = [];

    // Two dark hands raised in front of the user.
    for (const side of [-1, 1]) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.chopHandGlyph(w), { x: launch.x + side * w * 0.7, y: launch.y - lr.height * 0.1 }, [
          { transform: `translateY(${lr.height * 0.4}px) scale(.6)`, opacity: 0 },
          { transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.3 },
          { transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.8 },
          { transform: `translateY(${lr.height * 0.3}px) scale(.8)`, opacity: 0 }
        ], { duration: 1300, easing: 'ease-out' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(launchEl, SHIELD, 0.8);

    // The shield flash: a pale blue disc flaring round the user.
    const s = Math.max(lr.width, lr.height) * 1.3;
    effects.push(
      Fx.spawn(fxEl, Fx.box(s, s, `border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 18%,#BFE8FF88 45%,#7AD8FF00 72%);box-shadow:0 0 18px #9ADCFF`), launch, [
        { transform: 'scale(.3)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1, offset: 0.3 },
        { transform: 'scale(1.25)', opacity: 0 }
      ], { duration: 700, easing: 'ease-out' })
    );
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(8 + Math.random() * 6, '#FFFFFF'), { x: launch.x + Math.cos(ang) * s * 0.4, y: launch.y + Math.sin(ang) * s * 0.4 }, [
          { transform: 'scale(0)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(ang) * 16}px,${Math.sin(ang) * 16}px) scale(.4)`, opacity: 0 }
        ], { duration: 550, easing: 'ease-out' })
      );
    }
    // A translucent shield veil lingers in front of the user's side.
    const veil = Fx.box(lr.width * 1.1, lr.height * 1.4, `border-radius:12px;background:linear-gradient(90deg,#BFE8FF55,#BFE8FF11);border:2px solid #BFE8FF88;box-shadow:0 0 12px #9ADCFF`);
    Fx.place(veil, { x: launch.x, y: launch.y });
    fxEl.appendChild(veil);
    effects.push(
      Fx.anim(veil, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 800, delay: 100 }).then(() => veil.remove())
    );
    await Promise.all(effects);
  }
}
