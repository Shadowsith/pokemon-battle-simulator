import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxEffects } from '../../fx-effects';

/** The pulse rings land on the target at `HIT` (ms); the healing sparkles follow. */
const HIT = 500;

/**
 * Heal Pulse, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/3/3c/Heilwoge_Gen5.png
 *
 * Orange pulse rings expand over the target (0-0.5 s, hit at 0.5 s) while
 * it flashes orange. Green healing sparkles then well up round it and light
 * streaks rise as its HP is restored (0.5-1.5 s).
 */
export class HealPulse {
  static async play(refs: BattleStageRefs, _launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const effects: Promise<void>[] = [];
    for (let i = 0; i < 3; i++) {
      const s = 60 + i * 34;
      effects.push(
        Fx.spawn(fxEl, Fx.box(s, s, `border-radius:50%;border:${4 - i}px solid #FFB03A;box-shadow:0 0 8px #FF9A2A`), target, [
          { transform: 'scale(.4)', opacity: 0 },
          { transform: 'scale(1.6)', opacity: 1, offset: 0.4 },
          { transform: 'scale(1.9)', opacity: 0 }
        ], { duration: 500, delay: i * 90, easing: 'ease-out' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(targetEl, '#FFA53A', 0.7);
    Fx.shake(targetEl, 4);
    await Promise.all(effects);

    // The target heals: green sparkles and rising streaks on it.
    const targetRefs = { ...refs, launchEl: targetEl };
    await Promise.all([FxEffects.healSparkles(targetRefs, target), FxEffects.healStreaks(targetRefs, target)]);
  }
}
