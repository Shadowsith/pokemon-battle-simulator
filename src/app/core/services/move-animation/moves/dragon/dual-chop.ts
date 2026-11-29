import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The two chops land at `HITS` (ms). */
const HITS = [380, 620];

/**
 * Dual Chop, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/a/aa/Doppelhieb_Gen5.png
 *
 * The user darts in (0-0.25 s) and chops the target twice with dark
 * striking hands from alternating angles (hits at 0.38 s and 0.62 s). Each
 * chop lands with a yellow-white spiky burst, sparkles and orange specks at
 * a different spot on the target, which flashes and shakes per hit.
 */
export class DualChop {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const size = Math.max(tr.width * 0.5, 32);

    const dart = Fx.anim(launchEl, [
      { transform: `${base} translate(0,0)` },
      { transform: `${base} translate(${v.dir * Math.abs(target.x - launch.x) * 0.45}px,0)`, offset: 0.4 },
      { transform: `${base} translate(0,0)` }
    ], { duration: 750, easing: 'ease-out', fill: 'none' });

    const effects: Promise<void>[] = [dart];
    HITS.forEach((hit, i) => {
      const side = i === 0 ? -1 : 1;
      const at: Point = { x: target.x + side * tr.width * 0.18, y: target.y - tr.height * (0.18 - i * 0.1) };
      effects.push(Fx.wait(hit - 140).then(() => {
        // The dark chop hand swinging in from the user's side.
        const hand = FxGlyphs.chopHandGlyph(size);
        const fromX = -v.dir * tr.width * 0.9;
        return Fx.spawn(fxEl, hand, at, [
          { transform: `translate(${fromX}px,0) rotate(${-v.dir * 30}deg) scale(1.1)`, opacity: 0 },
          { transform: 'translate(0,0) rotate(0deg) scale(1)', opacity: 1 }
        ], { duration: 140, easing: 'ease-in' });
      }));
      effects.push(Fx.wait(hit).then(() => {
        Fx.flash(targetEl, '#FFF2A0', 0.6);
        Fx.shake(targetEl, 5);
        const parts: Promise<void>[] = [
          Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.15, '#FFE04A', '#FFFBE0', '#ffffff'), at, [
            { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
            { transform: 'scale(1.2) rotate(20deg)', opacity: 0 }
          ], { duration: 340, easing: 'ease-out' })
        ];
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + i;
          const reach = Math.max(tr.width * 0.5, 32);
          parts.push(Fx.spawn(fxEl, Fx.box(4 + (k % 3), 4 + (k % 2), 'border-radius:50%;background:#FFA030;box-shadow:0 0 3px #FFC060'), at, [
            { transform: 'translate(0,0) scale(.4)', opacity: 0 },
            { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1)`, opacity: 1, offset: 0.4 },
            { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 + 10}px) scale(.5)`, opacity: 0 }
          ], { duration: 460, delay: (k * 27) % 60, easing: 'ease-out' }));
        }
        return Promise.all(parts).then(() => void 0);
      }));
    });
    await Promise.all(effects);
  }
}
