import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';

/** The dark weight slams the target down at `HIT` (ms). */
const HIT = 550;
const DARK = '#2A1A3A';

/**
 * Quash, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/e/e6/Verz%C3%B6gerung_Gen5.png
 *
 * A big dark weight slams down onto the target from above (0.15-0.55 s,
 * hit at 0.55 s) with dark pressure lines radiating out; the target flashes
 * dark, shakes and is held down darkened (0.55-1.0 s), then the weight lifts
 * off and fades (1.0-1.4 s) - its move is pushed to last.
 */
export class Quash {
  static async play(refs: BattleStageRefs, _launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const w = Math.max(tr.width * 0.9, 56);

    // The weight: a dark slab slamming down from above.
    const weight = Fx.box(w, w * 0.45, `border-radius:18%;background:linear-gradient(180deg,#4A3A5A,${DARK});box-shadow:0 6px 14px #000000aa`);
    const parts: Promise<void>[] = [
      Fx.spawn(fxEl, weight, { x: target.x, y: target.y - tr.height * 0.9 }, [
        { transform: 'translateY(0) scaleY(1)', opacity: 0 },
        { transform: `translateY(${tr.height * 0.9}px) scaleY(1)`, opacity: 1, offset: HIT / 1400 },
        { transform: `translateY(${tr.height * 0.9}px) scaleY(1)`, opacity: 1, offset: 0.75 },
        { transform: 'translateY(-30px) scaleY(1.1)', opacity: 0 }
      ], { duration: 1400, easing: 'ease-in' })
    ];
    await Fx.wait(HIT);
    Fx.flash(targetEl, DARK, 0.8);
    Fx.shake(targetEl, 7);

    // Dark pressure lines radiate out; the target is held down darkened.
    for (let i = 0; i < 8; i++) {
      const deg = (i / 8) * 360 + 22;
      const len = tr.width * (0.5 + Math.random() * 0.3);
      const line = Fx.box(len, 3, 'transform-origin:0 50%;background:linear-gradient(90deg,#2A1A3A,#2A1A3A00)');
      parts.push(
        Fx.spawn(fxEl, line, target, [
          { transform: `rotate(${deg}deg) translateX(0)`, opacity: 0 },
          { transform: `rotate(${deg}deg) translateX(${tr.width * 0.3}px)`, opacity: 1, offset: 0.4 },
          { transform: `rotate(${deg}deg) translateX(${tr.width * 0.3 + len}px)`, opacity: 0 }
        ], { duration: 500, easing: 'ease-out' })
      );
    }
    parts.push(
      Fx.anim(targetEl, [
        { filter: 'none' },
        { filter: 'brightness(.45) saturate(.6) sepia(1) hue-rotate(230deg)', offset: 0.2 },
        { filter: 'brightness(.45) saturate(.6) sepia(1) hue-rotate(230deg)', offset: 0.7 },
        { filter: 'none' }
      ], { duration: 900, fill: 'none' })
    );
    await Promise.all(parts);
  }
}
