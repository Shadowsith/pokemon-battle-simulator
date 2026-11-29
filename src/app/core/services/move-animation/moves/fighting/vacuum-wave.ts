import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** Wind slashes start at `SLASH` (ms); the wave lands at `HIT` (ms); the scene clears by `END` (ms). */
const SLASH = 250;
const HIT = 900;
const END = 1350;

/**
 * Vacuum Wave, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/d/d2/Vakuumwelle_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/c/cf/Vakuumwelle_Gen5.png
 *
 * The scene turns deep blue (0-0.2 s) and the user leans in (0.2-0.4 s)
 * while white wind slashes sweep across the field toward the target
 * (0.25-0.65 s). A white vacuum orb gathers in front of the user
 * (0.55-0.75 s) and blasts at the target (0.75-0.9 s, hit at 0.9 s),
 * bursting there in a white flash with scattering dust (0.9-1.35 s); the
 * target flashes white and shakes. The scene clears (1.1-1.35 s).
 */
export class VacuumWave {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const f = Fx.rect(fieldEl);
    const tr = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const size = Math.max(tr.width * (0.55 + v.power * 0.5), 42);

    const night = Fx.backdrop(fieldEl, 'background:linear-gradient(180deg,#0A1E4A,#16407E 55%,#0A1E4A)');
    const effects: Promise<void>[] = [
      Fx.anim(night, [{ opacity: 0 }, { opacity: 0.92 }], { duration: 200, easing: 'ease-out' }),
      // The user leans into the punch.
      Fx.anim(launchEl, [
        { transform: `${base} translate(0,0)` },
        { transform: `${base} translate(${v.dir * 26}px,${dy * 0.08}px)`, offset: 0.45 },
        { transform: `${base} translate(0,0)` }
      ], { duration: 600, easing: 'ease-out', fill: 'none' })
    ];
    // White wind slashes sweep from the user's side toward the target.
    for (let i = 0; i < 10; i++) {
      const w = f.width * (0.22 + (i % 4) * 0.07);
      const y = launch.y - tr.height * 0.5 + ((i * 0.37) % 1) * tr.height * 1.4 - tr.height * 0.2;
      const streak = Fx.box(w, 3 + (i % 3) * 2, 'border-radius:3px;background:linear-gradient(90deg,#FFFFFF00,#FFFFFFcc 50%,#FFFFFF00);filter:blur(1px)');
      effects.push(Fx.spawn(fxEl, streak, { x: launch.x, y }, [
        { transform: 'translate(0,0)', opacity: 0 },
        { transform: `translate(${dx * 0.35}px,${dy * 0.3}px)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx * 0.95}px,${dy * 0.9}px)`, opacity: 0 }
      ], { duration: 420, delay: SLASH + i * 38, easing: 'linear' }));
    }
    // The vacuum orb gathers, then blasts to the target.
    const orbAt: Point = { x: launch.x + v.dir * 30, y: launch.y };
    effects.push(Fx.spawn(fxEl, Fx.box(size, size, 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 22%,#DFF2FF 48%,#9AC8F088 68%,#9AC8F000 78%);box-shadow:0 0 14px #EAF6FF'), orbAt, [
      { transform: 'scale(.2)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1, offset: (HIT - 350) / (HIT + 350) },
      { transform: `translate(${dx}px,${dy}px) scale(1.15)`, opacity: 1, offset: HIT / (HIT + 350) },
      { transform: `translate(${dx * 1.05}px,${dy * 1.05}px) scale(1.3)`, opacity: 0 }
    ], { duration: HIT + 350, delay: 200, easing: 'ease-in' }));
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FFFFFF', 0.75);
      Fx.shake(targetEl, 5);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.15, '#EAF6FF', '#FFFFFF', '#BFE0FF'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(20deg)', opacity: 0 }
        ], { duration: 400, easing: 'ease-out' }),
        Fx.spawn(fxEl, Fx.box(size * 1.3, size * 1.3, 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 16%,#EAF6FF66 45%,#EAF6FF00 70%)'), target, [
          { transform: 'scale(.3)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.4 },
          { transform: 'scale(1.4)', opacity: 0 }
        ], { duration: 450, easing: 'ease-out' })
      ];
      // White dust scatters off the target.
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.3;
        const reach = Math.max(tr.width * 0.6, 40);
        parts.push(Fx.spawn(fxEl, Fx.box(4 + (i % 3) * 2, 4 + (i % 2) * 2, 'border-radius:50%;background:#F4FAFF;box-shadow:0 0 4px #DFF2FF;filter:blur(.5px)'), target, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.65 + 14}px) scale(.6)`, opacity: 0 }
        ], { duration: 500, delay: (i * 28) % 80, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
    await Fx.anim(night, [{ opacity: 0.92 }, { opacity: 0 }], { duration: END - HIT - 200, easing: 'ease-in' });
    night.remove();
  }
}
