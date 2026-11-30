import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The water geyser pours onto the target at `HIT` (ms). */
const HIT = 600;
const WATER = '#3AA8F0';

/**
 * Soak, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/1/1b/%C3%9Cberflutung_Gen5.png
 *
 * A geyser of water pours down onto the target from above (0.2-0.6 s, hit
 * at 0.6 s) with splashing droplets; the target flashes blue and soaks
 * through to blue (0.6-1.1 s) - it becomes a Water type - then the tint
 * fades (1.1-1.6 s).
 */
export class Soak {
  static async play(refs: BattleStageRefs, _launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const effects: Promise<void>[] = [];

    // The geyser column pours down from above.
    const col = Fx.box(tr.width * 0.7, tr.height * 1.6, 'border-radius:40% 40% 50% 50%;background:linear-gradient(180deg,#BFE8FF00,#7AD0FF88 30%,#3AA8F0cc 70%,#1A78C8);filter:blur(1px)');
    effects.push(
      Fx.spawn(fxEl, col, { x: target.x, y: target.y - tr.height * 0.4 }, [
        { transform: 'scaleY(0)', opacity: 0 },
        { transform: 'scaleY(1)', opacity: 1, offset: HIT / 1100 },
        { transform: 'scaleY(1)', opacity: 1, offset: 0.7 },
        { transform: 'scaleY(1.05)', opacity: 0 }
      ], { duration: 1100, easing: 'ease-out' })
    );
    // Droplets splash down with it.
    for (let i = 0; i < 14; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.bubbleGlyph(6 + Math.random() * 10), { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.6, y: target.y - tr.height * 0.8 - Math.random() * 30 }, [
          { transform: 'translateY(0) scale(.4)', opacity: 0 },
          { transform: `translate(${(Math.random() * 2 - 1) * 30}px,${tr.height * 1.2}px) scale(1)`, opacity: 0.9, offset: HIT / 1100 },
          { transform: `translate(${(Math.random() * 2 - 1) * 50}px,${tr.height * 1.5}px) scale(.6)`, opacity: 0 }
        ], { duration: 1100, easing: 'ease-in' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, WATER, 0.8);
    Fx.shake(targetEl, 5);
    // The target soaks through to blue.
    effects.push(
      Fx.anim(targetEl, [
        { filter: 'none' },
        { filter: 'sepia(1) saturate(5) hue-rotate(180deg) brightness(1.05)', offset: 0.25 },
        { filter: 'sepia(1) saturate(5) hue-rotate(180deg) brightness(1.05)', offset: 0.65 },
        { filter: 'none' }
      ], { duration: 1000, fill: 'none' })
    );
    await Promise.all(effects);
  }
}
