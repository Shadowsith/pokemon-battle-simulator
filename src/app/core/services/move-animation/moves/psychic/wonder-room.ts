import { BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';

/**
 * Wonder Room, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/c/c2/Wunderraum_Gen5.png
 *
 * The scene warps into a dark blue room of wavy glowing grid lines
 * (0.25-0.6 s), the grid swells and ripples (0.6-1.4 s) - Defense and
 * Sp. Defense are swapped in the room - then collapses back (1.4-1.8 s).
 */
export class WonderRoom {
  static async play(refs: BattleStageRefs) {
    const { fieldEl, screenFxEl } = refs;
    const W = fieldEl.clientWidth;
    const H = fieldEl.clientHeight;
    Fx.screenWash(screenFxEl, '#0A2A6A', 80, 200, '50%');

    const room = Fx.backdrop(fieldEl, 'background:linear-gradient(180deg,#04102E,#0A2A5A 60%,#123A7A)');
    // The warped room: a grid of horizontal and vertical sine waves.
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg') as unknown as HTMLElement;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;opacity:.95');
    let paths = '';
    for (let r = 0; r < 12; r++) {
      const y0 = ((r + 0.5) * H) / 12;
      let d = `M-20 ${y0}`;
      for (let x = 0; x <= W + 20; x += 22) d += ` Q${x + 11} ${y0 + 12},${x + 22} ${y0}`;
      paths += `<path d="${d}" fill="none" stroke="#7AC8FF" stroke-width="1.8" opacity=".85"/>`;
    }
    for (let c = 0; c < 18; c++) {
      const x0 = ((c + 0.5) * W) / 18;
      let d = `M${x0} -20`;
      for (let y = 0; y <= H + 20; y += 22) d += ` Q${x0 + 12} ${y + 11},${x0} ${y + 22}`;
      paths += `<path d="${d}" fill="none" stroke="#5AB0F0" stroke-width="1.4" opacity=".6"/>`;
    }
    svg.innerHTML = paths;
    room.appendChild(svg);
    await Fx.anim(room, [{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: 'ease-out' });

    // The room warps: the grid swells and ripples.
    await Fx.anim(svg, [
      { transform: 'scale(1) skewX(0deg)' },
      { transform: 'scale(1.1,1.18) skewX(5deg)', offset: 0.35 },
      { transform: 'scale(.95,1.06) skewX(-6deg)', offset: 0.65 },
      { transform: 'scale(1.05,1.12) skewX(3deg)' }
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
