import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The psychic swirl wraps the target at `HIT` (ms); it then floats until `LAND` (ms). */
const HIT = 500;
const LAND = 1500;
const PSY = '#C8B8FF';

/**
 * Telekinesis, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/5/5d/Telekinese_Gen5.png
 *
 * A white psychic swirl wraps the target (0.2-0.5 s, hit at 0.5 s) and lifts
 * it into the air; it hovers there with swirl rings twirling round it
 * (0.5-1.5 s), then drops back down (1.5-1.8 s) - it is now levitating.
 */
export class Telekinesis {
  static async play(refs: BattleStageRefs, _launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const to = targetEl.style.transform;

    // The swirl wraps the target and lifts it into the air (translate only).
    const effects: Promise<void>[] = [];
    for (let i = 0; i < 3; i++) {
      const s = 90 - i * 20;
      effects.push(
        Fx.spawn(fxEl, Fx.box(s, s * 0.45, `border-radius:50%;border:4px solid ${PSY};box-shadow:0 0 8px ${PSY}`), target, [
          { transform: 'scale(1.4) rotate(0deg)', opacity: 0 },
          { transform: 'scale(1) rotate(140deg)', opacity: 1, offset: 0.4 },
          { transform: 'scale(.9) rotate(280deg)', opacity: 1, offset: 0.8 },
          { transform: 'scale(.85) rotate(400deg)', opacity: 0 }
        ], { duration: LAND + 300 - HIT + 500, delay: HIT - 300 + i * 100, easing: 'linear' })
      );
    }
    const float = Fx.anim(targetEl, [
      { transform: `${to} translateY(0)` },
      { transform: `${to} translateY(${-tr.height * 0.45}px)`, offset: HIT / LAND },
      { transform: `${to} translateY(${-tr.height * 0.45}px)`, offset: 0.85 },
      { transform: `${to} translateY(0)` }
    ], { duration: LAND + 300, easing: 'ease-in-out', fill: 'none' });
    effects.push(float);
    await Fx.wait(HIT);
    Fx.flash(targetEl, '#FFFFFF', 0.7);
    // Sparkles twinkle round the floating target.
    for (let i = 0; i < 6; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(8 + Math.random() * 5, PSY), { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.5, y: target.y - tr.height * 0.4 - Math.random() * 20 }, [
          { transform: 'scale(0) rotate(0deg)', opacity: 0 },
          { transform: 'scale(1) rotate(180deg)', opacity: 1, offset: 0.5 },
          { transform: 'scale(.4) rotate(360deg)', opacity: 0 }
        ], { duration: 700, delay: 100 + i * 110, easing: 'ease-in-out' })
      );
    }
    await Promise.all(effects);
  }
}
