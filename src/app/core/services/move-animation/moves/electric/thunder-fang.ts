import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';
import { ChompFx } from '../../chomp-fx';

/** The jaw snaps shut at `SNAP` (ms) (see `ChompFx.chomp`); the electric ball bursts right after. */
const SNAP = 450;

/**
 * Thunder Fang, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/7/70/Donnerzahn_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/f/f2/Donnerzahn_Gen5.png
 *
 * A huge white jaw opens over the target and snaps shut on it (0-0.45 s),
 * grinding once. A ball of yellow electricity bursts around the target
 * (0.45-1.0 s) while jagged bolts crackle round it, and glowing yellow
 * sparks scatter off it (0.5-1.2 s); the target flashes yellow and shakes.
 */
export class ThunderFang {
  static async play(refs: BattleStageRefs, target: Point) {
    const { fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const size = Math.max(r.width, 60);
    const effects: Promise<void>[] = [
      ChompFx.chomp(refs, target, { w: Math.max(r.width * 1.2, 84), tilt: 0, grinds: 1, rays: false }),
      Fx.wait(SNAP + 60).then(() => {
        const stop = FxEffects.crackleOver(fxEl, target, size * 1.1, '#F4FF6A');
        setTimeout(stop, 650);
        return Fx.wait(650);
      })
    ];
    effects.push(Fx.wait(SNAP).then(() => {
      Fx.flash(targetEl, '#F4FF6A', 0.8);
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        // The electric ball bursting around the target.
        Fx.spawn(fxEl, Fx.box(size * 1.25, size * 1.25, 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 14%,#F8FF9A 34%,#F4D820 58%,#F4D82000 74%);box-shadow:0 0 18px #F4FF6A'), target, [
          { transform: 'scale(.25)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1.5)', opacity: 0 }
        ], { duration: 520, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.05, '#F4E83A', '#FFFBE0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(24deg)', opacity: 0 }
        ], { duration: 380, delay: 50, easing: 'ease-out' })
      ];
      // Glowing yellow sparks scatter off the target.
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.25;
        const reach = Math.max(r.width * 0.75, 50);
        parts.push(Fx.spawn(fxEl, FxGlyphs.boltGlyph('#F8F06A', 12 + (i % 3) * 4), target, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 18}px) scale(.6)`, opacity: 0 }
        ], { duration: 560, delay: 60 + (i * 31) % 90, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
