import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The buzzing ring reaches the target at `HIT` (ms); the Sp. Atk drop follows. */
const HIT = 700;
const BUZZ = '#BFE8FF';
const SPARK = '#FFE04A';

/**
 * Struggle Bug, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/9/93/K%C3%A4fertrutz_Gen5.png
 *
 * A white-blue buzzing ring pulses out of the user and travels to the
 * target (0.15-0.7 s, hit at 0.7 s); yellow sparks burst over it
 * (0.7-1.2 s) while it flashes and shakes. Then its Sp. Atk drops: blue
 * stat-down bubbles drift down over it (1.2-2.1 s).
 */
export class StruggleBug {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const effects: Promise<void>[] = [];

    // Buzzing rings pulse out and travel to the target.
    for (let i = 0; i < 3; i++) {
      const s = 44 + i * 24;
      effects.push(
        Fx.spawn(fxEl, Fx.box(s, s * 0.7, `border-radius:50%;border:${4 - i}px solid ${BUZZ};box-shadow:0 0 8px ${BUZZ}`), launch, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5}px) scale(1.2) rotate(90deg)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy}px) scale(1.8) rotate(180deg)`, opacity: 0 }
        ], { duration: HIT + 300, delay: 150 + i * 100, easing: 'ease-out' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, SPARK, 0.7);
    Fx.shake(targetEl, 6);

    // Yellow sparks burst over the target.
    const tr = Fx.rect(targetEl);
    for (let i = 0; i < 10; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(8 + Math.random() * 7, SPARK), { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.5, y: target.y - tr.height * (0.1 + Math.random() * 0.5) }, [
          { transform: 'scale(0)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: `translate(${(Math.random() * 2 - 1) * 24}px,${14 + Math.random() * 18}px) scale(.4)`, opacity: 0 }
        ], { duration: 500, delay: i * 40, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
    await FxEffects.blueStatDrop(refs, target);
  }
}
