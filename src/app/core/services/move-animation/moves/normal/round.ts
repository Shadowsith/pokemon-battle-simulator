import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The song rings reach the target at `HIT` (ms). */
const HIT = 700;
const PINK = '#FF9AC8';
const NOTE_COLORS = ['#FFB03A', '#5AD8F0', '#8AFF6A'];

/**
 * Round, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/5/5c/Kanon_Gen5.png
 *
 * The user sings: pink-white sonic rings pulse out of it and travel across
 * to the target (0.15-0.7 s) while music notes fly along (0.3-0.7 s). On
 * arrival colored rings (orange, cyan, green) wrap the target (0.7-1.2 s,
 * hit at 0.7 s) while it flashes pink and shakes.
 */
export class Round {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const effects: Promise<void>[] = [];

    // Sonic rings pulse out and travel to the target.
    for (let i = 0; i < 3; i++) {
      const s = 50 + i * 26;
      effects.push(
        Fx.spawn(fxEl, Fx.box(s, s, `border-radius:50%;border:${4 - i}px solid ${PINK};box-shadow:0 0 8px ${PINK}`), launch, [
          { transform: 'scale(.4)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5}px) scale(1.2)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy}px) scale(1.7)`, opacity: 0 }
        ], { duration: HIT + 300, delay: 150 + i * 110, easing: 'ease-out' })
      );
    }
    // Music notes fly along.
    for (let i = 0; i < 5; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.musicNote(16 + Math.random() * 8, NOTE_COLORS[i % 3]), launch, [
          { transform: 'translate(0,0) rotate(0deg) scale(.4)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 30}px) rotate(${(Math.random() * 2 - 1) * 40}deg) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy - 10}px) rotate(${(Math.random() * 2 - 1) * 60}deg) scale(.8)`, opacity: 0 }
        ], { duration: HIT + 200, delay: 300 + i * 80, easing: 'ease-in-out' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, PINK, 0.7);
    Fx.shake(targetEl, 6);

    // Colored rings close in on the target.
    for (let i = 0; i < 3; i++) {
      const s = 110 - i * 26;
      effects.push(
        Fx.spawn(fxEl, Fx.box(s, s * 0.8, `border-radius:50%;border:5px solid ${NOTE_COLORS[i]}`), target, [
          { transform: 'scale(1.6) rotate(0deg)', opacity: 0 },
          { transform: 'scale(1) rotate(120deg)', opacity: 1, offset: 0.6 },
          { transform: 'scale(.8) rotate(240deg)', opacity: 0 }
        ], { duration: 500, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
  }
}
