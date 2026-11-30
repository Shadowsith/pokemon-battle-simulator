import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The hurled rock hits the target at `HIT` (ms); the rock rain slams it down at `SLAM` (ms). */
const HIT = 500;
const SLAM = 950;

/**
 * Smack Down, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/2/2c/Katapult_Gen5.png
 *
 * A big rock is hurled from the user at the target (0-0.5 s, hit at 0.5 s):
 * the target is knocked skyward and flashes. The scene turns dark blue and
 * amber rocks rain down on it (0.5-0.95 s), slamming it back to the ground at
 * 0.95 s in a dust cloud and field shake; the scene clears (1.35-1.9 s).
 * The target is grounded (Smack Down volatile).
 */
export class SmackDown {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const from: Point = { x: launch.x + v.dir * lr.width * 0.3, y: launch.y };
    const dx = target.x - from.x;
    const dy = target.y - from.y;

    // The rock is hurled at the target.
    const rock = FxGlyphs.rockChunk(Math.max(tr.width * 0.5, 36));
    const flight = Fx.spawn(fxEl, rock, from, [
      { transform: 'translate(0,0) rotate(0deg) scale(.5)', opacity: 0 },
      { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 60}px) rotate(180deg) scale(1)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px,${dy}px) rotate(360deg) scale(1.1)`, opacity: 1 }
    ], { duration: HIT, easing: 'ease-in' });
    await Fx.wait(HIT);
    Fx.flash(targetEl, '#FFB03A', 0.7);
    Fx.shake(targetEl, 7);

    // The target is knocked skyward (translate only).
    const to = targetEl.style.transform;
    const lift = Fx.anim(targetEl, [
      { transform: `${to} translateY(0)` },
      { transform: `${to} translateY(${-tr.height * 0.5}px)`, offset: 0.4 },
      { transform: `${to} translateY(0)` }
    ], { duration: SLAM - HIT + 200, easing: 'ease-in', fill: 'none' });

    // The scene turns dark blue and rocks rain down.
    const night = Fx.backdrop(fieldEl, 'background:linear-gradient(180deg,#0A1A3A,#1A3A6A 70%,#2A4A7A)');
    await Fx.anim(night, [{ opacity: 0 }, { opacity: 0.9 }], { duration: 200, easing: 'ease-out' });
    const parts: Promise<void>[] = [flight, lift];
    for (let i = 0; i < 10; i++) {
      parts.push(
        Fx.spawn(fxEl, FxGlyphs.rockChunk(10 + Math.random() * 14), { x: target.x + (Math.random() * 2 - 1) * tr.width, y: -20 - Math.random() * 60 }, [
          { transform: 'translateY(0) rotate(0deg)', opacity: 1 },
          { transform: `translateY(${tr.height * 1.6 + 40}px) rotate(${Math.random() * 360}deg)`, opacity: 1 }
        ], { duration: SLAM - HIT, delay: Math.random() * 250, easing: 'ease-in' })
      );
    }
    await Fx.wait(SLAM - HIT);
    Fx.shakeField(fieldEl, 0.8);
    Fx.shake(targetEl, 8);
    parts.push(FxEffects.smokeCloud(fxEl, { x: target.x, y: target.y + tr.height * 0.3 }, tr.width * 1.3, tr.height * 0.5, ['#C8C0B0', '#8A8272'], 8, 700, 400));
    await Promise.all(parts);
    await Fx.anim(night, [{ opacity: 0.9 }, { opacity: 0 }], { duration: 400, easing: 'ease-in' });
    night.remove();
  }
}
