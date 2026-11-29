import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The web splats over the target at `HIT` (ms); the stat drop follows at `DROP` (ms). */
const HIT = 450;
const DROP = 800;

/**
 * Electroweb, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/d/df/Elektronetz_Gen5.png
 *
 * A yellow electric web splats over the target from above (0-0.45 s, hit
 * at 0.45 s) and crackles with jagged bolts (0.45-1.0 s) while the target
 * flashes yellow and shakes. Then it turns blue under stat-down bubbles -
 * its Speed drops (0.8-1.7 s).
 */
export class ElectroWeb {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const size = Math.max(Math.max(r.width, r.height) * (0.9 + v.power * 0.4), 80);
    const dx = target.x - launch.x;

    const web = FxGlyphs.webGlyph(size, '#F8E83A', '#F4D820', 2.2);
    const effects: Promise<void>[] = [
      // The web flies in from the user's side and splats over the target.
      Fx.spawn(fxEl, web, { x: launch.x, y: target.y }, [
        { transform: `translate(0,-${r.height * 0.6}px) scale(.4) rotate(0deg)`, opacity: 0 },
        { transform: `translate(${dx * 0.6}px,0) scale(1) rotate(160deg)`, opacity: 1, offset: HIT / 900 },
        { transform: 'translate(0,0) scale(1.05) rotate(340deg)', opacity: 1, offset: 0.75 },
        { transform: 'translate(0,0) scale(1) rotate(360deg)', opacity: 0 }
      ], { duration: 900, easing: 'ease-in' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#F4FF6A', 0.7);
      Fx.shake(targetEl, 5);
      const stop = FxEffects.crackleOver(fxEl, target, size * 0.9, '#F4FF6A');
      setTimeout(stop, 550);
      return Fx.wait(600);
    }));
    effects.push(Fx.wait(DROP).then(() => FxEffects.blueStatDrop(refs, target)));
    await Promise.all(effects);
  }
}
