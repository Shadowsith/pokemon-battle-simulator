import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The magenta orb gathers on the caster for `GATHER` ms; the splash lands at `HIT` ms. */
const GATHER = 600;
const HIT = 800;

/**
 * Wring Out, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/3/3c/Auswringen_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/0/01/Auswringen_Gen5.png
 *
 * A magenta-purple energy ball swells on the user (0-0.6 s) while it glows
 * pink, then lashes out at the target (0.6-0.8 s) and bursts on it in a big
 * magenta splash (0.8 s): widening puddle rings at its feet and droplets
 * scattering off (0.8-1.45 s). The target flashes pink and shakes.
 */
export class WringOut {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const size = Math.max(Math.max(lr.width, lr.height) * (0.55 + v.power), 42);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const effects: Promise<void>[] = [
      Fx.glow(launchEl, 'sepia(1) saturate(6) hue-rotate(280deg) brightness(1.3) drop-shadow(0 0 9px #FF6AE0)', GATHER),
      // The energy ball swelling on the user.
      Fx.spawn(fxEl, Fx.box(size, size, 'border-radius:50%;background:radial-gradient(circle at 42% 38%,#FFD8F8 0 14%,#F05AD0 42%,#B02AA0 70%,#B02AA000 80%);box-shadow:0 0 16px #F05AD0'), launch, [
        { transform: 'scale(.2)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1, offset: GATHER / HIT },
        { transform: `translate(${dx * 0.6}px,${dy * 0.6}px) scale(1.1)`, opacity: 1, offset: 0.9 },
        { transform: `translate(${dx}px,${dy}px) scale(.6)`, opacity: 0 }
      ], { duration: HIT + 300, easing: 'ease-in-out' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FF5AD0', 0.75);
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, Fx.box(size * 1.5, size * 1.5, 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 10%,#FFB0EC 34%,#F05AD088 56%,#F05AD000 74%)'), target, [
          { transform: 'scale(.25)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1.45)', opacity: 0 }
        ], { duration: 480, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.1, '#E04AC8', '#FFC0F0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.15) rotate(20deg)', opacity: 0 }
        ], { duration: 380, delay: 40, easing: 'ease-out' }),
        // The splash puddle spreading at the target's feet.
        FxEffects.groundRipples(fxEl, { x: target.x, y: target.y + tr.height * 0.42 }, Math.max(tr.width * 1.1, 70), ['#F05AD0', '#FFB0EC'], 3, 120, 600)
      ];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.25;
        const reach = Math.max(tr.width * 0.7, 46);
        parts.push(Fx.spawn(fxEl, Fx.box(6 + (i % 3) * 2, 6 + (i % 2) * 2, 'border-radius:50% 50% 45% 55%;background:radial-gradient(circle at 35% 30%,#FFD0F4,#E04AC8 65%,#A02A90);box-shadow:0 0 4px #F05AD0'), target, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 12}px) scale(1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 + 12}px) scale(.6)`, opacity: 0 }
        ], { duration: 600, delay: 50 + (i * 29) % 80, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
