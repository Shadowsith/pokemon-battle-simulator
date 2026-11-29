import { Point, BattleStageRefs, MoveVisual } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';

/** The cards circle the caster for `CIRCLE` ms, then are flung and land at `HIT` ms. */
const CIRCLE = 700;
const HIT = 950;

/** Pastel card faces. */
const CARD_FACES = ['#FF9AC8', '#7AC8FF', '#FFE066', '#B0F0A0', '#D8B0FF', '#FFB080'];

/**
 * Trump Card, after the Gen 4 / Gen 5 animation:
 * - Gen 4: https://www.pokewiki.de/images/4/47/Trumpfkarte_Gen4.png
 * - Gen 5: https://www.pokewiki.de/images/8/83/Trumpfkarte_Gen5.png
 *
 * Six pastel playing cards pop up around the user and spin in a tightening
 * circle (0-0.7 s). They are then flung at the target (0.7-0.95 s) and burst
 * on it in a yellow-white star flash (0.95 s) while card confetti scatters
 * and fades (0.95-1.55 s); the target flashes and shakes.
 */
export class TrumpCard {
  static async play(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const cw = 16;
    const ch = 22;
    const effects: Promise<void>[] = [];

    for (let i = 0; i < 6; i++) {
      const face = CARD_FACES[i % CARD_FACES.length];
      const card = Fx.box(cw, ch, `border-radius:3px;box-sizing:border-box;border:2px solid #FFFFFF;background:linear-gradient(160deg,${face},${face}cc 60%,#ffffff55);box-shadow:0 0 5px #FFFFFF88`);
      const a0 = (i / 6) * Math.PI * 2;
      const r0 = 46 + (i % 3) * 10;
      const spin = 300 + i * 60;
      effects.push(Fx.spawn(fxEl, card, launch, [
        { transform: `translate(${Math.cos(a0) * r0}px,${Math.sin(a0) * r0 * 0.6}px) scale(.2) rotate(0deg)`, opacity: 0 },
        { transform: `translate(${Math.cos(a0) * r0 * 0.8}px,${Math.sin(a0) * r0 * 0.5 - 14}px) scale(1) rotate(${spin * 0.5}deg)`, opacity: 1, offset: CIRCLE / (HIT + 500) },
        { transform: `translate(${Math.cos(a0) * 20}px,${Math.sin(a0) * 12 - 22}px) scale(1) rotate(${spin}deg)`, opacity: 1, offset: CIRCLE / (HIT + 500) + 0.001 },
        // Flung at the target.
        { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 20}px) scale(1) rotate(${spin + 160}deg)`, opacity: 1, offset: HIT / (HIT + 500) },
        { transform: `translate(${dx}px,${dy}px) scale(.7) rotate(${spin + 320}deg)`, opacity: 0 }
      ], { duration: HIT + 500, delay: i * 40, easing: 'ease-in-out' }));
    }
    effects.push(Fx.wait(HIT).then(() => {
      Fx.flash(targetEl, '#FFF6A0', 0.7);
      Fx.shake(targetEl, 5);
      const parts: Promise<void>[] = [
        Fx.spawn(fxEl, FxGlyphs.sparkStar(Math.max(tr.width * 0.5, 34) * (0.8 + v.power), '#FFFBE0'), target, [
          { transform: 'scale(0) rotate(0deg)', opacity: 0 },
          { transform: 'scale(1.3) rotate(45deg)', opacity: 1, offset: 0.4 },
          { transform: 'scale(0) rotate(90deg)', opacity: 0 }
        ], { duration: 420, easing: 'ease-out' }),
        Fx.spawn(fxEl, Fx.box(Math.max(tr.width, 60), Math.max(tr.width, 60), 'border-radius:50%;background:radial-gradient(circle,#FFFFFF 0 12%,#FFF6A0 40%,#FFE06A55 62%,#FFE06A00 75%)'), target, [
          { transform: 'scale(.3)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1.4)', opacity: 0 }
        ], { duration: 450, easing: 'ease-out' })
      ];
      // Card confetti scatters off the hit.
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.2;
        const reach = Math.max(tr.width * 0.7, 46);
        const face = CARD_FACES[(i + 2) % CARD_FACES.length];
        const confetti = Fx.box(cw * 0.55, ch * 0.55, `border-radius:2px;background:${face};box-shadow:0 0 3px #ffffff88`);
        parts.push(Fx.spawn(fxEl, confetti, target, [
          { transform: 'translate(0,0) rotate(0deg) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * reach * 0.6}px,${Math.sin(a) * reach * 0.45 - 8}px) rotate(${140 + i * 36}deg) scale(1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${Math.cos(a) * reach}px,${Math.sin(a) * reach * 0.6 + 16}px) rotate(${300 + i * 36}deg) scale(.6)`, opacity: 0 }
        ], { duration: 580, delay: (i * 26) % 70, easing: 'ease-out' }));
      }
      return Promise.all(parts).then(() => void 0);
    }));
    await Promise.all(effects);
  }
}
