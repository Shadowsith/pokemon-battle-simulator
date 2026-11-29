import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { DIM_BACKDROP } from '../../animation.constants';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The shadow claw lashes out at `HIT` (ms); the scene clears by `END` (ms). */
const HIT = 550;
const END = 1250;

/**
 * Shadow Sneak, after the Gen 4 / Gen 5 animation:
 * - Gen 4 (DP): https://www.pokewiki.de/images/d/da/Schattensto%C3%9F_DP.png
 * - Gen 4 (PtHGSS): https://www.pokewiki.de/images/9/97/Schattensto%C3%9F_PtHGSS.png
 * - Gen 5: https://www.pokewiki.de/images/f/f8/Schattensto%C3%9F_Gen5.png
 *
 * The scene darkens (0-0.2 s). The user lunges forward out of the dark
 * (0.2-0.45 s) and a long shadow claw lashes across the ground onto the
 * target (0.45-0.55 s, hit at 0.55 s): the target blacks out into a shadow
 * silhouette with a dark burst and shadow wisps (0.55-0.95 s), then comes
 * back and the scene clears (0.95-1.25 s).
 */
export class ShadowSneak {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const dim = Fx.backdrop(fieldEl, DIM_BACKDROP);
    const effects: Promise<void>[] = [
      Fx.anim(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' }),
      // Priority lunge: quick dart toward the target and back.
      Fx.anim(launchEl, [
        { transform: `${base} translate(0,0)` },
        { transform: `${base} translate(${v.dir * Math.abs(dx) * 0.4}px,${dy * 0.25}px)`, offset: 0.45 },
        { transform: `${base} translate(0,0)` }
      ], { duration: 500, easing: 'ease-out', fill: 'none' })
    ];
    // A long dark shadow tendril stretches along the ground from the user to the target.
    const len = Math.max(Math.abs(dx) * 0.8, 90);
    const tendril = Fx.box(len, 10, `border-radius:6px;background:linear-gradient(${v.dir > 0 ? 90 : 270}deg,#1E1230ee,#4A2E7Acc 60%,#1E123000);filter:blur(1.5px)`);
    effects.push(Fx.spawn(fxEl, tendril, { x: launch.x + dx * 0.1, y: launch.y + tr.height * 0.32 }, [
      { transform: 'translate(0,0) scaleX(.15)', opacity: 0 },
      { transform: `translate(${dx * 0.4}px,${dy * 0.3}px) scaleX(1)`, opacity: 1, offset: HIT / 700 },
      { transform: `translate(${dx * 0.45}px,${dy * 0.3}px) scaleX(.7)`, opacity: 0 }
    ], { duration: 700, delay: 250, easing: 'ease-in' }));
    // The shadow claw slashes the target.
    effects.push(Fx.wait(380).then(() => FxEffects.clawMark(fxEl, target, Math.max(tr.width * 0.8, 60), -v.dir * 35, { glow: ['#4A2E7A', '#9A6AE8'] })));
    effects.push(Fx.wait(HIT).then(() => {
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        Fx.anim(targetEl, [{ filter: 'none' }, { filter: 'brightness(.18) saturate(.4)', offset: 0.25 }, { filter: 'brightness(.18) saturate(.4)', offset: 0.7 }, { filter: 'none' }], { duration: 500, fill: 'none' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(Math.max(tr.width * 0.7, 44), '#2A1E44', '#6A4AA8', '#C8B0F0'), target, [
          { transform: 'scale(.4)', opacity: 1 },
          { transform: 'scale(1.15)', opacity: 0 }
        ], { duration: 380, easing: 'ease-out' }),
        FxEffects.smokeCloud(fxEl, target, tr.width * 0.8, tr.height * 0.7, ['#2A2238', '#17121F'], 7, 500, 200)
      ];
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
    await Fx.anim(dim, [{ opacity: 1 }, { opacity: 0 }], { duration: END - HIT - 150, easing: 'ease-in' });
    dim.remove();
  }
}
