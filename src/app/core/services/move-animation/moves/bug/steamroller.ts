import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxEffects } from '../../fx-effects';

/** The roller slams onto the target at `HIT` (ms). */
const HIT = 650;

/**
 * Steamroller, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/d/d5/Quetschwalze_Gen5.png
 *
 * The user darts in and curls up (0-0.3 s); a big grey spiked roller slams
 * down onto the target and grinds across it (0.3-0.65 s, hit at 0.65 s):
 * the target flashes and shakes while a brown dust cloud billows out
 * (0.65-1.2 s), then the roller fades and the target is left flattened
 * (to ~1.5 s).
 */
export class Steamroller {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, launchEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const dart = FxEffects.dart(launchEl, v.dir);
    await Fx.wait(250);

    // The spiked roller slams down and grinds across the target.
    const w = Math.max(tr.width * 1.2, 64);
    const parts: Promise<void>[] = [
      Fx.spawn(fxEl, Steamroller.rollerGlyph(w), { x: target.x - v.dir * tr.width * 0.8, y: target.y - tr.height * 0.7 }, [
        { transform: 'translate(0,0) rotate(0deg) scale(1.3)', opacity: 0 },
        { transform: `translate(${v.dir * tr.width * 0.8}px,${tr.height * 0.7}px) rotate(${v.dir * 300}deg) scale(1)`, opacity: 1, offset: HIT / 1500 },
        { transform: `translate(${v.dir * tr.width * 1.1}px,${tr.height * 0.7}px) rotate(${v.dir * 420}deg) scale(1)`, opacity: 1, offset: 0.8 },
        { transform: `translate(${v.dir * tr.width * 1.2}px,${tr.height * 0.7}px) rotate(${v.dir * 480}deg) scale(1)`, opacity: 0 }
      ], { duration: 1500, easing: 'ease-in-out' }),
      dart
    ];
    await Fx.wait(HIT);
    Fx.flash(targetEl, '#C8B89A', 0.7);
    Fx.shake(targetEl, 8);
    parts.push(FxEffects.smokeCloud(fxEl, { x: target.x, y: target.y + tr.height * 0.3 }, tr.width * 1.4, tr.height * 0.5, ['#8A6A4A', '#B89A78'], 9, 800, 500));
    // The flattened shadow left under the target.
    parts.push(
      Fx.spawn(fxEl, Fx.box(tr.width * 0.9, tr.height * 0.18, 'border-radius:50%;background:radial-gradient(ellipse,#000000aa,#00000000 70%)'), { x: target.x, y: target.y + tr.height * 0.42 }, [
        { transform: 'scale(.6)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1, offset: 0.4 },
        { transform: 'scale(1.05)', opacity: 0 }
      ], { duration: 850, easing: 'ease-out' })
    );
    await Promise.all(parts);
  }

  /** Grey spiked roller drum (SVG). */
  private static rollerGlyph(w: number): HTMLElement {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg') as unknown as HTMLElement;
    const h = w * 0.62;
    svg.setAttribute('viewBox', '0 0 100 62');
    svg.setAttribute('style', `position:absolute;overflow:visible;pointer-events:none;width:${w}px;height:${h}px;filter:drop-shadow(0 3px 4px #000000aa)`);
    let spikes = '';
    for (let i = 0; i < 8; i++) {
      const x = 6 + i * 12.5;
      spikes += `<path d="M${x} 2 L${x + 4} -6 L${x + 8} 2 Z" fill="#6A6E7A"/>`;
      spikes += `<path d="M${x} 60 L${x + 4} 68 L${x + 8} 60 Z" fill="#6A6E7A"/>`;
    }
    svg.innerHTML =
      spikes +
      '<rect x="2" y="2" width="96" height="58" rx="14" fill="#9AA0AE" stroke="#5A5E6A" stroke-width="3"/>' +
      '<rect x="10" y="8" width="80" height="46" rx="10" fill="#B8BECC"/>' +
      Array.from({ length: 5 }, (_, i) => `<circle cx="${18 + i * 16}" cy="31" r="6" fill="#7A7E8C" stroke="#5A5E6A" stroke-width="2"/>`).join('');
    return svg;
  }
}
