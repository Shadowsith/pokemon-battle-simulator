import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The leaf tornado wraps the target at `HIT` (ms); the accuracy drop follows. */
const HIT = 800;

/** Red-orange dusk backdrop. */
const DUSK = 'background:linear-gradient(180deg,#C84A2A,#A03018 60%,#7A2410)';

/**
 * Leaf Tornado, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/7/78/Grasmixer_Gen5.png
 *
 * The scene turns red-orange dusk (0-0.3 s). Leaves scatter from the user
 * across the field (0.2-0.8 s); then a whirling tornado of leaves wraps
 * the target in a tall column (0.8-1.7 s, hit at 0.8 s) while it flashes
 * and shakes, and the leaves burst outward (1.5-1.9 s). The dusk clears
 * (1.9-2.2 s), then its accuracy drops: blue stat-down bubbles drift down
 * over it (2.2-3.1 s).
 */
export class LeafTornado {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const W = fieldEl.clientWidth;
    const H = fieldEl.clientHeight;

    const bg = Fx.backdrop(fieldEl, DUSK);
    await Fx.anim(bg, [{ opacity: 0 }, { opacity: 0.85 }], { duration: 300, easing: 'ease-out' });

    const effects: Promise<void>[] = [];
    // Leaves scatter across the field from the user's side.
    for (let i = 0; i < 24; i++) {
      const leaf = FxGlyphs.leafGlyph(9 + Math.random() * 8);
      const y = H * (0.1 + Math.random() * 0.7);
      effects.push(
        Fx.spawn(fxEl, leaf, { x: launch.x, y }, [
          { transform: 'translate(0,0) rotate(0deg)', opacity: 0 },
          { transform: `translate(${v.dir * (W * 0.25 + Math.random() * W * 0.6)}px,${(Math.random() * 2 - 1) * 40}px) rotate(${Math.random() * 720 - 360}deg)`, opacity: 1 }
        ], { duration: 600, delay: 150 + i * 18, easing: 'ease-in' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, '#C8FF8A', 0.7);
    Fx.shake(targetEl, 6);

    // The tornado: a tall column of leaves whirling round the target.
    const colW = tr.width * 1.1;
    for (let i = 0; i < 22; i++) {
      const leaf = FxGlyphs.leafGlyph(10 + Math.random() * 9);
      const t = i / 22;
      const y = target.y + tr.height * (0.55 - t * 1.1);
      const frames: Keyframe[] = [];
      const laps = 2.5;
      for (let k = 0; k <= 10; k++) {
        const u = k / 10;
        const ang = u * Math.PI * 2 * laps;
        const r = colW * 0.5 * (1 - u * 0.35);
        frames.push({ transform: `translate(${Math.cos(ang) * r}px,${Math.sin(ang) * r * 0.28}px) rotate(${u * 720}deg)`, opacity: u < 0.9 ? 1 : 0 });
      }
      effects.push(Fx.spawn(fxEl, leaf, { x: target.x, y }, frames, { duration: 900, delay: i * 22, easing: 'linear' }));
    }
    // The leaves burst outward at the end.
    for (let i = 0; i < 12; i++) {
      const leaf = FxGlyphs.leafGlyph(8 + Math.random() * 6);
      const ang = (i / 12) * Math.PI * 2;
      effects.push(
        Fx.spawn(fxEl, leaf, target, [
          { transform: 'translate(0,0) rotate(0deg)', opacity: 0 },
          { transform: `translate(${Math.cos(ang) * colW * 0.4}px,${Math.sin(ang) * colW * 0.3}px) rotate(200deg)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${Math.cos(ang) * colW * 1.3}px,${Math.sin(ang) * colW * 0.9}px) rotate(560deg)`, opacity: 0 }
        ], { duration: 500, delay: 650 + i * 25, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
    await Fx.anim(bg, [{ opacity: 0.85 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    bg.remove();
    await FxEffects.blueStatDrop(refs, target);
  }
}
