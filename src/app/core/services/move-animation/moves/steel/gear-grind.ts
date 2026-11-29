import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The two gears clamp onto the target at `HITS` (ms). */
const HITS = [400, 680];

/**
 * Gear Grind, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/8/8d/Klikkdiskus_Gen5.png
 *
 * The user spins up two grey gears, which fly at the target and clamp onto
 * it one after another (hits at 0.4 s and 0.68 s) from alternating sides.
 * Each grind lands with a yellow spiky burst, metal sparks and a shake of
 * the target (0.4-1.1 s).
 */
export class GearGrind {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const size = Math.max(tr.width * 0.55, 40);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;

    const effects: Promise<void>[] = [
      Fx.anim(launchEl, [
        { transform: `${base} translate(0,0)` },
        { transform: `${base} translate(${v.dir * Math.abs(dx) * 0.4}px,0)`, offset: 0.4 },
        { transform: `${base} translate(0,0)` }
      ], { duration: 800, easing: 'ease-out', fill: 'none' })
    ];
    HITS.forEach((hit, i) => {
      const side = i === 0 ? -1 : 1;
      const at: Point = { x: target.x + side * tr.width * 0.22, y: target.y - tr.height * (0.05 + i * 0.12) };
      // The gear flies in from the user's side, spinning.
      const gear = GearGrind.gearGlyph(size);
      effects.push(Fx.spawn(fxEl, gear, launch, [
        { transform: `translate(0,0) scale(.3) rotate(0deg)`, opacity: 0 },
        { transform: `translate(${dx * 0.6}px,${dy * 0.6 - 20}px) scale(.9) rotate(240deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${dx * 0.85 + side * tr.width * 0.22}px,${dy * 0.85 - tr.height * (0.05 + i * 0.12)}px) scale(1) rotate(420deg)`, opacity: 1 }
      ], { duration: hit, easing: 'ease-in' }));
      effects.push(Fx.wait(hit).then(() => {
        Fx.flash(targetEl, '#FFF2A0', 0.6);
        Fx.shake(targetEl, 5);
        const parts: Promise<void>[] = [
          Fx.spawn(fxEl, FxGlyphs.spikyBurst(size * 1.05, '#FFE04A', '#FFF6C0', '#ffffff'), at, [
            { transform: 'scale(.4) rotate(0deg)', opacity: 1 },
            { transform: 'scale(1.2) rotate(20deg)', opacity: 0 }
          ], { duration: 340, easing: 'ease-out' }),
          // The gear stays clamped a moment, grinding, then fades.
          Fx.spawn(fxEl, GearGrind.gearGlyph(size * 0.9), at, [
            { transform: 'scale(.6) rotate(0deg)', opacity: 0 },
            { transform: 'scale(1) rotate(120deg)', opacity: 0.95, offset: 0.3 },
            { transform: 'scale(.9) rotate(260deg)', opacity: 0 }
          ], { duration: 420, delay: 60, easing: 'ease-out' })
        ];
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + i;
          const reach = Math.max(tr.width * 0.5, 32);
          parts.push(Fx.spawn(fxEl, Fx.box(3 + (k % 3), 3 + (k % 2), 'border-radius:1px;background:linear-gradient(90deg,#E8E8F0,#9A9AA8);box-shadow:0 0 3px #C8C8D8'), at, [
            { transform: 'translate(0,0) scale(.4)', opacity: 0 },
            { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.5 - 8}px) scale(1)`, opacity: 1, offset: 0.4 },
            { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.7 + 10}px) scale(.5)`, opacity: 0 }
          ], { duration: 460, delay: (k * 27) % 60, easing: 'ease-out' }));
        }
        return Promise.all(parts).then(() => void 0);
      }));
    });
    await Promise.all(effects);
  }

  /** A grey cogwheel `s` px across (SVG): toothed rim, ring and hub. */
  private static gearGlyph(s: number): HTMLElement {
    const teeth = 8;
    let d = '';
    for (let i = 0; i < teeth; i++) {
      const a0 = ((i / teeth) * Math.PI * 2) - Math.PI / 2;
      const a1 = (((i + 0.35) / teeth) * Math.PI * 2) - Math.PI / 2;
      const a2 = (((i + 0.5) / teeth) * Math.PI * 2) - Math.PI / 2;
      const a3 = (((i + 0.85) / teeth) * Math.PI * 2) - Math.PI / 2;
      const p = (a: number, r: number) => `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
      d += `M${p(a0, 34)}L${p(a1, 34)}L${p(a2, 46)}L${p(a3, 46)}`;
    }
    const el = document.createElement('div');
    el.style.cssText = `width:${s}px;height:${s}px;pointer-events:none;filter:drop-shadow(0 0 4px #B8B8C8)`;
    el.innerHTML =
      `<svg viewBox="-50 -50 100 100" width="100%" height="100%" style="display:block;overflow:visible">` +
      `<path d="${d}Z" fill="#8A8A98" stroke="#5A5A68" stroke-width="2"/>` +
      `<circle cx="0" cy="0" r="30" fill="#B8B8C8" stroke="#5A5A68" stroke-width="2.5"/>` +
      `<circle cx="0" cy="0" r="12" fill="#6A6A78" stroke="#4A4A58" stroke-width="2"/></svg>`;
    return el;
  }
}
