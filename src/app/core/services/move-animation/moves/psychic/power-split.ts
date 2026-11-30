import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { PsychicFx } from './psychic-fx';

/** The orange energy reaches both Pokémon at `HIT` (ms). */
const HIT = 700;
const ORANGE = '#FFA53A';

/**
 * Power Split, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/0/01/Kraftteiler_Gen5.png
 *
 * The scene dims with a brown haze (0-0.3 s). The user glows orange with
 * dark wisps while orange orbs well up near the target (0.3-0.7 s); on
 * arrival both flash orange under an orange aura with dark tendrils
 * (0.7-1.3 s) - they now share their Attack stats. The scene clears
 * (1.3-1.65 s).
 */
export class PowerSplit {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const dim = await PsychicFx.dimIn(fieldEl);
    const haze = Fx.backdrop(fieldEl, 'background:radial-gradient(ellipse at 50% 50%,#4A2E1Acc,#2A180Acc)');
    dim.after(haze); // a later backdrop lands below earlier ones - put the haze on top
    await Fx.anim(haze, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });

    const effects: Promise<void>[] = [
      Fx.glow(launchEl, `drop-shadow(0 0 12px ${ORANGE}) sepia(1) saturate(5) hue-rotate(-15deg) brightness(1.15)`, HIT + 600, 250),
      Fx.glow(targetEl, `drop-shadow(0 0 12px ${ORANGE}) sepia(1) saturate(5) hue-rotate(-15deg) brightness(1.1)`, HIT + 600, HIT)
    ];

    // Orange orbs well up near the target and drift to both Pokémon.
    for (let i = 0; i < 7; i++) {
      const s = 12 + Math.random() * 10;
      const orb = Fx.box(s, s, `border-radius:50%;background:radial-gradient(circle at 40% 35%,#fff,${ORANGE} 45%,${ORANGE}00 72%);filter:drop-shadow(0 0 5px ${ORANGE})`);
      const from: Point = { x: target.x + (Math.random() * 2 - 1) * 40, y: target.y - 30 - Math.random() * 30 };
      const to = i % 2 ? launch : target;
      effects.push(
        Fx.spawn(fxEl, orb, from, [
          { transform: 'scale(.3)', opacity: 0 },
          { transform: `translate(${(to.x - from.x) * 0.6}px,${(to.y - from.y) * 0.6 - 16}px) scale(1)`, opacity: 1, offset: 0.55 },
          { transform: `translate(${to.x - from.x}px,${to.y - from.y}px) scale(.4)`, opacity: 0 }
        ], { duration: HIT, delay: 250 + i * 55, easing: 'ease-in-out' })
      );
    }
    // Dark tendrils flicker up off both Pokémon.
    for (const [el, p, r] of [[launchEl, launch, lr], [targetEl, target, tr]] as const) {
      for (let i = 0; i < 5; i++) {
        const wisp = Fx.box(3, 16 + Math.random() * 14, 'border-radius:2px;background:linear-gradient(0deg,#1A1A22,#1A1A2200)');
        effects.push(
          Fx.spawn(fxEl, wisp, { x: p.x + (Math.random() * 2 - 1) * r.width * 0.3, y: p.y - r.height * 0.2 }, [
            { transform: 'translateY(6px) rotate(0deg)', opacity: 0 },
            { transform: 'translateY(-8px) rotate(14deg)', opacity: 0.9, offset: 0.5 },
            { transform: 'translateY(-20px) rotate(-8deg)', opacity: 0 }
          ], { duration: 700, delay: 300 + i * 90, easing: 'ease-in-out' })
        );
      }
    }
    await Fx.wait(HIT);
    Fx.flash(launchEl, ORANGE, 0.7);
    Fx.flash(targetEl, ORANGE, 0.7);
    await Promise.all(effects);
    await Fx.anim(haze, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: 'ease-in' });
    haze.remove();
    await PsychicFx.dimOut(dim);
  }
}
