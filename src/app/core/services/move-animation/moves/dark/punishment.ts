import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The pink crescent swings down and lands at `HIT` (ms). */
const HIT = 600;

/**
 * Punishment, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/9/99/Strafattacke_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/1/10/Strafattacke_Gen5.png
 *
 * A glowing pink crescent blade appears above the target (0-0.25 s) and
 * swings down onto it in an arc (0.25-0.6 s, hit at 0.6 s). The blade bursts
 * into pink shards that scatter round the target (0.6-1.25 s) while it
 * flashes pink and shakes.
 */
export class Punishment {
  static async play(refs: BattleStageRefs, target: Point, v: MoveVisual) {
    const { fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const size = Math.max(r.width * (0.75 + v.power), 52);
    const top: Point = { x: target.x + r.width * 0.15, y: target.y - r.height * 0.85 };

    // The crescent: a ring segment (only top/right borders painted), glowing pink.
    const crescent = Fx.box(size, size, `border-radius:50%;box-sizing:border-box;border:${Math.max(size * 0.16, 8)}px solid transparent;border-top-color:#FF7AE0;border-right-color:#FF9AEC;filter:drop-shadow(0 0 8px #FF6AD8)`);
    const effects: Promise<void>[] = [
      Fx.spawn(fxEl, crescent, top, [
        { transform: 'scale(.3) rotate(-40deg)', opacity: 0 },
        { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.4 },
        // Swing down onto the target.
        { transform: `translate(${target.x - top.x}px,${target.y - top.y - size * 0.1}px) scale(1.05) rotate(160deg)`, opacity: 1, offset: HIT / 1300 },
        { transform: `translate(${target.x - top.x}px,${target.y - top.y + size * 0.15}px) scale(.9) rotate(200deg)`, opacity: 0 }
      ], { duration: 1300, easing: 'ease-in' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FF7AE0', 0.7);
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.1, '#FF6AD8', '#FFC0F0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(18deg)', opacity: 0 }
        ], { duration: 400, easing: 'ease-out' })
      ];
      // Pink shards scatter off the hit.
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.3;
        const reach = Math.max(r.width * 0.7, 48);
        const shard = Fx.box(4 + (i % 3) * 2, 9 + (i % 2) * 4, 'border-radius:1px;background:linear-gradient(180deg,#FFC0F0,#FF5AD0);box-shadow:0 0 4px #FF8AE8');
        parts.push(Fx.spawn(fxEl, shard, target, [
          { transform: 'translate(0,0) rotate(0deg) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.45 - 10}px) rotate(${120 + i * 30}deg) scale(1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.6 + 18}px) rotate(${260 + i * 30}deg) scale(.7)`, opacity: 0 }
        ], { duration: 600, delay: (i * 27) % 80, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
