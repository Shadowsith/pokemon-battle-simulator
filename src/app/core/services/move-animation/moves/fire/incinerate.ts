import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The fire jet reaches the target and the flame pillars erupt at `HIT` (ms). */
const HIT = 700;

/**
 * Incinerate, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/8/88/Ein%C3%A4schern_Gen5.png
 *
 * A stream of fire shoots from the user to the target (0-0.7 s, hit at
 * 0.7 s): tall flame pillars erupt on the target (0.7-1.4 s) while it
 * flashes red and shakes, then dark grey smoke rises off it and it stays
 * charred red (1.4-2.0 s).
 */
export class Incinerate {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const from: Point = { x: launch.x + v.dir * lr.width * 0.3, y: launch.y };
    const dx = target.x - from.x;
    const dy = target.y - from.y;

    // The fire jet streams from the user to the target.
    const effects: Promise<void>[] = [];
    for (let i = 0; i < 12; i++) {
      const puff = FxGlyphs.firePuff(16 + Math.random() * 14, 'hot');
      effects.push(
        Fx.spawn(fxEl, puff, from, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5}px) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy}px) scale(1.2)`, opacity: 0 }
        ], { duration: HIT, delay: i * 28, easing: 'linear' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, '#FF6A2A', 0.8);
    Fx.shake(targetEl, 7);

    // Tall flame pillars erupt on the target.
    for (let i = 0; i < 5; i++) {
      const h = tr.height * (0.9 + Math.random() * 0.5);
      const pillar = Fx.box(tr.width * 0.22, h, 'left:0;bottom:0;border-radius:40% 40% 20% 20%;background:linear-gradient(0deg,#FF5A1A,#FFB03A 55%,#FFE07A 85%,#FFE07A00);filter:blur(1px)');
      const wrap = Fx.box(tr.width, h, 'transform-origin:50% 100%');
      wrap.appendChild(pillar);
      effects.push(
        Fx.spawn(fxEl, wrap, { x: target.x + (i - 2) * tr.width * 0.18, y: target.y + tr.height * 0.2 }, [
          { transform: 'scaleY(0)', opacity: 0 },
          { transform: 'scaleY(1)', opacity: 1, offset: 0.35 },
          { transform: 'scaleY(1)', opacity: 1, offset: 0.7 },
          { transform: 'scaleY(1.05)', opacity: 0 }
        ], { duration: 700, delay: i * 60, easing: 'ease-out' })
      );
    }
    // Dark smoke rises off the charred target.
    effects.push(FxEffects.smokeCloud(fxEl, { x: target.x, y: target.y - tr.height * 0.2 }, tr.width * 1.1, tr.height * 0.9, ['#3A3A44', '#6A6A78'], 8, 800, 500));
    effects.push(
      Fx.anim(targetEl, [
        { filter: 'none' },
        { filter: 'sepia(1) saturate(6) hue-rotate(-30deg) brightness(.7)', offset: 0.3 },
        { filter: 'sepia(1) saturate(6) hue-rotate(-30deg) brightness(.7)', offset: 0.7 },
        { filter: 'none' }
      ], { duration: 900, fill: 'none' })
    );
    await Promise.all(effects);
  }
}
