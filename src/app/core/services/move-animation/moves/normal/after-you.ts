import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The pink rings reach the target at `HIT` (ms). */
const HIT = 700;

/**
 * After You, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/6/68/Galanterie_Gen5.png
 *
 * The user rears up (0-0.25 s) and two magenta-pink rings pulse out of it
 * toward the target (0.15-0.7 s). The target flashes pink as they arrive
 * (0.7 s) with pink sparkles popping off (0.7-1.15 s) - it will move right
 * after the user.
 */
export class AfterYou {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const base = launchEl.style.transform;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const size = Math.max(lr.width * 0.6, 40);

    const effects: Promise<void>[] = [
      Fx.anim(launchEl, [
        { transform: `${base} translateY(0)` },
        { transform: `${base} translateY(-8px)`, offset: 0.25 },
        { transform: `${base} translateY(0)` }
      ], { duration: 500, easing: 'ease-in-out', fill: 'none' })
    ];
    for (let i = 0; i < 2; i++) {
      effects.push(Fx.spawn(fxEl, Fx.box(size, size, 'border-radius:50%;border:3px solid #F06AD8;box-shadow:0 0 8px #F06AD8,inset 0 0 6px #F06AD8'), launch, [
        { transform: 'translate(0,0) scale(.3)', opacity: 0 },
        { transform: `translate(${dx * 0.4}px,${dy * 0.4}px) scale(.7)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${dx}px,${dy}px) scale(1.15)`, opacity: 0 }
      ], { duration: HIT - i * 140, delay: 150 + i * 140, easing: 'ease-out' }));
    }
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#F08AE0', 0.65);
      const parts: Promise<void>[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const reach = 34 + (i % 3) * 8;
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(9 + (i % 3) * 3, '#F8A8E8'), target, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 16}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 450, delay: (i * 30) % 60, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
