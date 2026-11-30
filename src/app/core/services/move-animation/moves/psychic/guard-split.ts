import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { PsychicFx } from './psychic-fx';

/** The cyan orb reaches both Pokémon at `HIT` (ms). */
const HIT = 650;
const CYAN = '#7AD8FF';

/**
 * Guard Split, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/4/46/Schutzteiler_Gen5.png
 *
 * The scene dims (0-0.3 s). A glowing cyan orb pulses up between the user
 * and the target while both gather a blue glow (0.3-0.65 s); on arrival
 * both flash cyan under a blue aura (0.65-1.2 s) - they now share their
 * Defense stats. The scene clears (1.2-1.55 s).
 */
export class GuardSplit {
  static async play(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const dim = await PsychicFx.dimIn(fieldEl);

    const mid: Point = { x: (launch.x + target.x) / 2, y: (launch.y + target.y) / 2 - 20 };
    const size = 46;
    const orb = Fx.box(size, size, `border-radius:50%;background:radial-gradient(circle at 40% 35%,#ffffff,${CYAN} 45%,${CYAN}00 72%);filter:drop-shadow(0 0 8px ${CYAN})`);
    Fx.place(orb, mid);
    fxEl.appendChild(orb);
    const glows = [launchEl, targetEl].map((el) =>
      Fx.glow(el, `drop-shadow(0 0 10px ${CYAN}) sepia(1) saturate(4) hue-rotate(170deg) brightness(1.1)`, HIT + 550, 300)
    );
    const orbAnim = Fx.anim(orb, [
      { transform: 'scale(.2)', opacity: 0 },
      { transform: 'scale(1.2)', opacity: 1, offset: 0.55 },
      { transform: 'scale(.9)', opacity: 1, offset: 0.75 },
      { transform: 'scale(1.4)', opacity: 0 }
    ], { duration: HIT + 550, easing: 'ease-out' }).then(() => orb.remove());

    // Small orbs drift between the two Pokémon.
    const drifts: Promise<void>[] = [];
    for (let i = 0; i < 6; i++) {
      const s = 10 + Math.random() * 8;
      const o = Fx.box(s, s, `border-radius:50%;background:radial-gradient(circle,#fff,${CYAN} 50%,${CYAN}00 75%)`);
      const from = i % 2 ? launch : target;
      const to = i % 2 ? target : launch;
      drifts.push(
        Fx.spawn(fxEl, o, from, [
          { transform: 'scale(.3)', opacity: 0 },
          { transform: `translate(${(to.x - from.x) * 0.5}px,${(to.y - from.y) * 0.5 - 14}px) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${to.x - from.x}px,${to.y - from.y}px) scale(.4)`, opacity: 0 }
        ], { duration: HIT, delay: 120 + i * 70, easing: 'ease-in-out' })
      );
    }
    await Fx.wait(HIT);
    Fx.flash(launchEl, CYAN, 0.7);
    Fx.flash(targetEl, CYAN, 0.7);
    await Promise.all([orbAnim, ...drifts, ...glows]);
    await PsychicFx.dimOut(dim);
  }
}
