import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The tail swipe lands at `HIT` (ms); the target is flung away right after. */
const HIT = 500;

/**
 * Dragon Tail, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/e/e2/Drachenrute_Gen5.png
 *
 * The user lashes its tail across the target in a wide sweep (0-0.5 s, hit
 * at 0.5 s): a yellow burst and sparkles pop on the target (0.5-0.9 s)
 * while it flashes and shakes. The blow sends it flying back (0.55-0.85 s)
 * and a Poké Ball flash sucks it in - the move resolver switches it out, so
 * it slides back home afterwards (0.85-1.2 s).
 */
export class DragonTail {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const tbase = targetEl.style.transform;
    const W = fieldEl.clientWidth;
    const size = Math.max(tr.width * 0.55, 36);

    // The tail: a long tapered streak sweeping from the user's side onto the target.
    const len = Math.max(Math.abs(target.x - launch.x) * 0.75, 90);
    const tail = Fx.box(len, 9, `border-radius:6px;background:linear-gradient(${v.dir > 0 ? 90 : 270}deg,#3A2A1Acc,#C8B060 55%,#F4E0A0);box-shadow:0 0 8px #E8D080`);
    const effects: Promise<void>[] = [
      Fx.spawn(fxEl, tail, { x: launch.x, y: target.y + tr.height * 0.18 }, [
        { transform: `translate(0,0) rotate(${-v.dir * 24}deg) scaleX(.2)`, opacity: 0, transformOrigin: '0 50%' },
        { transform: `translate(${v.dir * len * 0.55}px,${-tr.height * 0.1}px) rotate(${v.dir * 6}deg) scaleX(1)`, opacity: 1, transformOrigin: '0 50%' }
      ], { duration: HIT, easing: 'ease-in' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FFE87A', 0.7);
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.2, '#FFD83A', '#FFF6C0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(22deg)', opacity: 0 }
        ], { duration: 380, easing: 'ease-out' })
      ];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const reach = Math.max(tr.width * 0.55, 36);
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(9 + (i % 3) * 3, '#FFE87A'), target, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 14}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 480, delay: (i * 29) % 60, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    // Flung away, Poké Ball flash, then home (the resolver switches the target out in between).
    effects.push(Fx.wait(HIT + 60).then(() => {
      const span = Math.max(W * 0.4, 180);
      const ball = FxGlyphs.pokeball(Math.max(tr.width * 0.5, 30));
      return Promise.all([
        Fx.spawn(fxEl, ball, target, [
          { transform: 'scale(0)', opacity: 0 },
          { transform: 'scale(1.1)', opacity: 1, offset: 0.4 },
          { transform: 'scale(1)', opacity: 0 }
        ], { duration: 400, easing: 'ease-out' }),
        Fx.anim(targetEl, [
          { transform: `${tbase} translate(0,0)`, opacity: 1 },
          { transform: `${tbase} translate(${v.dir * span}px,${-12}px)`, opacity: 0.85 },
          { transform: `${tbase} translate(${v.dir * span}px,${-12}px)`, opacity: 0, offset: 0.8 }
        ], { duration: 320, easing: 'ease-in', fill: 'none' }).then(() =>
          Fx.anim(targetEl, [
            { transform: `${tbase} translate(${v.dir * span}px,${-12}px)`, opacity: 0 },
            { transform: `${tbase} translate(0,0)`, opacity: 1 }
          ], { duration: 350, easing: 'ease-out', fill: 'none' })
        )
      ]).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
