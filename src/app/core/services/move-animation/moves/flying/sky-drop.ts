import { Point, BattleStageRefs } from '../../animation.types';
import { Fx } from '../../fx';
import { FxGlyphs } from '../../fx-glyphs';
import { FxEffects } from '../../fx-effects';

/** Turn 2: the pair dives down and the impact lands at `HIT` (ms). */
const HIT = 650;

/** Blue-sky backdrop while the pair is airborne. */
const SKY = 'background:linear-gradient(180deg,#7AC8F0,#B8E4FF 60%,#D8F0FF)';

/**
 * Sky Drop, after the Gen 5 animation:
 * - Gen 5: https://www.pokewiki.de/images/7/77/Freier_Fall_Gen5.png
 *
 * Turn 1 ({@link SkyDrop.lift}): the user swoops down to the target, grabs
 * it, and both shoot up out of the top of the screen inside a sky bubble.
 * Turn 2 ({@link SkyDrop.drop}): the sky rushes back in, the bubble with
 * both Pokémon dives from above onto the target and bursts (hit at 0.65 s)
 * in dust and yellow sparks; both drop back into their places.
 */
export class SkyDrop {
  /** Turn 1: grab the target and fly up out of view. */
  static async lift(refs: BattleStageRefs, launch: Point, target: Point) {
    const { launchEl, targetEl, fieldEl, fxEl } = refs;
    for (const el of [launchEl, targetEl]) el.getAnimations?.().forEach((a) => a.cancel());
    const sky = Fx.backdrop(fieldEl, SKY);
    await Fx.anim(sky, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });

    // The user swoops over to the target.
    const lo = launchEl.style.transform;
    const to = targetEl.style.transform;
    await Fx.anim(launchEl, [
      { transform: `${lo} translateX(0)` },
      { transform: `${lo} translate(${target.x - launch.x}px,${target.y - launch.y}px)` }
    ], { duration: 300, easing: 'ease-in', fill: 'none' });
    await Fx.wait(100);

