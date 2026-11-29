import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The orb swells for `SWELL` ms, flies to the target by `HIT` ms. */
const SWELL = 600;
const HIT = 900;

/**
 * Electro Ball, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/4/4b/Elektroball_Gen5.png
 *
 * A yellow electric orb crackling with bolts swells over the user
 * (0-0.6 s), then shrinks and is lobbed at the target in an arc
 * (0.6-0.9 s). It bursts on the target in a yellow electric explosion
 * (0.9-1.45 s) while bolts crackle round it; the target flashes yellow
 * and shakes.
 */
export class ElectroBall {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const size = Math.max(Math.max(lr.width, lr.height) * (0.6 + v.power * 0.5), 46);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const orb = Fx.box(size, size, 'border-radius:50%;background:radial-gradient(circle at 42% 38%,#FFFFFF 0 16%,#F8FF9A 38%,#F4D820 64%,#C8A80800 80%);box-shadow:0 0 18px #F4E83A');
    const effects: Promise<void>[] = [
      Fx.glow(launchEl, 'sepia(1) saturate(6) hue-rotate(10deg) brightness(1.35) drop-shadow(0 0 9px #F4E83A)', SWELL),
      Fx.spawn(fxEl, orb, { x: launch.x, y: launch.y - lr.height * 0.2 }, [
        { transform: 'scale(.2)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1, offset: SWELL / (HIT + 400) },
        { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 60}px) scale(.55)`, opacity: 1, offset: (HIT - 150) / (HIT + 400) },
        { transform: `translate(${dx}px,${dy}px) scale(.7)`, opacity: 1, offset: HIT / (HIT + 400) },
        { transform: `translate(${dx}px,${dy}px) scale(1)`, opacity: 0 }
      ], { duration: HIT + 400, easing: 'ease-in-out' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#F4FF6A', 0.8);
      Fx.shake(targetEl, 6);
      const stop = FxEffects.crackleOver(fxEl, target, Math.max(tr.width, tr.height) * 1.05, '#F4FF6A');
      setTimeout(stop, 600);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, Fx.box(size * 1.2, size * 1.2, 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 14%,#F8FF9A 36%,#F4D82088 60%,#F4D82000 76%)'), target, [
          { transform: 'scale(.25)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1.5)', opacity: 0 }
        ], { duration: 500, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.05, '#F4E83A', '#FFFBE0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(24deg)', opacity: 0 }
        ], { duration: 380, delay: 40, easing: 'ease-out' })
      ];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.25;
        const reach = Math.max(tr.width * 0.65, 42);
        parts.push(Fx.spawn(fxEl, FxGlyphs.boltGlyph('#F8F06A', 13 + (i % 3) * 4), target, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 16}px) scale(.6)`, opacity: 0 }
        ], { duration: 540, delay: 60 + (i * 31) % 80, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => Fx.wait(300));
    }));
    await Promise.all(effects);
  }
}
