import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The item lands on the target at `HIT` (ms). */
const HIT = 800;

/**
 * Bestow, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/8/8c/Offerte_Gen5.png
 *
 * The user's held item (a glowing white berry orb) rises out of it
 * (0-0.3 s), arcs high over to the target and drops onto its head
 * (0.3-0.8 s). A white glint star flares as it lands (0.8 s) and the target
 * flashes white; sparkles trail off (0.8-1.3 s).
 */
export class Bestow {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const head: Point = { x: target.x, y: target.y - r.height * 0.38 };
    const dx = head.x - launch.x;
    const dy = head.y - launch.y;

    const item = Fx.box(18, 18, 'border-radius:50%;background:radial-gradient(circle at 38% 32%,#ffffff,#FFE8F8 45%,#F0B8E0);box-shadow:0 0 10px #ffffff,0 0 18px #F0C8F0');
    const effects: Promise<void>[] = [
      Fx.spawn(fxEl, item, launch, [
        { transform: 'translate(0,0) scale(.3)', opacity: 0 },
        { transform: `translate(${dx * 0.25}px,${-70}px) scale(1)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${dx * 0.7}px,${dy * 0.7 - 40}px) scale(1)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${dx}px,${dy}px) scale(.9)`, opacity: 1 }
      ], { duration: HIT, easing: 'ease-in-out' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#ffffff', 0.7);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, FxGlyphs.sparkStar(Math.max(r.width * 0.4, 26), '#ffffff'), head, [
          { transform: 'scale(0) rotate(0deg)', opacity: 0 },
          { transform: 'scale(1.3) rotate(45deg)', opacity: 1, offset: 0.4 },
          { transform: 'scale(0) rotate(90deg)', opacity: 0 }
        ], { duration: 420, easing: 'ease-out' })
      ];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const reach = Math.max(r.width * 0.4, 26);
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(8 + (i % 3) * 3, '#FFE8F8'), head, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 16}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 480, delay: (i * 31) % 70, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
