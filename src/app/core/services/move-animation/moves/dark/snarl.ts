import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The roar ring reaches the target at `HIT` (ms); the Sp. Atk drop follows. */
const HIT = 700;
const ROAR = '#FFC22A';

/**
 * Snarl, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/6/6d/Standpauke_Gen5.png
 *
 * The user bares its fangs with yellow anger marks (0-0.3 s) and a huge
 * yellow-orange roar ring bursts out of it and travels to the target
 * (0.3-0.7 s, hit at 0.7 s), closing in on it (0.7-1.2 s) while it flashes
 * and shakes. Then its Sp. Atk drops: blue stat-down bubbles drift down
 * over it (1.2-2.1 s).
 */
export class Snarl {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const head: Point = { x: launch.x + v.dir * lr.width * 0.2, y: launch.y - lr.height * 0.32 };
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const effects: Promise<void>[] = [];
    // Anger marks flash above the user's head.
    for (const off of [-16, 16]) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.angerMark(24), { x: head.x + off, y: head.y }, [
          { transform: 'scale(0)', opacity: 0 },
          { transform: 'scale(1.2)', opacity: 1, offset: 0.4 },
          { transform: 'scale(.8)', opacity: 0 }
        ], { duration: 500, easing: 'ease-out' })
      );
    }
    // The roar: two big yellow-orange rings burst out and travel to the target.
    for (let i = 0; i < 2; i++) {
      const s = 70 + i * 40;
      effects.push(
        Fx.spawn(fxEl, Fx.box(s, s, `border-radius:50%;border:${7 - i * 2}px solid ${ROAR};box-shadow:0 0 14px ${ROAR}`), launch, [
          { transform: 'scale(.3)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5}px) scale(1.5)`, opacity: 1, offset: (HIT - i * 80) / 900 },
          { transform: `translate(${dx}px,${dy}px) scale(2.2)`, opacity: 0 }
        ], { duration: 900, delay: i * 80, easing: 'ease-out' })
      );
    }
    // Jagged sound bolts fly along.
    for (let i = 0; i < 5; i++) {
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.boltGlyph(ROAR, 22), launch, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 20}px) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px,${dy - 8}px) scale(.8)`, opacity: 0 }
        ], { duration: HIT + 150, delay: 250 + i * 60, easing: 'linear' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, ROAR, 0.8);
    Fx.shake(targetEl, 7);
    await Promise.all(effects);
    await FxEffects.blueStatDrop(refs, target);
  }
}
