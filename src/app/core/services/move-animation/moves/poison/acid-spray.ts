import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The acid glob lands at `HIT` (ms); the stat drop follows from `DROP` (ms). */
const HIT = 500;
const DROP = 650;

/**
 * Acid Spray, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/8/8c/S%C3%A4urespeier_Gen5.png
 *
 * A green acid glob is spat from the user in an arc onto the target
 * (0-0.5 s, hit at 0.5 s) and bursts into a green splash with droplets
 * scattering off (0.5-1.05 s) while the target flashes green and shakes.
 * Then the target turns blue under stat-down bubbles - its Special Defense
 * drops sharply (0.65-1.55 s).
 */
export class AcidSpray {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const size = Math.max(tr.width * (0.45 + v.power * 0.5), 34);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const glob = Fx.box(size * 0.7, size * 0.7, 'border-radius:50% 50% 45% 55%;background:radial-gradient(circle at 38% 32%,#D8FFA0,#8AE83A 55%,#4AA818);box-shadow:0 0 8px #8AE83A');
    const effects: Promise<void>[] = [
      Fx.glow(launchEl, 'sepia(.8) saturate(4) hue-rotate(50deg) brightness(1.2) drop-shadow(0 0 6px #9AFF4A)', HIT),
      Fx.spawn(fxEl, glob, launch, [
        { transform: 'translate(0,0) scale(.3)', opacity: 0 },
        { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 70}px) scale(1)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${dx}px,${dy}px) scale(1.1)`, opacity: 1 }
      ], { duration: HIT, easing: 'ease-in' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#9AFF4A', 0.7);
      Fx.shake(targetEl, 5);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, Fx.box(size * 1.3, size * 1.3, 'border-radius:50%;background:radial-gradient(circle,#F4FFD0 0 14%,#B8FF5A 38%,#6AD82088 60%,#6AD82000 76%)'), target, [
          { transform: 'scale(.25)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1.5)', opacity: 0 }
        ], { duration: 500, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.05, '#7AE83A', '#D8FFA0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(22deg)', opacity: 0 }
        ], { duration: 380, delay: 40, easing: 'ease-out' })
      ];
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.2;
        const reach = Math.max(tr.width * 0.7, 46);
        parts.push(Fx.spawn(fxEl, Fx.box(5 + (i % 3) * 2, 6 + (i % 2) * 2, 'border-radius:50% 50% 45% 55%;background:radial-gradient(circle at 35% 30%,#D8FFA0,#6AD820 70%,#3A9A10);box-shadow:0 0 4px #8AE83A'), target, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 12}px) scale(1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 + 14}px) scale(.6)`, opacity: 0 }
        ], { duration: 560, delay: (i * 27) % 70, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    effects.push(Fx.wait(DROP).then(() => FxEffects.blueStatDrop(refs, target)));
    await Promise.all(effects);
  }
}
