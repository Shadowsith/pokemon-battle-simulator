import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The poison orbs reach the target at `HIT` (ms). */
const HIT = 700;
const VENOM = '#A050D8';

/**
 * Venoshock, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/5/5b/Giftschock_Gen5.png
 *
 * Purple poison orbs fly from the user to the target (0.2-0.7 s, hit at
 * 0.7 s) and burst into rising violet bubbles (0.7-1.2 s) while a purple
 * puddle ring spreads under the target; it flashes violet and shakes
 * (to ~1.5 s).
 */
export class Venoshock {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const lr = Fx.rect(refs.launchEl);
    const from: Point = { x: launch.x + v.dir * lr.width * 0.3, y: launch.y };
    const dx = target.x - from.x;
    const dy = target.y - from.y;

    const effects: Promise<void>[] = [];
    // Poison orbs fly to the target.
    for (let i = 0; i < 6; i++) {
      const s = 14 + Math.random() * 12;
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.poisonBubble(s), from, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 40}px) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy}px) scale(1.1)`, opacity: 0 }
        ], { duration: HIT - 200, delay: 200 + i * 45, easing: 'ease-in' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, VENOM, 0.8);
    Fx.shake(targetEl, 7);

    // Violet bubbles rise off the target, a purple puddle spreads under it.
    for (let i = 0; i < 9; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.poisonBubble(8 + Math.random() * 12), { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.4, y: target.y + tr.height * 0.1 }, [
          { transform: 'translateY(0) scale(.5)', opacity: 0 },
          { transform: 'translateY(-16px) scale(1)', opacity: 1, offset: 0.35 },
          { transform: `translateY(${-50 - Math.random() * 50}px) scale(1.1)`, opacity: 0 }
        ], { duration: 700, delay: i * 45, easing: 'ease-out' })
      );
    }
    const puddle = Fx.box(tr.width * 1.5, tr.width * 0.4, `border-radius:50%;background:radial-gradient(ellipse,${VENOM}aa,#7A3AB800 70%)`);
    effects.push(
      Fx.spawn(fxEl, puddle, { x: target.x, y: target.y + tr.height * 0.42 }, [
        { transform: 'scale(.3)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1, offset: 0.5 },
        { transform: 'scale(1.1)', opacity: 0 }
      ], { duration: 800, easing: 'ease-out' })
    );
    effects.push(FxEffects.groundRipples(fxEl, { x: target.x, y: target.y + tr.height * 0.45 }, tr.width * 1.7, [VENOM, '#D8B8FF'], 3, 140, 650));
    await Promise.all(effects);
  }
}
