import { BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';

/**
 * Magic Room, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/a/a0/Magieraum_Gen5.png
 *
 * The scene blacks out (0-0.25 s), then a warped room of wavy white lines
 * ripples in over the whole field (0.25-0.6 s), swells and warps
 * (0.6-1.4 s), then collapses back to black (1.4-1.8 s).
 */
export class MagicRoom {
  static async play(refs: BattleStageRefs) {
    const { fieldEl, screenFxEl } = refs;
    const W = fieldEl.clientWidth;
    const H = fieldEl.clientHeight;
    Fx.screenWash(screenFxEl, '#000000', 60, 220, '50%');

    const room = Fx.backdrop(fieldEl, 'background:#0A0A10');
    // The warped room: a grid of horizontal and vertical sine waves.
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg') as unknown as HTMLElement;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;opacity:.9');
    let paths = '';
    for (let r = 0; r < 14; r++) {
      const y0 = ((r + 0.5) * H) / 14;
      let d = `M-20 ${y0}`;
      for (let x = 0; x <= W + 20; x += 20) d += ` Q${x + 10} ${y0 + 9},${x + 20} ${y0}`;
      paths += `<path d="${d}" fill="none" stroke="#E8E8F0" stroke-width="1.6" opacity=".8"/>`;
    }
    for (let c = 0; c < 20; c++) {
      const x0 = ((c + 0.5) * W) / 20;
      let d = `M${x0} -20`;
      for (let y = 0; y <= H + 20; y += 20) d += ` Q${x0 + 9} ${y + 10},${x0} ${y + 20}`;
      paths += `<path d="${d}" fill="none" stroke="#E8E8F0" stroke-width="1.2" opacity=".55"/>`;
    }
    svg.innerHTML = paths;
    room.appendChild(svg);
    await Fx.anim(room, [{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: 'ease-out' });

    // The room warps: the grid swells and ripples.
    await Fx.anim(svg, [
      { transform: 'scale(1) skewX(0deg)' },
      { transform: 'scale(1.08,1.15) skewX(4deg)', offset: 0.35 },
      { transform: 'scale(.96,1.05) skewX(-5deg)', offset: 0.65 },
      { transform: 'scale(1.04,1.1) skewX(2deg)' }
    ], { duration: 800, easing: 'ease-in-out' });
    await Fx.anim(room, [
      { opacity: 1 },
      { opacity: 0.5, offset: 0.3 },
      { opacity: 1, offset: 0.6 },
      { opacity: 0 }
    ], { duration: 450, easing: 'linear' });
    room.remove();
  }
}
