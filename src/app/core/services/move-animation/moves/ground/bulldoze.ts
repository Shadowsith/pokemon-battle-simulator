import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxEffects } from '../../fx-effects';

/** The charge starts at `CHARGE` (ms); the target is hit at `HIT` (ms); the stat drop follows at `DROP` (ms). */
const CHARGE = 300;
const HIT = 600;
const DROP = 950;

/**
 * Bulldoze, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/9/9c/Dampfwalze_Gen5.png
 *
 * The user crouches low and charges across the ground (0-0.45 s); the
 * whole field shakes (0.3-1.0 s) while brown dust clouds sweep over it
 * toward the target side (0.3-0.95 s). The target is hit in a dust burst
 * (0.6 s) with a flash and a shake, then turns blue under stat-down bubbles
 * - its Speed drops (0.95-1.85 s).
 */
export class Bulldoze {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, dir: 1 | -1) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const f = Fx.rect(fieldEl);
    const tr = Fx.rect(targetEl);
    const base = launchEl.style.transform;

    const effects: Promise<void>[] = [
      // Crouch and charge forward, then slide home.
      Fx.anim(launchEl, [
        { transform: `${base} translate(0,0) scale(1,1)` },
        { transform: `${base} translate(${dir * 18}px,6px) scale(1,.82)`, offset: 0.45 },
        { transform: `${base} translate(${dir * 30}px,6px) scale(1,.82)`, offset: 0.6 },
        { transform: `${base} translate(0,0) scale(1,1)` }
      ], { duration: 800, easing: 'ease-out', fill: 'none' })
    ];
    for (const at of [CHARGE, HIT]) {
      effects.push(Fx.wait(at).then(() => Fx.shakeField(fieldEl, 1)));
    }
    // Dust clouds sweeping across the whole field toward the target side.
    for (let i = 0; i < 12; i++) {
      const w = f.width * (0.18 + (i % 4) * 0.06);
      const h = 14 + (i % 3) * 8;
      const y = launch.y - tr.height * 0.4 + ((i * 0.41) % 1) * tr.height * 1.5;
      const from = dir > 0 ? -w : f.width;
      const to = dir > 0 ? f.width + w : -w;
      const dust = Fx.box(w, h, 'border-radius:40%;background:radial-gradient(ellipse,#B8A88088,#8A7A5A66 60%,#8A7A5A00);filter:blur(2px)');
      effects.push(Fx.spawn(fxEl, dust, { x: from, y }, [
        { transform: 'translateX(0)', opacity: 0 },
        { transform: `translateX(${(to - from) * 0.35}px)`, opacity: 0.9, offset: 0.35 },
        { transform: `translateX(${to - from}px)`, opacity: 0 }
      ], { duration: 620, delay: CHARGE + i * 45, easing: 'linear' }));
    }
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#E8D8B0', 0.6);
      Fx.shake(targetEl, 6);
      return Promise.all([
        FxEffects.smokeCloud(fxEl, target, Math.max(tr.width, 60), Math.max(tr.height * 0.7, 46), ['#C8B898', '#8A7A5A'], 7, 500, 180),
        FxEffects.smokePuff(fxEl, target, Math.max(tr.width * 0.7, 44), ['#D8C8A8', '#A89878'])
      ]).then(() => void 0);
    }));
    effects.push(Fx.wait(DROP).then(() => FxEffects.blueStatDrop(refs, target)));
    await Promise.all(effects);
  }
}
