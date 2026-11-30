import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The heart slams onto the target at `HIT` (ms). */
const HIT = 600;
const PINK = '#FF5A8A';

/**
 * Heart Stamp, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/3/32/Herzstempel_Gen5.png
 *
 * The user darts in (0-0.3 s) and a big glossy pink heart with a dark core
 * slams down onto the target (0.3-0.6 s, hit at 0.6 s): the target flashes
 * pink and shakes while orange specks scatter off it (0.6-1.2 s), then the
 * heart fades.
 */
export class HeartStamp {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const dart = FxEffects.dart(launchEl, v.dir);
    await Fx.wait(250);

    // The heart: glossy pink glyph with a dark core, slamming down from above.
    const w = Math.max(tr.width * 1.05, 58);
    const wrap = Fx.box(w, (w * 22) / 24, '');
    const heart = FxGlyphs.heartGlyph(w, PINK, '#FFC2D8');
    heart.style.left = '0';
    heart.style.top = '0';
    const core = Fx.box(w * 0.32, w * 0.28, `left:${w * 0.34}px;top:${w * 0.3}px;border-radius:50%;background:radial-gradient(circle,#3A0A1A,#12040C)`);
    wrap.append(heart, core);
    const stamp = Fx.spawn(fxEl, wrap, { x: target.x, y: target.y - tr.height * 0.6 }, [
      { transform: 'scale(1.8)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1, offset: HIT / 1200 },
      { transform: 'scale(1.05)', opacity: 1, offset: 0.75 },
      { transform: 'scale(1.2)', opacity: 0 }
    ], { duration: 1200, easing: 'ease-in' });

    await Fx.wait(HIT);
    Fx.flash(targetEl, PINK, 0.8);
    Fx.shake(targetEl, 7);

    // Orange specks scatter off the target.
    const parts: Promise<void>[] = [stamp, dart];
    for (let i = 0; i < 8; i++) {
      const speck = Fx.box(5, 5, 'border-radius:50%;background:#FF9A4A;box-shadow:0 0 4px #FF7A2A');
      parts.push(
        Fx.spawn(fxEl, speck, { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.3, y: target.y - tr.height * 0.2 }, [
          { transform: 'translate(0,0)', opacity: 1 },
          { transform: `translate(${(Math.random() * 2 - 1) * 70}px,${-14 - Math.random() * 34}px)`, opacity: 0 }
        ], { duration: 500, delay: 80, easing: 'ease-out' })
      );
    }
    await Promise.all(parts);
  }
}
