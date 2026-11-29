import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** Flames ignite at `IGNITE` (ms); the charge lands at `HIT` (ms); the stat-up aura starts at `AURA` (ms). */
const IGNITE = 350;
const HIT = 650;
const AURA = 950;

/**
 * Flame Charge, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/2/23/Nitroladung_Gen5.png
 *
 * Flames engulf the user (0-0.35 s) as it glows orange-red, then it charges
 * at the target wrapped in fire and rams it (0.35-0.65 s, hit at 0.65 s):
 * a big fiery explosion bursts on the target while it flashes red and shakes
 * (0.65-1.1 s) and embers rise off it. Then the user's Speed rises - the
 * stat-up aura plays (0.95-1.75 s).
 */
export class FlameCharge {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const size = Math.max(tr.width * (0.7 + v.power * 0.4), 50);

    const effects: Promise<void>[] = [
      Fx.glow(launchEl, 'sepia(1) saturate(6) hue-rotate(-25deg) brightness(1.45) drop-shadow(0 0 12px #FF8A2A)', HIT),
      // Flames licking up around the user.
      (async () => {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          await Fx.spawn(fxEl, FxGlyphs.firePuff(16 + (i % 3) * 6), { x: launch.x + Math.cos(a) * lr.width * 0.4, y: launch.y + Math.sin(a) * lr.height * 0.3 }, [
            { transform: 'translateY(6px) scale(.4)', opacity: 0 },
            { transform: 'translateY(-14px) scale(1)', opacity: 1, offset: 0.4 },
            { transform: 'translateY(-26px) scale(.6)', opacity: 0 }
          ], { duration: 420, delay: IGNITE - 200 + i * 40, easing: 'ease-out' });
        }
      })(),
      // The charge: dart into the target and back.
      Fx.anim(launchEl, [
        { transform: `${base} translate(0,0)` },
        { transform: `${base} translate(${v.dir * Math.abs(target.x - launch.x) * 0.8}px,${(target.y - launch.y) * 0.3}px)`, offset: HIT / 950 },
        { transform: `${base} translate(${v.dir * Math.abs(target.x - launch.x) * 0.8}px,${(target.y - launch.y) * 0.3}px)`, offset: 0.72 },
        { transform: `${base} translate(0,0)` }
      ], { duration: 950, easing: 'ease-out', fill: 'none' })
    ];
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FF6A2A', 0.75);
      Fx.shake(targetEl, 6);
      const parts: Promise<void>[] = [
        FxEffects.fireBlastCloud(fxEl, target, size, 10, '#FFD04A'),
        Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.05, '#FF7A2A', '#FFC060', '#ffffff'), target, [
          { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'scale(1.2) rotate(22deg)', opacity: 0 }
        ], { duration: 380, delay: 40, easing: 'ease-out' })
      ];
      // Embers rise off the burning target.
      for (let i = 0; i < 7; i++) {
        parts.push(Fx.spawn(fxEl, FxGlyphs.firePuff(9 + (i % 3) * 4, 'hot'), { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.3, y: target.y }, [
          { transform: 'translateY(0) scale(.5)', opacity: 0 },
          { transform: `translateY(${-tr.height * (0.3 + Math.random() * 0.3)}px) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translateY(${-tr.height * 0.75}px) scale(.5)`, opacity: 0 }
        ], { duration: 550, delay: (i * 41) % 120, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    effects.push(Fx.wait(AURA).then(() => FxEffects.statUpAura(refs, launch)));
    await Promise.all(effects);
  }
}
