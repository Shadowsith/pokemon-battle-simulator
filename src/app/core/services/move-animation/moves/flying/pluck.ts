import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** The caster pecks the target at `PECK` (ms); the stolen berry is eaten from `EAT` (ms). */
const PECK = 320;
const EAT = 850;

/**
 * Pluck, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/f/f0/Pfl%C3%BCcker_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/1/16/Pfl%C3%BCcker_Gen5.png
 *
 * The user darts up to the target and pecks at it (0-0.32 s, hit at
 * 0.32 s): a yellow bite ring flares where the beak lands, the target
 * flashes yellow and shakes, and yellow crumbs knock loose and drift back
 * toward the user (0.32-0.85 s). The user then glows yellow as it eats the
 * stolen berry (0.85-1.3 s) and green HP sparkles show it healing
 * (1.0-1.9 s).
 */
export class Pluck {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const beakAt: Point = { x: target.x - v.dir * r.width * 0.32, y: target.y - r.height * 0.28 };

    // Dart up to the target and peck, then dart home.
    const lunge = Fx.anim(launchEl, [
      { transform: `${base} translate(0,0)` },
      { transform: `${base} translate(${v.dir * (Math.abs(target.x - launch.x) * 0.55)}px,${(target.y - launch.y) * 0.45}px)`, offset: PECK / 650 },
      { transform: `${base} translate(${v.dir * (Math.abs(target.x - launch.x) * 0.55)}px,${(target.y - launch.y) * 0.45}px)`, offset: 0.55 },
      { transform: `${base} translate(0,0)` }
    ], { duration: 650, easing: 'ease-out', fill: 'none' });

    const effects: Promise<void>[] = [lunge];
    effects.push(Fx.wait(PECK).then(() => {
      Fx.flash(targetEl, '#FFE86A', 0.55);
      Fx.shake(targetEl, 4);
      const parts: Promise<void>[] = [
        // Yellow bite ring where the beak lands.
        Fx.spawn(fxEl, Fx.box(34, 34, 'border-radius:50%;border:4px solid #FFD83A;box-shadow:0 0 10px #FFC020,inset 0 0 6px #FFC020'), beakAt, [
          { transform: 'scale(.4)', opacity: 0 },
          { transform: 'scale(1.15)', opacity: 1, offset: 0.4 },
          { transform: 'scale(1.5)', opacity: 0 }
        ], { duration: 320, easing: 'ease-out' }),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(30, '#FFE04A', '#FFF6C0', '#ffffff'), beakAt, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.1) rotate(20deg)', opacity: 0 }
        ], { duration: 280, easing: 'ease-out' })
      ];
      // Yellow crumbs knock loose and drift back to the user's beak.
      for (let i = 0; i < 8; i++) {
        const crumb = Fx.box(3 + (i % 3), 3 + (i % 2) * 2, 'border-radius:1px;background:#FFD83A;box-shadow:0 0 3px #FFC020');
        const start: Point = { x: beakAt.x + (Math.random() * 2 - 1) * 12, y: beakAt.y + (Math.random() * 2 - 1) * 10 };
        const dx = launch.x - start.x;
        const dy = launch.y - r.height * 0.2 - start.y;
        parts.push(Fx.spawn(fxEl, crumb, start, [
          { transform: 'translate(0,0) rotate(0deg)', opacity: 0 },
          { transform: `translate(${dx * 0.3}px,${dy * 0.3 - 14}px) rotate(${90 + i * 40}deg)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${dx}px,${dy}px) rotate(${200 + i * 40}deg) scale(.5)`, opacity: 0 }
        ], { duration: 480, delay: 40 + i * 45, easing: 'ease-in' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    // The stolen berry: the user glows yellow, then heals.
    effects.push(Fx.wait(EAT).then(() => Promise.all([
      Fx.glow(launchEl, 'sepia(1) saturate(5) hue-rotate(8deg) brightness(1.35) drop-shadow(0 0 8px #FFE04A)', 550),
      (async () => {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const s = 18 + (i % 3) * 3;
          await Fx.spawn(fxEl, FxGlyphs.sparkStar(s, '#FFE86A'), launch, [
            { transform: `translate(${Math.cos(a) * 16}px,${Math.sin(a) * 12 - 10}px) scale(0) rotate(0deg)`, opacity: 0 },
            { transform: `translate(${Math.cos(a) * 30}px,${Math.sin(a) * 22 - 22}px) scale(1) rotate(45deg)`, opacity: 1, offset: 0.4 },
            { transform: `translate(${Math.cos(a) * 38}px,${Math.sin(a) * 30 - 34}px) scale(0) rotate(90deg)`, opacity: 0 }
          ], { duration: 450, delay: i * 55, easing: 'ease-out' });
        }
      })()
    ]).then(() => void 0)));
    effects.push(Fx.wait(EAT + 150).then(() => FxEffects.healSparkles(refs, launch)));
    await Promise.all(effects);
  }
}
