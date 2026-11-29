import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The smog bursts at `HIT` (ms); the green scene clears by `END` (ms). */
const HIT = 300;
const END = 1250;

/**
 * Clear Smog, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/a/aa/Kl%C3%A4rsmog_Gen5.png
 *
 * The scene turns murky green (0-0.25 s). A white smog cloud bursts over
 * the target with twinkling sparkles (0.3-0.9 s) - its stat changes are
 * wiped - while it flashes white and shakes; then the green clears
 * (0.9-1.25 s).
 */
export class ClearSmog {
  static async play(refs: BattleStageRefs, target: Point) {
    const { fieldEl, fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);

    const smog = Fx.backdrop(fieldEl, 'background:linear-gradient(180deg,#2A4A26,#16240F 60%,#0E1A0A)');
    const effects: Promise<void>[] = [
      Fx.anim(smog, [{ opacity: 0 }, { opacity: 0.9 }], { duration: 250, easing: 'ease-out' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#ffffff', 0.7);
      Fx.shake(targetEl, 5);
      const parts: Promise<void>[] = [
        FxEffects.smokeCloud(fxEl, target, Math.max(r.width * 1.1, 70), Math.max(r.height * 0.9, 60), ['#FFFFFF', '#D8E8D0'], 10, 600, 250)
      ];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.4;
        const reach = Math.max(r.width * 0.6, 40);
        parts.push(Fx.spawn(fxEl, FxGlyphs.sparkStar(10 + (i % 3) * 4, i % 2 ? '#ffffff' : '#D8FFC8'), target, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 16}px) scale(.4) rotate(90deg)`, opacity: 0 }
        ], { duration: 520, delay: (i * 33) % 80, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
    await Fx.anim(smog, [{ opacity: 0.9 }, { opacity: 0 }], { duration: END - HIT - 300, easing: 'ease-in' });
    smog.remove();
  }
}
