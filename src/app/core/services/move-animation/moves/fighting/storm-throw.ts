import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The target is slammed back to the ground at `HIT` (ms). */
const HIT = 700;
const PURPLE = '#B070E0';

/**
 * Storm Throw, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/6/6b/Bergsturm_Gen5.png
 *
 * The user darts in and grabs the target (0-0.4 s), lifts it into the air
 * (0.4-0.55 s), then slams it back down (hit at 0.7 s): a dust cloud billows
 * out, purple impact rings spread over the ground and yellow sparks fly,
 * the whole field shakes (0.7-1.5 s).
 */
export class StormThrow {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const dart = FxEffects.dart(launchEl, v.dir);
    await Fx.wait(300);

    // The target is lifted into the air (translate only).
    const to = targetEl.style.transform;
    const lift = Fx.anim(targetEl, [
      { transform: `${to} translateY(0)` },
      { transform: `${to} translateY(${-tr.height * 0.8}px)`, offset: 0.55 },
      { transform: `${to} translateY(0)`, offset: 1 }
    ], { duration: HIT + 100, easing: 'ease-in', fill: 'none' });

    await Fx.wait(HIT);
    Fx.flash(targetEl, PURPLE, 0.7);
    Fx.shake(targetEl, 9);
    Fx.shakeField(fieldEl, 0.8);

    const parts: Promise<void>[] = [dart, lift];
    // Dust cloud billowing out of the slam.
    parts.push(FxEffects.smokeCloud(fxEl, { x: target.x, y: target.y + tr.height * 0.3 }, tr.width * 1.5, tr.height * 0.55, ['#C8B8E0', '#8A7AA8'], 9, 800, 500));
    // Purple impact rings spread over the ground.
    parts.push(FxEffects.groundRipples(fxEl, { x: target.x, y: target.y + tr.height * 0.45 }, tr.width * 1.8, [PURPLE, '#E0C8FF'], 4, 130, 700));
    // Yellow sparks fly off.
    for (let i = 0; i < 8; i++) {
      parts.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(8 + Math.random() * 6, '#FFE04A'), { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.4, y: target.y }, [
          { transform: 'translate(0,0) scale(.3)', opacity: 1 },
          { transform: `translate(${(Math.random() * 2 - 1) * 80}px,${-20 - Math.random() * 50}px) scale(1)`, opacity: 0 }
        ], { duration: 550, easing: 'ease-out' })
      );
    }
    await Promise.all(parts);
  }
}
