import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The icy gale reaches the target at `HIT` (ms); the Speed drop follows. */
const HIT = 500;

/**
 * Glaciate, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/7/73/Eiszeit_Gen5.png
 *
 * A white-blue icy gale sweeps across the whole field from the user's side
 * (0-0.75 s, hit at 0.5 s) with glittering ice sparkles. The target flashes
 * white and shakes as the blast passes, and a swirl of frost wraps it
 * (0.5-1.2 s). Then its Speed drops: blue stat-down bubbles drift down over
 * it (1.2-2.1 s).
 */
export class Glaciate {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, targetEl } = refs;
    const W = fieldEl.clientWidth;
    const H = fieldEl.clientHeight;

    // The gale: a wide white-blue band sweeping across the field.
    const gale = Fx.box(W * 1.2, H * 0.5, 'left:-10%;top:25%;border-radius:50%;background:radial-gradient(ellipse at center,#FFFFFFee,#D8ECFFaa 45%,#B8DCF800 72%);filter:blur(2px)');
    fxEl.appendChild(gale);
    const effects: Promise<void>[] = [
      Fx.anim(gale, [
        { transform: `translateX(${-W * 0.1}px) scaleX(.4)`, opacity: 0 },
        { transform: `translateX(${W * 0.2}px) scaleX(1)`, opacity: 1, offset: HIT / (HIT + 250) },
        { transform: `translateX(${W * 1.1}px) scaleX(1.1)`, opacity: 0 }
      ], { duration: HIT + 250, easing: 'linear' }).then(() => gale.remove())
    ];
    // Ice sparkles glittering along the gale.
    for (let i = 0; i < 18; i++) {
      const at: Point = { x: Math.random() * W, y: H * (0.15 + Math.random() * 0.6) };
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(7 + Math.random() * 7, '#BFE8FF'), at, [
          { transform: 'scale(0)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.4 },
          { transform: `translateX(${v.dir * 60}px) scale(0)`, opacity: 0 }
        ], { duration: 500, delay: Math.random() * HIT, easing: 'ease-out' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, '#EAF6FF', 0.8);
    Fx.shake(targetEl, 6);

    // A swirl of frost wraps the target.
    const tr = Fx.rect(targetEl);
    const swirl = Fx.box(tr.width * 1.6, tr.width * 1.6, 'border-radius:50%;border:6px solid #D8F0FF;box-shadow:0 0 12px #BFE8FF, inset 0 0 12px #BFE8FFaa');
    effects.push(
      Fx.spawn(fxEl, swirl, target, [
        { transform: 'scale(1.5) rotate(0deg)', opacity: 0 },
        { transform: 'scale(.8) rotate(160deg)', opacity: 1, offset: 0.5 },
        { transform: 'scale(.6) rotate(300deg)', opacity: 0 }
      ], { duration: 700, easing: 'ease-out' })
    );
    await Promise.all(effects);
    await FxEffects.blueStatDrop(refs, target);
  }
}
