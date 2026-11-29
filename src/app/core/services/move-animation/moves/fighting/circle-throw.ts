import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The sphere grabs the target at `GRAB` (ms), the whirl runs until `FLING` (ms). */
const GRAB = 300;
const FLING = 750;

/**
 * Circle Throw, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/f/ff/%C3%9Cberkopfwurf_Gen5.png
 *
 * The user darts in (0-0.3 s) and a blue energy sphere closes around the
 * target (0-0.3 s). The target is whirled around in a circle inside the
 * sphere (0.3-0.75 s - it moves along a path, keeping its facing), then
 * hurled away with a white flash (0.75-1.05 s); the move resolver switches
 * it out, so it slides back home afterwards (1.05-1.4 s).
 */
export class CircleThrow {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const lbase = launchEl.style.transform;
    const tbase = targetEl.style.transform;
    const size = Math.max(tr.width * 1.15, 70);
    const W = fieldEl.clientWidth;

    // Dart in and back.
    const dart = Fx.anim(launchEl, [
      { transform: `${lbase} translate(0,0)` },
      { transform: `${lbase} translate(${v.dir * Math.abs(target.x - launch.x) * 0.4}px,0)`, offset: 0.35 },
      { transform: `${lbase} translate(0,0)` }
    ], { duration: 700, easing: 'ease-out', fill: 'none' });

    // The blue sphere closing around the target.
    const sphere = Fx.box(size, size, 'border-radius:50%;background:radial-gradient(circle,#BFE4FF00 40%,#7AC8FF55 62%,#4AA8FFcc 78%,#BFE4FFee 92%,#7AC8FF00 100%);box-shadow:0 0 18px #4AA8FFaa');
    Fx.place(sphere, target);
    fxEl.appendChild(sphere);
    const close = Fx.anim(sphere, [
      { transform: 'scale(1.5)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1 }
    ], { duration: GRAB, easing: 'ease-out', fill: 'forwards' });

    // Whirl: target and sphere run one circle around the midpoint (translate along a path, no turning).
    const c: Point = { x: (launch.x + target.x) / 2, y: (launch.y + target.y) / 2 };
    const rx = Math.max(Math.abs(target.x - launch.x) * 0.42, 46);
    const ry = rx * 0.45;
    const steps = 24;
    const ox = c.x - target.x;
    const oy = c.y - target.y;
    const whirlFrames: Keyframe[] = [];
    const sphereFrames: Keyframe[] = [];
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      whirlFrames.push({ transform: `${tbase} translate(${ox + Math.cos(a) * rx}px,${oy + Math.sin(a) * ry}px)` });
      sphereFrames.push({ transform: `translate(${ox + Math.cos(a) * rx}px,${oy + Math.sin(a) * ry}px)` });
    }
    const whirlT = Fx.anim(targetEl, whirlFrames, { duration: FLING - GRAB, delay: GRAB, easing: 'linear', fill: 'none' });
    const whirlS = Fx.anim(sphere, sphereFrames, { duration: FLING - GRAB, delay: GRAB, easing: 'linear', fill: 'none' });

    // The fling: white flash, speed streaks, target hurled away, then home (resolver switches it out).
    const fling = Fx.wait(FLING).then(() => {
      Fx.flash(targetEl, '#ffffff', 0.8);
      const span = Math.max(W * 0.4, 180);
      const streaks: Promise<void>[] = [];
      for (let i = 0; i < 5; i++) {
        const len = span * (0.4 + Math.random() * 0.3);
        const streak = Fx.box(len, 4, `border-radius:2px;background:linear-gradient(${v.dir > 0 ? 90 : 270}deg,#7AC8FF00,#BFE4FF);box-shadow:0 0 5px #7AC8FF`);
        streaks.push(Fx.spawn(fxEl, streak, { x: target.x, y: target.y + (i - 2) * 8 }, [
          { transform: 'translate(0,0) scaleX(.3)', opacity: 0 },
          { transform: `translate(${v.dir * span * 0.4}px,${(i - 2) * 4}px) scaleX(1)`, opacity: 0.9, offset: 0.4 },
          { transform: `translate(${v.dir * span}px,${(i - 2) * 8}px) scaleX(.5)`, opacity: 0 }
        ], { duration: 340, easing: 'linear' }));
      }
      const away = Fx.anim(targetEl, [
        { transform: `${tbase} translate(0,0)` },
        { transform: `${tbase} translate(${v.dir * span}px,${-14}px)`, opacity: 0.9 },
        { transform: `${tbase} translate(${v.dir * span}px,${-14}px)`, opacity: 0, offset: 0.8 }
      ], { duration: 320, easing: 'ease-in', fill: 'none' }).then(() => {
        targetEl.style.opacity = '';
        return Fx.anim(targetEl, [
          { transform: `${tbase} translate(${v.dir * span}px,${-14}px)`, opacity: 0 },
          { transform: `${tbase} translate(0,0)`, opacity: 1 }
        ], { duration: 350, easing: 'ease-out', fill: 'none' });
      });
      const pop = Fx.spawn(fxEl, FxGlyphs.sparkStar(Math.max(tr.width * 0.5, 34), '#ffffff'), target, [
        { transform: 'scale(0) rotate(0deg)', opacity: 0 },
        { transform: 'scale(1.3) rotate(45deg)', opacity: 1, offset: 0.4 },
        { transform: 'scale(0) rotate(90deg)', opacity: 0 }
      ], { duration: 420, easing: 'ease-out' });
      return Promise.all([...streaks, away, pop]).then(() => void 0);
    });
    await Promise.all([dart, close, whirlT, whirlS, fling]);
    await Fx.anim(sphere, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: 'ease-in', fill: 'forwards' }).then(() => sphere.remove());
  }
}
