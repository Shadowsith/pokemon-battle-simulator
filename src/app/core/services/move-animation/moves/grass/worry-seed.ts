import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The seed lands on the target's head at `HIT` (ms). */
const HIT = 550;

/**
 * Worry Seed, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/8/88/Sorgensamen_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/e/e6/Sorgensamen_Gen5.png
 *
 * A small brown seed is tossed from the user in a high arc and drops onto
 * the target's head (0-0.55 s). A white puff bursts over it (0.55 s) with
 * white sparkles popping off (0.55-1.1 s) while the target shakes - it now
 * has Insomnia.
 */
export class WorrySeed {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const head: Point = { x: target.x, y: target.y - r.height * 0.38 };
    const dx = head.x - launch.x;
    const dy = head.y - launch.y;

    const seed = Fx.box(10, 14, 'border-radius:50% 50% 50% 50% / 60% 60% 40% 40%;background:radial-gradient(circle at 38% 32%,#C8A878,#8A6A3A 60%,#5A4020);box-shadow:0 0 3px #3A2A1088');
    const effects: Promise<void>[] = [
      Fx.spawn(fxEl, seed, launch, [
        { transform: 'translate(0,0) scale(.4) rotate(0deg)', opacity: 0 },
        { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 80}px) scale(1) rotate(240deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${dx}px,${dy}px) scale(1) rotate(480deg)`, opacity: 1 }
      ], { duration: HIT, easing: 'ease-in' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.shake(targetEl, 4);
      const parts: Promise<void>[] = [FxEffects.smokePuff(fxEl, head, Math.max(r.width * 0.6, 40))];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const reach = Math.max(r.width * 0.45, 30);
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(9 + (i % 3) * 3, '#ffffff'), head, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 6}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 14}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 500, delay: (i * 31) % 60, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
