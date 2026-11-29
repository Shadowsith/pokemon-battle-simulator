import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The explosion engulfs the user by `BOOM` (ms); the dark orb lands at `HIT` (ms). */
const BOOM = 600;
const HIT = 950;

/**
 * Final Gambit, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/8/8c/Wagemut_Gen5.png
 *
 * A huge orange-white explosion bursts all over the user (0-0.6 s) while
 * it glows white-hot. A dark energy orb then flies out of the blast to the
 * target (0.6-0.95 s) and bursts on it in a black-violet flash
 * (0.95-1.4 s); the target shakes hard. The user is left darkened -
 * it faints from the recoil (the move resolver handles that).
 */
export class FinalGambit {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const size = Math.max(Math.max(lr.width, lr.height) * (0.9 + v.power * 0.3), 70);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const effects: Promise<void>[] = [
      // The user flares white-hot, then the explosion covers it.
      Fx.glow(launchEl, 'sepia(1) saturate(8) hue-rotate(-15deg) brightness(2.2) drop-shadow(0 0 14px #FFC040)', BOOM),
      Fx.spawn(fxEl, Fx.box(size * 1.6, size * 1.6, 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 18%,#FFE08A 40%,#FF8A2A88 62%,#FF6A1A00 78%)'), launch, [
        { transform: 'scale(.2)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1, offset: BOOM / 1400 },
        { transform: 'scale(1.35)', opacity: 0 }
      ], { duration: 1400, easing: 'ease-out' }),
      Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.3, '#FF9A2A', '#FFE8B0', '#ffffff'), launch, [
        { transform: 'scale(.4) rotate(0deg)', opacity: 1, offset: BOOM / 1400 },
        { transform: 'scale(1.3) rotate(25deg)', opacity: 0 }
      ], { duration: 700, delay: BOOM - 150, easing: 'ease-out' })
    ];
    // The dark orb of the user's remaining HP flies to the target.
    effects.push(Fx.wait(BOOM).then(() => {
      const orb = Fx.box(30, 30, 'border-radius:50%;background:radial-gradient(circle at 40% 35%,#8A6AE8,#3A2A6A 60%,#1A1030);box-shadow:0 0 12px #6A4AE8');
      return Fx.spawn(fxEl, orb, launch, [
        { transform: 'translate(0,0) scale(.4)', opacity: 0 },
        { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 46}px) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px,${dy}px) scale(1.2)`, opacity: 1 }
      ], { duration: HIT - BOOM, easing: 'ease-in' });
    }));
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#B08AFF', 0.75);
      Fx.shake(targetEl, 8);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, Fx.box(Math.max(tr.width, 60), Math.max(tr.width, 60), 'border-radius:50%;background:radial-gradient(circle,#E8D8FF 0 12%,#8A5CFF66 42%,#4A2AA800 72%)'), target, [
          { transform: 'scale(.25)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1.45)', opacity: 0 }
        ], { duration: 480, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(Math.max(tr.width * 0.8, 50), '#6A4AE8', '#C8B0FF', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(20deg)', opacity: 0 }
        ], { duration: 400, delay: 40, easing: 'ease-out' })
      ];
      return Promise.all(parts).then(() => void 0);
    }));
    // The user faints: it darkens and slumps (position/filter only).
    effects.push(Fx.wait(HIT + 100).then(() =>
      Fx.anim(launchEl, [
        { filter: 'none' },
        { filter: 'brightness(.25) saturate(.3)', offset: 0.6 },
        { filter: 'brightness(.25) saturate(.3)' }
      ], { duration: 500, fill: 'none' })
    ));
    await Promise.all(effects);
  }
}
