import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The tail slaps land every `GAP` ms, the first at `FIRST` (ms). */
const FIRST = 400;
const GAP = 250;
const TAIL = '#7AD8F0';

/**
 * Tail Slap, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/5/57/Kehrschelle_Gen5.png
 *
 * A big blue-white tail sweeps across the target once per hit (2-5 hits,
 * `v.hits`, first at 0.4 s, then every 0.25 s) from alternating sides. Each
 * slap lands with a spiky burst and yellow sparks while the target flashes
 * and shakes (to ~1.9 s).
 */
export class TailSlap {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const n = Fx.clamp(v.hits || 2, 2, 5);
    const w = Math.max(tr.width * 1.15, 60);

    const effects: Promise<void>[] = [FxEffects.dart(launchEl, v.dir)];
    for (let i = 0; i < n; i++) {
      const at = FIRST + i * GAP;
      const side = i % 2 ? -v.dir : v.dir;
      // The tail sweeps in from one side and back out the other.
      const tail = Fx.box(w, w * 0.22, `border-radius:50% 50% 50% 50%;background:linear-gradient(90deg,${TAIL}00,${TAIL} 30%,#EAF8FF 55%,${TAIL} 80%,${TAIL}00);filter:blur(.5px)`);
      effects.push(
        Fx.spawn(fxEl, tail, { x: target.x - side * tr.width * 0.7, y: target.y - tr.height * (0.1 + (i % 3) * 0.2) }, [
          { transform: `translateX(0) scaleX(.4)`, opacity: 0 },
          { transform: `translateX(${side * tr.width * 0.7}px) scaleX(1)`, opacity: 1, offset: at / (FIRST + n * GAP + 500) },
          { transform: `translateX(${side * tr.width * 1.5}px) scaleX(.6)`, opacity: 0 }
        ], { duration: FIRST + n * GAP + 500, easing: 'ease-in-out' })
      );
      effects.push(
        Fx.wait(at).then(() => {
          Fx.flash(targetEl, '#EAF8FF', 0.6);
          Fx.shake(targetEl, 6);
          const parts: Promise<void>[] = [
            Fx.spawn(fxEl, FxGlyphs.spikyBurst(Math.max(tr.width * 0.6, 40), '#EAF8FF', TAIL, '#ffffff'), { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.2, y: target.y - tr.height * 0.2 }, [
              { transform: 'scale(.4) rotate(0deg)', opacity: 0.9 },
              { transform: 'scale(1.2) rotate(18deg)', opacity: 0 }
            ], { duration: 350, easing: 'ease-out' })
          ];
          for (let k = 0; k < 4; k++) {
            parts.push(
              Fx.spawn(fxEl, FxGlyphs.sparkStar(7 + Math.random() * 5, '#FFE04A'), target, [
                { transform: 'translate(0,0) scale(.3)', opacity: 1 },
                { transform: `translate(${(Math.random() * 2 - 1) * 50}px,${-12 - Math.random() * 26}px) scale(1)`, opacity: 0 }
              ], { duration: 400, easing: 'ease-out' })
            );
          }
          return Promise.all(parts).then(() => void 0);
        })
      );
    }
    await Promise.all(effects);
  }
}
