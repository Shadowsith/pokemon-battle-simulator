import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';

/** The swirl gathers for `SWIRL` (ms), the swap happens at `SWAP` (ms). */
const SWIRL = 400;
const SWAP = 450;

/**
 * Ally Switch, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/1/1e/Seitentausch_Gen5.png
 *
 * A violet swirl gathers over the user (0-0.4 s) while it glows purple.
 * At 0.45 s the user slides to the other side of its platform and a violet
 * afterimage fades in at its old spot (0.45-0.75 s) - in a double battle it
 * has swapped places with its ally. The swirl fades (to 1.1 s) and the user
 * slides back.
 */
export class AllySwitch {
  static async play(refs: BattleStageRefs, launch: Point, v: MoveVisual) {
    const { fxEl, launchEl } = refs;
    const r = Fx.rect(launchEl);
    const base = launchEl.style.transform;
    const slide = -v.dir * Math.max(r.width * 0.9, 48);

    const swirl = Fx.box(0, 0, '');
    const ring = Fx.box(Math.max(r.width * 1.2, 70), Math.max(r.height * 1.2, 60), 'border-radius:50%;box-sizing:border-box;border:5px solid #B07CFF;border-left-color:#B07CFF00;border-bottom-color:#B07CFF00;box-shadow:0 0 12px #9A5CFF');
    swirl.appendChild(ring);
    Fx.place(swirl, launch);
    fxEl.appendChild(swirl);

    const effects: Promise<void>[] = [
      Fx.glow(launchEl, 'sepia(.8) saturate(5) hue-rotate(230deg) brightness(1.3) drop-shadow(0 0 9px #B07CFF)', SWIRL + 300),
      Fx.anim(ring, [
        { transform: 'scale(1.6) rotate(0deg)', opacity: 0 },
        { transform: 'scale(1) rotate(300deg)', opacity: 1 }
      ], { duration: SWIRL, easing: 'ease-out' }),
      // The swap: the user slides aside, an afterimage holds the old spot.
      Fx.anim(launchEl, [
        { transform: `${base} translate(0,0)`, opacity: 1 },
        { transform: `${base} translate(${slide}px,0)`, opacity: 0.25, offset: SWAP / 1100 },
        { transform: `${base} translate(${slide}px,0)`, opacity: 1, offset: 0.75 },
        { transform: `${base} translate(0,0)`, opacity: 1 }
      ], { duration: 1100, easing: 'ease-in-out', fill: 'none' })
    ];
    effects.push(Fx.wait(SWAP).then(() => {
      const ghost = Fx.box(r.width, r.height, `border-radius:8px;background:#B07CFF55;box-shadow:inset 0 0 18px #B07CFF88;filter:blur(1px)`);
      return Fx.spawn(fxEl, ghost, { x: launch.x - slide, y: launch.y }, [
        { transform: 'scale(1)', opacity: 0.8 },
        { transform: 'scale(1.05)', opacity: 0 }
      ], { duration: 550, easing: 'ease-out' });
    }));
    await Promise.all(effects);
    await Fx.anim(ring, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' }).then(() => swirl.remove());
  }
}
