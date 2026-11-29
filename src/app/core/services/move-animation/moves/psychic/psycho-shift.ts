import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The pink orb swells on the target for `SWELL` ms, flies to the user by `HIT` ms. */
const SWELL = 600;
const HIT = 1000;

/**
 * Psycho Shift, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/9/96/Psybann_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/4/45/Psybann_Gen5.png
 *
 * A pink-magenta energy orb swells over the target (0-0.6 s) while it glows
 * pink. The orb then shrinks, arcs over to the user (0.6-1.0 s) and bursts on
 * it in a violet flash with purple sparkles (1.0-1.5 s) - the user now
 * carries the target's status. The user flashes violet.
 */
export class PsychoShift {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const size = Math.max(tr.width * 0.85, 56);
    const dx = launch.x - target.x;
    const dy = launch.y - target.y;

    const orb = Fx.box(size, size, 'border-radius:50%;background:radial-gradient(circle at 42% 38%,#FFFFFF 0 12%,#FF9AE8 40%,#E04AC8 68%,#C030A800 80%);box-shadow:0 0 16px #F06AE0');
    const effects: Promise<void>[] = [
      Fx.glow(targetEl, 'sepia(.8) saturate(4) hue-rotate(280deg) brightness(1.15) drop-shadow(0 0 8px #F06AE0)', SWELL + 200),
      Fx.spawn(fxEl, orb, target, [
        { transform: 'scale(.2)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1, offset: SWELL / (HIT + 450) },
        { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 30}px) scale(.55)`, opacity: 1, offset: HIT / (HIT + 450) },
        { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: 0 }
      ], { duration: HIT + 450, easing: 'ease-in-out' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(launchEl, '#D06AFF', 0.75);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 0.95, '#C05AFF', '#E8C0FF', '#ffffff'), launch, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.15) rotate(20deg)', opacity: 0 }
        ], { duration: 400, easing: 'ease-out' })
      ];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const reach = size * 0.75;
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(10 + (i % 3) * 4, i % 2 ? '#D08AFF' : '#F0C8FF'), launch, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 14}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 500, delay: (i * 29) % 70, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
