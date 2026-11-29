import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The user lands on the target at `LAND` (ms). */
const LAND = 500;

/**
 * Acrobatics, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/1/17/Akrobatik_Gen5.png
 *
 * The user leaps in a high arc straight onto the target (0-0.5 s, landing
 * at 0.5 s): a green impact ring flares under it with a white-green spiky
 * burst and sparkles on the target while it flashes and shakes (0.5-0.9 s).
 * The user hops back to its spot (0.5-0.95 s).
 */
export class Acrobatics {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const hop = Math.max(Math.abs(dx) * 0.35, 70);

    // The aerial flip: an arc onto the target, then back home. Position only - the sprite keeps facing its foe.
    const leap = Fx.anim(launchEl, [
      { transform: `${base} translate(0,0)` },
      { transform: `${base} translate(${dx * 0.5}px,${dy * 0.5 - hop}px)`, offset: 0.5 },
      { transform: `${base} translate(${dx * 0.92}px,${dy * 0.92}px)` },
      { transform: `${base} translate(${dx * 0.92}px,${dy * 0.92}px)`, offset: 0.62 },
      { transform: `${base} translate(0,0)` }
    ], { duration: 950, easing: 'ease-in-out', fill: 'none' });

    const effects: Promise<void>[] = [leap];
    effects.push(Fx.wait(LAND).then(() => {
      Fx.flash(targetEl, '#C8FF7A', 0.65);
      Fx.shake(targetEl, 6);
      const size = Math.max(tr.width * (0.6 + v.power * 0.4), 44);
      const parts: Promise<void>[] = [
        // Green impact ring on the ground under the target.
        Fx.spawn(fxEl, Fx.box(size * 1.6, size * 0.7, 'border-radius:50%;border:4px solid #8AFF4A;box-shadow:0 0 12px #6AE83A,inset 0 0 8px #6AE83A88'), { x: target.x, y: target.y + tr.height * 0.4 }, [
          { transform: 'scale(.4)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.4 },
          { transform: 'scale(1.5)', opacity: 0 }
        ], { duration: 420, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size, '#B8FF6A', '#F4FFD0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(24deg)', opacity: 0 }
        ], { duration: 380, delay: 30, easing: 'ease-out' })
      ];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.2;
        const reach = Math.max(tr.width * 0.55, 36);
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(10 + (i % 3) * 3, '#E8FFC0'), target, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 10}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 18}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 480, delay: (i * 29) % 60, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
