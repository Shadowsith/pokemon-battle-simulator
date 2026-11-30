import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The dark orb bursts on the target at `HIT` (ms). */
const HIT = 750;
const VIOLET = '#8A5AFF';
const FLAME = '#4A6AFF';

/**
 * Hex, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/f/ff/B%C3%BCrde_Gen5.png
 *
 * The scene turns to a burning orange dusk (0-0.35 s). A dark violet orb
 * gathers above the target (0.35-0.75 s) and bursts into ghostly blue-violet
 * flames that engulf it (0.75-1.4 s, hit at 0.75 s): the target flashes
 * violet, shakes hard and darkens. The dusk clears (1.4-1.75 s).
 */
export class Hex {
  static async play(refs: BattleStageRefs, _launch: Point, target: Point) {
    const { fieldEl, fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const dusk = Fx.backdrop(fieldEl, 'background:linear-gradient(180deg,#FF9A3A,#E85A1E 55%,#8A2A0A)');
    await Fx.anim(dusk, [{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: 'ease-out' });

    // A dark violet orb gathers above the target.
    const size = Math.max(tr.width * 0.55, 40);
    const orb = Fx.box(size, size, `border-radius:50%;background:radial-gradient(circle,#1A0430 0 35%,#5A2AA0 65%,${VIOLET} 85%,${VIOLET}00 100%);filter:drop-shadow(0 0 8px ${VIOLET})`);
    const above: Point = { x: target.x, y: target.y - tr.height * 0.7 };
    Fx.place(orb, above);
    fxEl.appendChild(orb);
    await Fx.anim(orb, [
      { transform: 'scale(.2)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1 }
    ], { duration: HIT - 350, easing: 'ease-out' });

    // It bursts into ghostly flames over the target.
    await Fx.anim(orb, [
      { transform: `translate(0,${tr.height * 0.7}px) scale(1)`, opacity: 1 },
      { transform: `translate(0,${tr.height * 0.7}px) scale(1.7)`, opacity: 0 }
    ], { duration: 200, easing: 'ease-in' }).then(() => orb.remove());
    Fx.flash(targetEl, VIOLET, 0.8);
    Fx.shake(targetEl, 8);

    const effects: Promise<void>[] = [
      Fx.spawn(fxEl, FxGlyphs.spikyBurst(Math.max(tr.width, 60), FLAME, VIOLET, '#D8C8FF'), target, [
        { transform: 'scale(.4) rotate(0deg)', opacity: 0.9 },
        { transform: 'scale(1.3) rotate(24deg)', opacity: 0 }
      ], { duration: 450, easing: 'ease-out' }),
      Fx.anim(targetEl, [
        { filter: 'none' },
        { filter: 'sepia(1) saturate(4) hue-rotate(220deg) brightness(.55)', offset: 0.2 },
        { filter: 'sepia(1) saturate(4) hue-rotate(220deg) brightness(.6)', offset: 0.65 },
        { filter: 'none' }
      ], { duration: 900, fill: 'none' })
    ];
    for (let i = 0; i < 9; i++) {
      const puff = FxGlyphs.firePuff(14 + Math.random() * 16, 'blue');
      effects.push(
        Fx.spawn(fxEl, puff, { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.4, y: target.y + tr.height * 0.2 }, [
          { transform: 'translateY(0) scale(.5)', opacity: 0 },
          { transform: 'translateY(-14px) scale(1)', opacity: 1, offset: 0.35 },
          { transform: `translateY(${-50 - Math.random() * 50}px) scale(1.2)`, opacity: 0 }
        ], { duration: 650, delay: i * 45, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
    await Fx.anim(dusk, [{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: 'ease-in' });
    dusk.remove();
  }
}
