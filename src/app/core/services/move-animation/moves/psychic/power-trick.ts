import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxEffects } from '../../fx-effects';

/** The ring tightens onto the user by `TIGHTEN` (ms), flares at `FLARE` (ms). */
const TIGHTEN = 800;
const FLARE = 820;

/**
 * Power Trick, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/7/7a/Krafttrick_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/7/75/Krafttrick_Gen5.png
 *
 * A pink ring with a green rim spins round the user and tightens onto it
 * (0-0.8 s) while the user glows pink. The ring bursts into a white flash on
 * the user (0.8-1.0 s) and swells back out as it fades (to 1.3 s) - its
 * Attack and Defense have swapped. Orange stat sparkles drift down over the
 * user (1.2-2.0 s).
 */
export class PowerTrick {
  static async play(refs: BattleStageRefs, launch: Point) {
    const { fxEl, launchEl } = refs;
    const r = Fx.rect(launchEl);
    const size = Math.max(Math.max(r.width, r.height) * 1.25, 80);

    // Two nested rings: pink rim outside, green glow inside; they spin (effects may rotate).
    const ring = Fx.box(size, size, 'border-radius:50%;box-sizing:border-box;border:4px solid #FF7AD8;box-shadow:0 0 12px #FF6AD8,inset 0 0 10px #FF6AD888');
    const inner = Fx.box(size * 0.82, size * 0.82, 'border-radius:50%;box-sizing:border-box;border:3px solid #7AE86A;box-shadow:inset 0 0 10px #6AD85Aaa');
    const wrap = Fx.box(0, 0, '');
    wrap.append(ring, inner);
    Fx.place(wrap, launch);
    fxEl.appendChild(wrap);

    const effects: Promise<void>[] = [
      Fx.glow(launchEl, 'sepia(1) saturate(4) hue-rotate(290deg) brightness(1.2) drop-shadow(0 0 8px #FF8AE8)', TIGHTEN),
      Fx.anim(wrap, [
        { transform: 'scale(1.5) rotate(0deg)', opacity: 0 },
        { transform: 'scale(1.05) rotate(120deg)', opacity: 1, offset: 0.45 },
        { transform: 'scale(0.55) rotate(300deg)', opacity: 1, offset: TIGHTEN / 1400 },
        { transform: 'scale(1.25) rotate(420deg)', opacity: 0, offset: 1 }
      ], { duration: 1400, easing: 'ease-in-out' }).then(() => wrap.remove()),
      Fx.anim(inner, [
        { transform: 'rotate(0deg) scale(1)' },
        { transform: 'rotate(-360deg) scale(0.9)' }
      ], { duration: 1400, easing: 'linear' })
    ];
    effects.push(Fx.wait(FLARE).then(() => {
      Fx.flash(launchEl, '#ffffff', 0.8);
      return Fx.wait(500);
    }));
    await Promise.all(effects);
    await FxEffects.orangeSparkles(refs, launch, launch.y - r.height / 2);
  }
}
