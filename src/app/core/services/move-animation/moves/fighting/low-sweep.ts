import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The foot sweeps the target's feet at `HIT` (ms); the Speed drop follows. */
const HIT = 550;

/**
 * Low Sweep, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/b/b4/Fu%C3%9Ftritt_Gen5.png
 *
 * The scene tints teal (0-0.25 s). The user darts in and a dark foot sweeps
 * low across the target's feet (0.25-0.55 s, hit at 0.55 s): yellow impact
 * specks fly and teal ripple rings spread over the ground (0.55-1.05 s).
 * Then its Speed drops: blue stat-down bubbles drift down over it
 * (1.05-1.95 s); the tint clears (1.6-1.95 s).
 */
export class LowSweep {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const tint = Fx.backdrop(fieldEl, 'background:rgba(40,160,140,.28)');
    await Fx.anim(tint, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });

    const dart = FxEffects.dart(launchEl, v.dir);
    await Fx.wait(220);

    // The dark foot sweeps low across the target's feet.
    const w = Math.max(tr.width * 0.55, 40);
    const foot = FxGlyphs.footGlyph(w, '#1A1A22');
    const footAt: Point = { x: target.x - v.dir * tr.width * 0.6, y: target.y + tr.height * 0.38 };
    const kick = Fx.spawn(fxEl, foot, footAt, [
      { transform: `translateX(${-v.dir * w * 1.6}px) rotate(${-v.dir * 20}deg)`, opacity: 0 },
      { transform: `translateX(${v.dir * w * 0.4}px) rotate(${v.dir * 8}deg)`, opacity: 1, offset: HIT / 1000 },
      { transform: `translateX(${v.dir * w * 1.2}px)`, opacity: 0 }
    ], { duration: 1000, easing: 'ease-out' });

    await Fx.wait(HIT);
    Fx.flash(targetEl, '#FFD24A', 0.6);
    Fx.shake(targetEl, 6);

    const parts: Promise<void>[] = [kick, dart];
    // Yellow impact specks.
    for (let i = 0; i < 8; i++) {
      const speck = Fx.box(5, 5, 'border-radius:50%;background:#FFD24A;box-shadow:0 0 4px #FFB03A');
      parts.push(
        Fx.spawn(fxEl, speck, { x: target.x, y: target.y + tr.height * 0.35 }, [
          { transform: 'translate(0,0)', opacity: 1 },
          { transform: `translate(${(Math.random() * 2 - 1) * 60}px,${-10 - Math.random() * 30}px)`, opacity: 0 }
        ], { duration: 450, easing: 'ease-out' })
      );
    }
    // Teal ripple rings spread over the ground.
    parts.push(FxEffects.groundRipples(fxEl, { x: target.x, y: target.y + tr.height * 0.45 }, tr.width * 1.6, ['#8AFFE0', '#2AC8A8'], 4, 120, 600));
    await Promise.all(parts);
    await FxEffects.blueStatDrop(refs, target);
    await Fx.anim(tint, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    tint.remove();
  }
}