    // Both shoot up out of the screen inside a bubble.
    const size = Math.max(Fx.rect(targetEl).width, 70) * 1.4;
    const bubble = Fx.box(size, size, 'border-radius:50%;background:radial-gradient(circle at 35% 28%,#ffffffcc 0 8%,#C8F6FF 25%,#5CD6F4 65%,#2A9CD8);box-shadow:0 0 14px #A8ECFF');
    Fx.place(bubble, target);
    fxEl.appendChild(bubble);
    await Fx.anim(bubble, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 0.94 }], { duration: 250, easing: 'ease-out' });
    const rise = -(Math.max(launch.y, target.y) + size + 40);
    await Promise.all([
      Fx.anim(bubble, [{ transform: 'translateY(0) scale(1)' }, { transform: `translateY(${rise}px) scale(.8,1.2)` }], { duration: 500, easing: 'ease-in' }),
      Fx.anim(launchEl, [
        { transform: `${lo} translate(${target.x - launch.x}px,${target.y - launch.y}px) scale(.6)`, opacity: 1 },
        { transform: `${lo} translate(${target.x - launch.x}px,${target.y - launch.y + rise}px) scale(.6)`, opacity: 0 }
      ], { duration: 500, easing: 'ease-in', fill: 'none' }),
      Fx.anim(targetEl, [
        { transform: `${to} scale(.6)`, opacity: 1 },
        { transform: `${to} translateY(${rise}px) scale(.6)`, opacity: 0 }
      ], { duration: 500, easing: 'ease-in', fill: 'none' })
    ]);
    bubble.remove();
    launchEl.style.opacity = '0';
    targetEl.style.opacity = '0';
    await Fx.anim(sky, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    sky.remove();
  }

  /** Turn 2: dive from the sky onto the target and burst. */
  static async drop(refs: BattleStageRefs, launch: Point, target: Point) {
    const { launchEl, targetEl, fieldEl, fxEl } = refs;
    for (const el of [launchEl, targetEl]) el.getAnimations?.().forEach((a) => a.cancel());
    launchEl.style.opacity = '0';
    targetEl.style.opacity = '0';
    const sky = Fx.backdrop(fieldEl, SKY);
    await Fx.anim(sky, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
    await Fx.wait(150);

    // The bubble with both Pokémon dives from above onto the target.
    const tr = Fx.rect(targetEl);
    const size = Math.max(tr.width, 70) * 1.4;
    const bubble = Fx.box(size, size, 'border-radius:50%;background:radial-gradient(circle at 35% 28%,#ffffffcc 0 8%,#C8F6FF 25%,#5CD6F4 65%,#2A9CD8);box-shadow:0 0 14px #A8ECFF');
    Fx.place(bubble, target);
    fxEl.appendChild(bubble);
    const rise = -(target.y + size + 40);
    const lo = launchEl.style.transform;
    const to = targetEl.style.transform;
    await Promise.all([
      Fx.anim(bubble, [{ transform: `translateY(${rise}px) scale(.8,1.2)` }, { transform: 'translateY(0) scale(1)' }], { duration: HIT - 150, easing: 'ease-in' }),
      Fx.anim(launchEl, [
        { transform: `${lo} translate(${target.x - launch.x}px,${target.y - launch.y + rise}px) scale(.6)`, opacity: 0 },
        { transform: `${lo} translate(${target.x - launch.x}px,${target.y - launch.y}px) scale(.6)`, opacity: 1, offset: 0.9 }
      ], { duration: HIT, easing: 'ease-in' }),
      Fx.anim(targetEl, [
        { transform: `${to} translateY(${rise}px) scale(.6)`, opacity: 0 },
        { transform: `${to} translateY(0) scale(.6)`, opacity: 1, offset: 0.9 }
      ], { duration: HIT, easing: 'ease-in' })
    ]);

    // Impact: the bubble bursts in dust and yellow sparks.
    await Fx.anim(bubble, [{ transform: 'scale(1)' }, { transform: 'scale(1.5,.7)', opacity: 0 }], { duration: 350, easing: 'ease-out' }).then(() => bubble.remove());
    Fx.flash(targetEl, '#FFFFFF', 0.8);
    Fx.shake(targetEl, 9);
    Fx.shakeField(fieldEl, 0.8);
    const parts: Promise<void>[] = [];
    for (let i = 0; i < 10; i++) {
      parts.push(
        Fx.spawn(fxEl, FxGlyphs.sparkStar(10 + Math.random() * 8, '#FFE04A'), target, [
          { transform: 'translate(0,0) scale(.3)', opacity: 1 },
          { transform: `translate(${(Math.random() * 2 - 1) * 70}px,${-Math.random() * 50}px) scale(1)`, opacity: 0 }
        ], { duration: 500, easing: 'ease-out' })
      );
    }
    parts.push(FxEffects.smokeCloud(fxEl, { x: target.x, y: target.y + tr.height * 0.3 }, tr.width * 1.4, tr.height * 0.5, ['#E8E0D0', '#B8AC98'], 8, 700, 400));
    await Promise.all(parts);

    // Both drop back into their places.
    await Promise.all([
      Fx.anim(launchEl, [
        { transform: `${lo} translate(${target.x - launch.x}px,${target.y - launch.y}px) scale(1)` },
        { transform: `${lo} translateX(0) scale(1)` }
      ], { duration: 350, easing: 'ease-out', fill: 'none' }),
      Fx.anim(targetEl, [{ transform: `${to} scale(1)` }, { transform: `${to} translateX(0) scale(1)` }], { duration: 350, easing: 'ease-out', fill: 'none' })
    ]);
    launchEl.style.opacity = '1';
    targetEl.style.opacity = '1';
    await Fx.anim(sky, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    sky.remove();
  }
}
