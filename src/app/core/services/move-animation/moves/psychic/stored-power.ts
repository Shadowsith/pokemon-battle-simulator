import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The stored energy bursts off the user and reaches the target at `HIT` (ms). */
const HIT = 800;
const MAGENTA = '#E84A9A';
const GOLD = '#FFE04A';

/**
 * Stored Power, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/e/ef/Kraftvorrat_Gen5.png
 *
 * The user glows magenta-red while energy wells up in it (0-0.5 s); a
 * white-pink orb swells on it (0.5-0.8 s), then bursts: yellow-white orbs
 * and star sparks fly at the target (0.8-1.2 s, hit at 0.8 s), which flashes
 * gold and shakes (to ~1.5 s).
 */
export class StoredPower {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    // The user glows magenta-red with energy welling up.
    const glow = Fx.glow(launchEl, `drop-shadow(0 0 14px ${MAGENTA}) sepia(1) saturate(6) hue-rotate(290deg) brightness(1.2)`, 800, 0);
    const size = Math.max(lr.width * 0.55, 40);
    const orb = Fx.box(size, size, `border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 22%,#FF9AD0 48%,${MAGENTA}88 66%,${MAGENTA}00 76%);filter:drop-shadow(0 0 10px ${MAGENTA})`);
    Fx.place(orb, launch);
    fxEl.appendChild(orb);
    const swell = Fx.anim(orb, [
      { transform: 'scale(.2)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1, offset: 0.6 },
      { transform: `translate(${dx}px,${dy}px) scale(1.4)`, opacity: 0 }
    ], { duration: HIT + 400, easing: 'ease-in' }).then(() => orb.remove());

    await Fx.wait(HIT);
    Fx.flash(targetEl, GOLD, 0.8);
    Fx.shake(targetEl, 7);

    // Yellow-white orbs and star sparks burst off the user and hit the target.
    const effects: Promise<void>[] = [glow, swell];
    for (let i = 0; i < 8; i++) {
      const s = 12 + Math.random() * 10;
      const o = Fx.box(s, s, `border-radius:50%;background:radial-gradient(circle at 40% 35%,#fff,${GOLD} 45%,${GOLD}00 75%);filter:drop-shadow(0 0 4px ${GOLD})`);
      effects.push(
        Fx.spawn(fxEl, o, launch, [
          { transform: 'scale(.3)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 16}px) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy}px) scale(.5)`, opacity: 0 }
        ], { duration: 400, delay: i * 35, easing: 'ease-out' })
      );
    }
    effects.push(
      Fx.spawn(fxEl, FxGlyphs.spikyBurst(Math.max(Fx.rect(targetEl).width * 0.9, 56), GOLD, '#FFF6C8', '#ffffff'), target, [
        { transform: 'scale(.4) rotate(0deg)', opacity: 0.9 },
        { transform: 'scale(1.3) rotate(20deg)', opacity: 0 }
      ], { duration: 450, easing: 'ease-out' })
    );
    for (let i = 0; i < 6; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(8 + Math.random() * 6, GOLD), { x: target.x + (Math.random() * 2 - 1) * 40, y: target.y - 30 - Math.random() * 20 }, [
          { transform: 'scale(0)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.4 },
          { transform: 'scale(.4)', opacity: 0 }
        ], { duration: 500, delay: 60 + i * 50, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
  }
}
