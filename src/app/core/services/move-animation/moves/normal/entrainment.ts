import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The pink swirl reaches the target at `HIT` (ms). */
const HIT = 650;

/**
 * Entrainment, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/7/70/Zwango_Gen5.png
 *
 * The user flexes and hops (0-0.3 s) while a pink swirl streams out of it
 * toward the target (0.25-0.65 s). On arrival the target flashes pink and a
 * pink swirl wraps it (0.65-1.2 s) - it now has the user's ability.
 */
export class Entrainment {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const base = launchEl.style.transform;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const effects: Promise<void>[] = [
      Fx.anim(launchEl, [
        { transform: `${base} translateY(0)` },
        { transform: `${base} translateY(-9px)`, offset: 0.3 },
        { transform: `${base} translateY(0)` }
      ], { duration: 500, easing: 'ease-in-out', fill: 'none' })
    ];
    // Pink swirl: a spinning arc segment that flies to the target.
    for (let i = 0; i < 2; i++) {
      const s = Math.max(lr.width * 0.7, 44) - i * 12;
      const swirl = Fx.box(s, s, 'border-radius:50%;box-sizing:border-box;border:5px solid #F06AD8;border-right-color:#F06AD800;border-bottom-color:#F06AD800;box-shadow:0 0 10px #F06AD8');
      effects.push(Fx.spawn(fxEl, swirl, launch, [
        { transform: 'translate(0,0) scale(.4) rotate(0deg)', opacity: 0 },
        { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 16}px) scale(.9) rotate(200deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px,${dy}px) scale(1) rotate(420deg)`, opacity: 0 }
      ], { duration: HIT - i * 120, delay: 250 + i * 120, easing: 'ease-in-out' }));
    }
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#F8A8E8', 0.7);
      const parts: Promise<void>[] = [];
      // A swirl ring closing in on the target.
      for (let i = 0; i < 2; i++) {
        const s = Math.max(lr.width * 1.2, 70) - i * 18;
        parts.push(Fx.spawn(fxEl, Fx.box(s, s * 0.9, 'border-radius:50%;box-sizing:border-box;border:4px solid #F06AD8;box-shadow:0 0 10px #F06AD8,inset 0 0 8px #F06AD888'), target, [
          { transform: 'scale(1.2) rotate(0deg)', opacity: 0 },
          { transform: 'scale(.9) rotate(160deg)', opacity: 1, offset: 0.4 },
          { transform: 'scale(.5) rotate(320deg)', opacity: 0 }
        ], { duration: 450, delay: i * 110, easing: 'ease-in-out' }));
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const reach = 36;
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(9 + (i % 3) * 3, '#F8A8E8'), target, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 14}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 480, delay: (i * 29) % 60, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
