import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The magenta orbs gather on the caster for `GATHER` ms; the shot lands at `HIT` ms. */
const GATHER = 750;
const HIT = 950;

/**
 * Payback, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/1/14/Gegensto%C3%9F_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/9/98/Gegensto%C3%9F_Gen5.png
 *
 * Magenta energy orbs well up out of the caster and swell around it
 * (0-0.75 s) while it glows pink. The gathered energy then lashes out at
 * the target as a dark-pink streak (0.75-0.95 s) and bursts on it in a big
 * pink flash with magenta star sparkles (0.95-1.5 s); the target flashes
 * pink and shakes.
 */
export class Payback {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const size = Math.max(Math.max(lr.width, lr.height) * (0.5 + v.power * 0.5), 40);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const effects: Promise<void>[] = [
      Fx.glow(launchEl, 'sepia(1) saturate(6) hue-rotate(280deg) brightness(1.25) drop-shadow(0 0 8px #FF6AD8)', GATHER)
    ];
    // Orbs swell around the caster, drifting slowly inward.
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2 + 0.4;
      const r0 = size * (0.75 + (i % 3) * 0.18);
      const s = 10 + (i % 3) * 5;
      const orb = Fx.box(s, s, `border-radius:50%;background:radial-gradient(circle at 38% 35%,#FFD8F4,${i === 2 ? '#C84AE0' : '#FF5AD0'} 55%,#B02AA800 78%);box-shadow:0 0 6px #FF6AD8`);
      effects.push(Fx.spawn(fxEl, orb, launch, [
        { transform: `translate(${Math.cos(a0) * r0}px,${Math.sin(a0) * r0 * 0.7}px) scale(.3)`, opacity: 0 },
        { transform: `translate(${Math.cos(a0) * r0 * 0.75}px,${Math.sin(a0) * r0 * 0.5}px) scale(1.15)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${Math.cos(a0) * r0 * 0.45}px,${Math.sin(a0) * r0 * 0.35}px) scale(1.35)`, opacity: 1 }
      ], { duration: GATHER, delay: i * 45, easing: 'ease-out' }));
    }
    // The gathered energy lashes out at the target.
    effects.push(Fx.wait(GATHER).then(() => {
      Fx.flash(launchEl, '#FF8AE8', 0.7);
      const len = Math.max(Math.abs(dx) * 0.55, 60);
      const streak = Fx.box(len, 7, `border-radius:4px;background:linear-gradient(${v.dir > 0 ? 90 : 270}deg,#FF5AD000,#FF5AD0 45%,#FFD8F4 60%,#7A1E9A00);box-shadow:0 0 10px #FF6AD8;filter:blur(.5px)`);
      return Fx.spawn(fxEl, streak, { x: launch.x + dx * 0.22, y: launch.y + dy * 0.22 }, [
        { transform: 'translate(0,0) scaleX(.2)', opacity: 0 },
        { transform: `translate(${dx * 0.28}px,${dy * 0.28}px) scaleX(1)`, opacity: 1 }
      ], { duration: HIT - GATHER, easing: 'ease-in' });
    }));
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FF6AD8', 0.75);
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, Fx.box(size * 1.5, size * 1.5, 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 10%,#FFB0EC 35%,#FF5AD088 55%,#FF5AD000 72%)'), target, [
          { transform: 'scale(.25)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1.45)', opacity: 0 }
        ], { duration: 480, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.15, '#FF5AD0', '#FFC0F0', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.15) rotate(22deg)', opacity: 0 }
        ], { duration: 380, delay: 40, easing: 'ease-out' })
      ];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.15;
        const reach = Math.max(tr.width * 0.65, 46);
        parts.push(Fx.spawn(fxEl, FxGlyphs.fivePointStar(12 + (i % 3) * 4, '#FF7AE0'), target, [
          { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1) rotate(40deg)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 - 16}px) scale(.5) rotate(90deg)`, opacity: 0 }
        ], { duration: 520, delay: (i * 31) % 70, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
