import { Point, BattleStageRefs, MoveVisual, MoveAnimRegistry } from '../animation.types';
import { DIM_BACKDROP } from '../animation.constants';
import { Fx } from '../fx';
import { FxGlyphs } from '../fx-glyphs';
import { FxEffects } from '../fx-effects';
import { Acrobatics } from './flying/acrobatics';
import { AerialAce } from './flying/aerial-ace';
import { AirCutter } from './flying/air-cutter';
import { AirSlash } from './flying/air-slash';
import { BraveBird } from './flying/brave-bird';
import { Defog } from './flying/defog';
import { DragonAscent } from './flying/dragon-ascent';
import { FeatherDance } from './flying/feather-dance';
import { Hurricane } from './flying/hurricane';
import { Pluck } from './flying/pluck';
import { Roost } from './flying/roost';
import { Tailwind } from './flying/tailwind';
import { WingAttack } from './flying/wing-attack';
import { Chatter } from './flying/chatter';
import { SkyDrop } from './flying/sky-drop';

/** Hand-made animations for Flying-type moves (Acrobatics, Aerial Ace, Air Cutter, Air Slash, Brave Bird, Chatter, Defog, Dragon Ascent, Feather Dance, Hurricane, Pluck, Roost, Sky Drop, Tailwind and Wing Attack live in `flying/`). */
export class FlyingMoveAnimations {
  /** Hand-made Flying move animations, by @pkmn/sim move id. */
  static readonly anims: MoveAnimRegistry = {
    acrobatics: (refs, launch, target, v) => Acrobatics.play(refs, launch, target, v),
    aerialace: (refs, launch, target, v) => AerialAce.play(refs, launch, target, v),
    aeroblast: (refs, launch, target, v) => FlyingMoveAnimations.playAeroblast(refs, launch, target, v),
    aircutter: (refs, _launch, target) => AirCutter.play(refs, target),
    airslash: (refs, launch, target) => AirSlash.play(refs, launch, target),
    bounce: (refs, _launch, target) => FlyingMoveAnimations.playBounceDown(refs, target),
    bravebird: (refs, launch, target) => BraveBird.play(refs, launch, target),
    chatter: (refs, launch) => Chatter.play(refs, launch),
    defog: (refs, launch, target) => Defog.play(refs, launch, target),
    dragonascent: (refs, launch, target, v) => DragonAscent.play(refs, launch, target, v),
    drillpeck: (refs, _launch, target, v) => FlyingMoveAnimations.playDrillPeck(refs, target, v),
    featherdance: (refs, _launch, target) => FeatherDance.play(refs, target),
    fly: (refs, _launch, target) => FlyingMoveAnimations.playFlyDown(refs, target),
    gust: (refs, _launch, target) => FlyingMoveAnimations.playGust(refs, target),
    hurricane: (refs, launch, target) => Hurricane.play(refs, launch, target),
    mirrormove: (refs, _launch, target) => FlyingMoveAnimations.playMirrorMove(refs, target),
    oblivionwing: (refs, launch, target, v) => FlyingMoveAnimations.playOblivionWing(refs, launch, target, v),
    peck: (refs, _launch, target, v) => FlyingMoveAnimations.playPeck(refs, target, v),
    pluck: (refs, launch, target, v) => Pluck.play(refs, launch, target, v),
    roost: (refs, launch) => Roost.play(refs, launch),
    skydrop: (refs, launch, target) => SkyDrop.drop(refs, launch, target),
    skyattack: (refs, launch, target) => FlyingMoveAnimations.playSkyAttack(refs, launch, target),
    tailwind: (refs, launch) => Tailwind.play(refs, launch),
    wingattack: (refs, _launch, target, v) => WingAttack.play(refs, target, v)
  };

  /**
   * Mirror Move, after the Gen 5 animation (Gen 4 shows only the copied move):
   * - Gen 4: https://www.pokewiki.de/images/6/65/Spiegeltrick_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/c/cf/Spiegeltrick_Gen5.png
   *
   * The scene goes dark (0-0.28 s); a ring of white glints wheels round the
   * target, twinkling as it closes in (0.28-1.2 s), and vanishes into it with
   * a white flash; the scene clears (1.2-1.5 s). The copied move plays after.
   */
  private static async playMirrorMove(refs: BattleStageRefs, target: Point) {
    const { fieldEl, fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const dim = Fx.backdrop(fieldEl, DIM_BACKDROP);
    await Fx.anim(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' });
    const rx = Math.max(r.width * 0.75, 50);
    const ry = Math.max(r.height * 0.45, 30);
    const count = 12;
    const steps = 16;
    const glints = Array.from({ length: count }, (_, i) => {
      const frames: Keyframe[] = [];
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const a = (Math.PI * 2 * i) / count + t * Math.PI * 1.5;
        const shrink = 1 - t * 0.85;
        frames.push({
          transform: `translate(${Math.cos(a) * rx * shrink}px,${Math.sin(a) * ry * shrink}px) scale(${0.6 + 0.4 * Math.abs(Math.sin(t * Math.PI * 3 + i))})`,
          opacity: k === 0 ? 0 : 1
        });
      }
      return Fx.spawn(fxEl, Fx.box(6, 6, 'border-radius:50%;background:#ffffff;box-shadow:0 0 6px #ffffff,0 0 10px #CFE8FF'), target, frames, {
        duration: 920,
        easing: 'ease-in'
      });
    });
    await Promise.all(glints);
    Fx.flash(targetEl, '#ffffff', 0.7);
    await Fx.anim(dim, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    dim.remove();
  }

  /** Turn-1 animations of two-turn Flying moves, by @pkmn/sim move id. */
  static readonly chargeAnims: MoveAnimRegistry = {
    bounce: (refs, launch) => FlyingMoveAnimations.playBounceUp(refs, launch),
    fly: (refs, launch) => FlyingMoveAnimations.playFlyUp(refs, launch),
    skydrop: (refs, launch, target) => SkyDrop.lift(refs, launch, target),
    skyattack: (refs, launch) => FlyingMoveAnimations.playSkyAttackCharge(refs, launch)
  };

  /**
   * Gust, after the Gen 4 / Gen 5 animation:
   * - Gen 4: https://www.pokewiki.de/images/e/e3/Windsto%C3%9F_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/2/26/Windsto%C3%9F_Gen5.png
   *
   * A whirl of grey-beige dust clouds springs up round the target's feet and
   * sweeps round it twice, rising a little (0-1.1 s), with brown bits of
   * debris flung round in it; the target shakes in the wind (hit at 0.3 s)
   * and the clouds blow apart (to ~1.3 s).
   */
  private static async playGust(refs: BattleStageRefs, target: Point) {
    const { fieldEl, fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const foot = Fx.footOf(targetEl, fieldEl);
    const rx = Math.max(r.width * 0.6, 40);
    const ry = Math.max(r.width * 0.16, 10);
    const centre: Point = { x: target.x, y: foot.y - r.height * 0.15 };
    const whirl = (a0: number, el: HTMLElement, rise: number, duration: number, delay: number) => {
      const frames: Keyframe[] = [];
      const steps = 16;
      for (let k = 0; k <= steps; k++) {
        const a = a0 + (k / steps) * Math.PI * 4;
        const t = k / steps;
        frames.push({
          transform: `translate(${Math.cos(a) * rx * (0.6 + 0.4 * t)}px,${Math.sin(a) * ry - rise * t}px) scale(${0.6 + 0.6 * t})`,
          opacity: k === 0 ? 0 : k === steps ? 0 : 0.85
        });
      }
      return Fx.spawn(fxEl, el, centre, frames, { duration, easing: 'linear', delay });
    };
    const effects: Promise<void>[] = [];
    for (let i = 0; i < 14; i++) {
      const s = Math.max(r.width * 0.3, 24) * (0.7 + Math.random() * 0.5);
      const cloud = Fx.box(s, s * 0.75, 'border-radius:50%;background:radial-gradient(circle at 45% 45%,#F4F0E8,#D8D0C0 45%,#B8B0A000 72%);filter:blur(1px)');
      effects.push(whirl((i / 14) * Math.PI * 2, cloud, r.height * (0.2 + Math.random() * 0.3), 1100, i * 15));
    }
    for (let i = 0; i < 8; i++) {
      const s = 3 + Math.random() * 3;
      effects.push(whirl(Math.random() * Math.PI * 2, Fx.box(s, s, 'background:#6E5232'), r.height * (0.4 + Math.random() * 0.4), 1000, 100 + i * 40));
    }
    await Fx.wait(300);
    Fx.flash(targetEl, '#ffffff', 0.5);
    for (let t = 0; t < 700; t += 175) setTimeout(() => Fx.shake(targetEl, 4), t);
    await Promise.all(effects);
  }

  /**
   * Oblivion Wing, after the XY animation: letterbox bars slide in over a dark
   * teal scene (0-0.25 s) and a crimson sphere swells round the user with red
   * flares (0.25-0.85 s). The bars leave and a huge crimson beam slashes down
   * from the sky onto the target (1.0-1.75 s, hit at 1.15 s), throwing up
   * smoke and rubble. Magenta energy then drains from the target back to the
   * user (1.75-2.65 s), which glows and gets green heal sparkles (to ~3.55 s).
   */
  private static async playOblivionWing(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const W = fieldEl.clientWidth;
    const H = fieldEl.clientHeight;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const foot = Fx.footOf(targetEl, fieldEl);

    const dark = Fx.backdrop(fieldEl, 'background:radial-gradient(circle at 50% 50%,#123A3A,#041414)');
    Fx.anim(dark, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
    const bars: HTMLElement[] = [];
    for (const edge of ['top', 'bottom']) {
      const bar = document.createElement('div');
      bar.style.cssText = `position:absolute;left:0;right:0;${edge}:0;height:${H * 0.16}px;background:#000;pointer-events:none;z-index:5`;
      fxEl.appendChild(bar);
      bars.push(bar);
      Fx.anim(bar, [{ transform: `translateY(${edge === 'top' ? -100 : 100}%)` }, { transform: 'translateY(0)' }], { duration: 250, easing: 'ease-out' });
    }
    await Fx.wait(250);

    // The crimson sphere round the user, with red flares licking off it.
    const size = Math.max(lr.height * 1.3, 100);
    const sphere = document.createElement('div');
    sphere.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#FF8AA866 0 30%,#E0204A88 55%,#A00A2Acc 68%,#60001A00 72%);box-shadow:0 0 18px #E0204A`;
    Fx.place(sphere, launch);
    fxEl.appendChild(sphere);
    const sphereDone = Fx.anim(sphere, [
      { transform: 'scale(.2)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1, offset: 0.5 },
      { transform: 'scale(1.1)', opacity: 1, offset: 0.8 },
      { transform: 'scale(1.3)', opacity: 0 }
    ], { duration: 600, easing: 'ease-out' }).then(() => sphere.remove());
    for (let i = 0; i < 5; i++) {
      const len = size * (0.6 + Math.random() * 0.4);
      const ang = -90 + v.dir * (20 + Math.random() * 50);
      const flare = document.createElement('div');
      flare.style.cssText = `position:absolute;left:${launch.x}px;top:${launch.y - 3}px;width:${len}px;height:6px;transform-origin:0 50%;border-radius:3px;pointer-events:none;background:linear-gradient(90deg,#FF204A00,#FF204A,#FFB0C0)`;
      fxEl.appendChild(flare);
      Fx.anim(flare, [
        { transform: `rotate(${ang}deg) scaleX(0)`, opacity: 1 },
        { transform: `rotate(${ang}deg) scaleX(1)`, opacity: 0 }
      ], { duration: 380, delay: 150 + i * 50, easing: 'ease-out' }).then(() => flare.remove());
    }
    await sphereDone;
    await Promise.all(bars.map((bar, i) => Fx.anim(bar, [{ transform: 'translateY(0)' }, { transform: `translateY(${i ? 100 : -100}%)` }], { duration: 150, easing: 'ease-in' })));
    bars.forEach((b) => b.remove());

    // The beam slashes down from the sky (on the user's side) onto the target.
    const from: Point = { x: target.x - v.dir * W * 0.3, y: -30 };
    const dx = foot.x - from.x;
    const dy = foot.y - from.y;
    const len = Math.hypot(dx, dy);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const thick = Math.max(tr.width * 0.9, 60);
    const beam = document.createElement('div');
    beam.style.cssText =
      `position:absolute;left:${from.x}px;top:${from.y - thick / 2}px;width:${len + thick * 0.3}px;height:${thick}px;transform-origin:0 50%;pointer-events:none;` +
      'background:linear-gradient(180deg,#FF103A00,#E0103Acc 20%,#FF4A6A 40%,#FFD0DA 50%,#FF4A6A 60%,#E0103Acc 80%,#FF103A00);filter:blur(1px)';
    fxEl.appendChild(beam);
    const beamDone = Fx.anim(beam, [
      { transform: `rotate(${angle}deg) scaleX(0) scaleY(.6)`, opacity: 1 },
      { transform: `rotate(${angle}deg) scaleX(1) scaleY(1)`, opacity: 1, offset: 0.2 },
      { transform: `rotate(${angle}deg) scaleX(1) scaleY(.9)`, opacity: 1, offset: 0.7 },
      { transform: `rotate(${angle}deg) scaleX(1) scaleY(0)`, opacity: 0.6 }
    ], { duration: 750, easing: 'ease-out' }).then(() => beam.remove());
    await Fx.wait(150);
    Fx.flash(targetEl, '#FF6A8A', 0.9);
    Fx.shake(targetEl, 7);
    Fx.shakeField(fieldEl, 0.7);
    const hitTint = Fx.anim(targetEl, [
      { filter: 'none' },
      { filter: 'sepia(1) saturate(4) hue-rotate(-50deg) brightness(1.1)', offset: 0.25 },
      { filter: 'none' }
    ], { duration: 650, easing: 'ease-out', fill: 'none' });
    const rubble: Promise<unknown>[] = [FxEffects.smokePuff(fxEl, foot, Math.max(tr.width * 1.5, 110), ['#8A8A90', '#5A5A62'])];
    for (let i = 0; i < 7; i++) {
      const rock = FxGlyphs.rockChunk(6 + Math.random() * 8);
      rock.style.filter = 'brightness(.5) saturate(.4)';
      Fx.place(rock, foot);
      fxEl.appendChild(rock);
      const ang = -Math.PI / 2 + (Math.random() * 2 - 1) * 1.1;
      const d = tr.width * (0.6 + Math.random() * 0.6);
      rubble.push(
        Fx.anim(rock, [
          { transform: 'translate(0,0)', opacity: 1 },
          { transform: `translate(${Math.cos(ang) * d}px,${Math.sin(ang) * d}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: 0.6 },
          { transform: `translate(${Math.cos(ang) * d * 1.2}px,${Math.sin(ang) * d + 25}px) rotate(${Math.random() * 540}deg)`, opacity: 0 }
        ], { duration: 600, easing: 'ease-out' }).then(() => rock.remove())
      );
    }
    await Promise.all([beamDone, hitTint, ...rubble]);

    // The drain: magenta orbs flow from the target back to the user, then green heal sparkles.
    const orbs: Promise<void>[] = [];
    for (let i = 0; i < 10; i++) {
      const s = 10 + Math.random() * 10;
      const orb = document.createElement('div');
      orb.style.cssText = `width:${s}px;height:${s}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#ffffff 0 20%,#FF70D0 50%,#C020A000 72%);box-shadow:0 0 8px #FF40C0`;
      const start: Point = { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.3, y: target.y + (Math.random() * 2 - 1) * tr.height * 0.3 };
      Fx.place(orb, start);
      fxEl.appendChild(orb);
      const ex = launch.x - start.x;
      const ey = launch.y - start.y;
      const lift = 30 + Math.random() * 40;
      orbs.push(
        Fx.anim(orb, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${ex * 0.5}px,${ey * 0.5 - lift}px) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${ex}px,${ey}px) scale(.6)`, opacity: 0.8 }
        ], { duration: 550, delay: i * 40, easing: 'ease-in-out' }).then(() => orb.remove())
      );
    }
    await Promise.all(orbs);
    Fx.flash(launchEl, '#FF40C0', 0.6);
    const clear = Fx.anim(dark, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 300, easing: 'ease-in' });
    await Promise.all([FxEffects.healSparkles(refs, launch), clear]);
    dark.remove();
  }

  /**
   * Aeroblast: a cyan vortex swirls up behind the battle while streams of air
   * gather into a white-blue orb in front of the caster; then the orb fires a
   * coiling beam of air rings into the target.
   */
  private static async playAeroblast(refs: BattleStageRefs, launch: Point, target: Point, v: MoveVisual) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const field = Fx.rect(fieldEl);
    const lr = Fx.rect(launchEl);
    const orbAt: Point = { x: launch.x + v.dir * Math.max(lr.width * 0.45, 36), y: launch.y };

    // Cyan vortex backdrop, turning slowly round the orb (0-0.3 s fade in).
    const bg = Fx.backdrop(fieldEl, 'background:#5CCFE0');
    const reach = Math.hypot(field.width, field.height);
    const swirl = document.createElement('div');
    swirl.style.cssText =
      `position:absolute;left:${orbAt.x - reach}px;top:${orbAt.y - reach}px;width:${reach * 2}px;height:${reach * 2}px;` +
      'background:repeating-radial-gradient(circle,#ffffff33 0 5px,#ffffff00 5px 26px),' +
      'repeating-conic-gradient(from 0deg,#8FE6F2 0 14deg,#3FBCD6 14deg 30deg,#6AD8EA 30deg 45deg)';
    bg.appendChild(swirl);
    swirl.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-120deg)' }], { duration: 2600, easing: 'linear' });
    await Fx.anim(bg, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });

    // 1. Air gathers into the orb (0.3-1.2 s).
    const orbSize = Math.max(lr.height * 0.5, 40);
    const orb = document.createElement('div');
    orb.style.cssText = `position:absolute;width:${orbSize}px;height:${orbSize}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#fff 0 25%,#DFF6FF 45%,#8FD8F0aa 65%,#5CCFE000 75%);box-shadow:0 0 18px #ffffff`;
    Fx.place(orb, orbAt);
    fxEl.appendChild(orb);
    const rings = [0, 1].map((i) => {
      const ring = document.createElement('div');
      ring.style.cssText = `position:absolute;width:${orbSize * 1.3}px;height:${orbSize * 0.45}px;border-radius:50%;pointer-events:none;border:2.5px solid #F0FBFFdd;box-shadow:0 0 6px #BFEFFF`;
      Fx.place(ring, orbAt);
      fxEl.appendChild(ring);
      ring.animate([{ transform: `rotate(${i * 90}deg)` }, { transform: `rotate(${i * 90 + 360}deg)` }], { duration: 700, iterations: Infinity });
      return ring;
    });
    Fx.anim(orb, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 900, easing: 'ease-in', fill: 'forwards' });
    rings.forEach((ring) => Fx.anim(ring, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-in', fill: 'forwards' }));
    const gather: Promise<void>[] = [];
    for (let i = 0; i < 16; i++) {
      const ang = Math.random() * Math.PI * 2;
      const d = orbSize * (1.6 + Math.random() * 1.2);
      const len = 18 + Math.random() * 16;
      const streak = document.createElement('div');
      streak.style.cssText = `position:absolute;width:${len}px;height:3px;border-radius:3px;pointer-events:none;background:linear-gradient(90deg,#ffffff00,#ffffff);box-shadow:0 0 4px #BFEFFF`;
      Fx.place(streak, orbAt);
      fxEl.appendChild(streak);
      const deg = (ang * 180) / Math.PI;
      // Each streak spirals inward along its own line, pointing at the orb.
      gather.push(
        Fx.anim(streak, [
          { transform: `rotate(${deg}deg) translateX(${-d}px)`, opacity: 0 },
          { transform: `rotate(${deg + 25}deg) translateX(${-d * 0.5}px)`, opacity: 1, offset: 0.5 },
          { transform: `rotate(${deg + 50}deg) translateX(${-orbSize * 0.2}px) scaleX(.3)`, opacity: 0 }
        ], { duration: 450, easing: 'ease-in', delay: Math.random() * 450 }).then(() => streak.remove())
      );
    }
    await Promise.all([...gather, Fx.wait(900)]);

    // 2. The coiling air beam (1.2-~2.1 s): rings stream from the orb into the target.
    const dx = target.x - orbAt.x;
    const dy = target.y - orbAt.y;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const count = 22;
    const gap = 26;
    const travel = 300;
    const flights: Promise<void>[] = [];
    for (let i = 0; i < count; i++) {
      const ring = document.createElement('div');
      ring.style.cssText = `position:absolute;width:16px;height:${orbSize * 0.9}px;border-radius:50%;pointer-events:none;border:2.5px solid #ffffffee;background:radial-gradient(ellipse,#ffffff00 45%,#BFEFFF55);box-shadow:0 0 8px #BFEFFF`;
      Fx.place(ring, orbAt);
      fxEl.appendChild(ring);
      const tilt = (i % 4) * 12 - 18; // the coil: each ring leans a little differently
      flights.push(
        Fx.anim(ring, [
          { transform: `translate(0,0) rotate(${angle + tilt}deg) scale(.5)`, opacity: 0 },
          { transform: `translate(${dx * 0.15}px,${dy * 0.15}px) rotate(${angle + tilt}deg) scale(.7)`, opacity: 0.95, offset: 0.15 },
          { transform: `translate(${dx}px,${dy}px) rotate(${angle + tilt}deg) scale(1.5)`, opacity: 0.2 }
        ], { duration: travel, easing: 'linear', delay: i * gap }).then(() => {
          ring.remove();
          if (i % 5 === 0) {
            Fx.flash(targetEl, '#DFF6FF', 0.6);
            Fx.shake(targetEl, 5);
          }
        })
      );
    }
    // The orb shrinks as it fires.
    const orbDone = Fx.anim(orb, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.4)', opacity: 0 }], {
      duration: count * gap,
      easing: 'ease-in'
    }).then(() => {
      orb.remove();
      rings.forEach((ring) => ring.remove());
    });
    rings.forEach((ring) => Fx.anim(ring, [{ opacity: 1 }, { opacity: 0 }], { duration: count * gap, easing: 'ease-in', fill: 'forwards' }));
    await Promise.all([...flights, orbDone]);
    Fx.flash(targetEl, '#ffffff', 0.7);
    await Fx.wait(200);

    await Fx.anim(bg, [{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: 'ease-in' });
    bg.remove();
  }

  /** A glowing blue light orb with a white core (Sky Attack). */
  private static blueOrb(size: number): HTMLElement {
    const orb = document.createElement('div');
    orb.style.cssText = `position:absolute;width:${size}px;height:${size}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#fff 0 18%,#9DB8FF 40%,#3C5CFF 65%,#2A3CFF00);box-shadow:0 0 ${size * 0.6}px #4D6BFF`;
    return orb;
  }

  /**
   * Sky Attack, turn 1: the scene turns very dark, blue lights twinkle all
   * over the caster as it charges, then it glows white for a moment.
   */
  private static async playSkyAttackCharge(refs: BattleStageRefs, launch: Point) {
    const { fieldEl, fxEl, launchEl } = refs;
    const dim = Fx.backdrop(fieldEl, 'background:radial-gradient(circle at 50% 45%,#232A3C,#0C0F18)');
    await Fx.anim(dim, [{ opacity: 0 }, { opacity: 0.92 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });

    const r = Fx.rect(launchEl);
    const rx = Math.max(r.width * 0.5, 32);
    const ry = Math.max(r.height * 0.5, 32);
    const lights: Promise<void>[] = [];
    for (let i = 0; i < 18; i++) {
      const orb = FlyingMoveAnimations.blueOrb(8 + Math.random() * 10);
      const off = { x: (Math.random() * 2 - 1) * rx, y: (Math.random() * 2 - 1) * ry };
      Fx.place(orb, { x: launch.x + off.x, y: launch.y + off.y });
      fxEl.appendChild(orb);
      // Each light flares up, then drifts a little toward the caster's centre.
      lights.push(
        Fx.anim(orb, [
          { transform: 'translate(0,0) scale(0)', opacity: 0 },
          { transform: 'translate(0,0) scale(1.2)', opacity: 1, offset: 0.35 },
          { transform: `translate(${-off.x * 0.4}px,${-off.y * 0.4}px) scale(.4)`, opacity: 0 }
        ], { duration: 650, easing: 'ease-out', delay: Math.random() * 800 }).then(() => orb.remove())
      );
    }
    await Promise.all(lights);

    await Fx.anim(launchEl, [
      { filter: 'brightness(1)' },
      { filter: 'brightness(2.4) drop-shadow(0 0 12px #ffffff)', offset: 0.4 },
      { filter: 'brightness(1)' }
    ], { duration: 450, easing: 'ease-out', fill: 'none' });

    await Fx.anim(dim, [{ opacity: 0.92 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    dim.remove();
  }

  /**
   * Sky Attack, turn 2: a bright blue sky fills the background with blue
   * streaks racing left along its top and bottom edges; a sparkling blue
   * cloud of light shoots from the caster into the target. On the hit the
   * scene goes black while the blue light bursts on the target.
   */
  private static async playSkyAttack(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fieldEl, fxEl, targetEl } = refs;
    const sky = Fx.backdrop(fieldEl, 'background:linear-gradient(180deg,#1E8FE8,#5CC4FF 30%,#7FD6FF 50%,#5CC4FF 70%,#1E8FE8)');
    await Fx.anim(sky, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
    const streaks = FlyingMoveAnimations.edgeStreaks(sky, 1100);

    // A cluster of blue lights and white stars races to the target.
    await Fx.wait(250);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const travel = 380;
    const flight: Promise<void>[] = [];
    for (let i = 0; i < 12; i++) {
      const el = i % 3 ? FlyingMoveAnimations.blueOrb(14 + Math.random() * 16) : FxGlyphs.sparkStar(12 + Math.random() * 8, '#BFD0FF');
      Fx.place(el, { x: launch.x + (Math.random() * 2 - 1) * 14, y: launch.y + (Math.random() * 2 - 1) * 14 });
      fxEl.appendChild(el);
      flight.push(
        Fx.anim(el, [
          { transform: 'translate(0,0) scale(.6)', opacity: 0 },
          { transform: `translate(${dx * 0.1}px,${dy * 0.1}px) scale(1)`, opacity: 1, offset: 0.1 },
          { transform: `translate(${dx}px,${dy}px) scale(1.1)`, opacity: 1 }
        ], { duration: travel, easing: 'ease-in', delay: Math.random() * 90 }).then(() => el.remove())
      );
    }
    await Promise.all(flight);

    // Hit: the scene goes black, blue light bursts on the target, it blinks.
    // On top of the sky (and its streaks), still behind platforms and sprites.
    const black = document.createElement('div');
    black.style.cssText = 'position:absolute;inset:0;background:#000';
    sky.appendChild(black);
    Fx.anim(black, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out', fill: 'forwards' });
    const r = Fx.rect(targetEl);
    const rad = Math.max(r.width * 0.45, 34);
    const burst: Promise<void>[] = [];
    for (let i = 0; i < 14; i++) {
      const el = i % 3 ? FlyingMoveAnimations.blueOrb(16 + Math.random() * 18) : FxGlyphs.sparkStar(16 + Math.random() * 10, '#DCE6FF');
      Fx.place(el, { x: target.x + (Math.random() * 2 - 1) * rad * 0.4, y: target.y + (Math.random() * 2 - 1) * rad * 0.4 });
      fxEl.appendChild(el);
      const ang = Math.random() * Math.PI * 2;
      const d = rad * (0.4 + Math.random() * 0.6);
      burst.push(
        Fx.anim(el, [
          { transform: 'translate(0,0) scale(.4)', opacity: 1 },
          { transform: `translate(${Math.cos(ang) * d}px,${Math.sin(ang) * d}px) scale(1.2)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${Math.cos(ang) * d * 1.2}px,${Math.sin(ang) * d * 1.2}px) scale(.6)`, opacity: 0 }
        ], { duration: 650, easing: 'ease-out', delay: Math.random() * 120 }).then(() => el.remove())
      );
    }
    Fx.shakeField(fieldEl, 0.6);
    await Promise.all([Fx.blink(targetEl), ...burst, streaks]);

    await Fx.anim(sky, [{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: 'ease-in' });
    sky.remove();
  }

  /** Blue streaks race leftward along the top and bottom edges of `layer` for `duration` ms. */
  private static edgeStreaks(layer: HTMLElement, duration: number): Promise<void> {
    const { width, height } = Fx.rect(layer);
    const runs: Promise<void>[] = [];
    const count = 26;
    for (let i = 0; i < count; i++) {
      const len = 40 + Math.random() * 60;
      const h = 4 + Math.random() * 4;
      const top = i % 2 ? Math.random() * height * 0.16 : height * (0.84 + Math.random() * 0.14);
      const streak = document.createElement('div');
      streak.style.cssText = `position:absolute;left:0;top:${top}px;width:${len}px;height:${h}px;border-radius:${h}px;pointer-events:none;background:linear-gradient(90deg,#E8F6FF,#2E7FE0 60%,#2E7FE000)`;
      layer.appendChild(streak);
      const travel = 350 + Math.random() * 200;
      runs.push(
        Fx.anim(streak, [
          { transform: `translateX(${width}px)` },
          { transform: `translateX(${-len}px)` }
        ], { duration: travel, easing: 'linear', delay: (i / count) * (duration - travel) }).then(() => streak.remove())
      );
    }
    return Promise.all(runs).then(() => void 0);
  }

  /**
   * Fly, turn 1: the sky backdrop rushes downward (streaks moving up), a blue
   * bubble forms around the user, which fades into it, and the bubble shoots
   * up out of the top of the screen.
   */
  static async playFlyUp(refs: BattleStageRefs, launch: Point) {
    const { launchEl: el, fieldEl, fxEl } = refs;
    el.getAnimations?.().forEach((a) => a.cancel());
    const r = Fx.rect(el);
    const sky = FlyingMoveAnimations.skyBackdrop(fieldEl, 'up');
    await Fx.anim(sky, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });

    const size = Math.max(Math.max(r.width, r.height) * 1.05, 60);
    const bubble = FlyingMoveAnimations.skyBubble(size);
    Fx.place(bubble, launch);
    fxEl.appendChild(bubble);
    Fx.anim(el, [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(.6)', opacity: 0 }
    ], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    await Fx.anim(bubble, [
      { transform: 'scale(0)', opacity: 0 },
      { transform: 'scale(1.1)', opacity: 0.92, offset: 0.7 },
      { transform: 'scale(1)', opacity: 0.92 }
    ], { duration: 320, easing: 'ease-out' });
    await Fx.wait(150);
    await Fx.anim(bubble, [
      { transform: 'translateY(0) scale(1,1)' },
      { transform: `translateY(${-(launch.y + size)}px) scale(.85,1.2)` }
    ], { duration: 550, easing: 'ease-in' });
    bubble.remove();
    el.style.opacity = '0';

    await Fx.wait(200);
    await Fx.anim(sky, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    sky.remove();
  }

  /**
   * Fly, turn 2: the sky backdrop returns (streaks now moving down), a white
   * glowing orb dives from above onto the target with a burst of yellow
   * sparks, then the user drops back into its place.
   */
  private static async playFlyDown(refs: BattleStageRefs, target: Point) {
    const { launchEl, fieldEl, fxEl, targetEl } = refs;
    // Away in the sky until the end (also when Power Herb skipped turn 1).
    launchEl.getAnimations?.().forEach((a) => a.cancel());
    launchEl.style.opacity = '0';
    const r = Fx.rect(targetEl);
    const sky = FlyingMoveAnimations.skyBackdrop(fieldEl, 'down');
    await Fx.anim(sky, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
    await Fx.wait(150);

    const size = Math.max(r.width * 0.75, 50);
    const orb = document.createElement('div');
    orb.style.cssText = `position:absolute;width:${size}px;height:${size}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#fff 0 42%,#F2F8FFee 55%,#DCEBFF00 72%);box-shadow:0 0 ${size * 0.4}px #ffffffcc`;
    Fx.place(orb, target);
    fxEl.appendChild(orb);
    await Fx.anim(orb, [
      { transform: `translate(${-size * 0.8}px,${-(target.y + size)}px) scale(.8,1.3)`, opacity: 0.8 },
      { transform: 'translate(0,0) scale(.9,1.15)', opacity: 1 }
    ], { duration: 320, easing: 'ease-in' });

    // Hit: the orb flattens and fades, yellow sparks burst, the target blinks.
    Fx.anim(orb, [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(1.5,.8)', opacity: 0 }
    ], { duration: 380, easing: 'ease-out' }).then(() => orb.remove());
    for (let i = 0; i < 10; i++) {
      const star = FxGlyphs.sparkStar(10 + Math.random() * 8, '#FFE04A');
      Fx.place(star, target);
      fxEl.appendChild(star);
      const ang = Math.random() * Math.PI * 2;
      const dist = size * (0.4 + Math.random() * 0.5);
      Fx.anim(star, [
        { transform: 'translate(0,0) scale(.3)', opacity: 1 },
        { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist}px) scale(1)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${Math.cos(ang) * dist * 1.2}px,${Math.sin(ang) * dist * 1.2}px) scale(.4)`, opacity: 0 }
      ], { duration: 500 + Math.random() * 150, easing: 'ease-out' }).then(() => star.remove());
    }
    Fx.flash(targetEl, '#ffffff', 0.7);
    Fx.shake(targetEl, 6);
    Fx.shakeField(fieldEl, 0.5);
    await Fx.blink(targetEl);
    await Fx.wait(250);

    await Fx.anim(sky, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    sky.remove();
    await FxEffects.dropBackIn(launchEl);
  }

  /** The glossy light-blue bubble a Pokémon rides into the air in (Fly, Bounce). */
  private static skyBubble(size: number): HTMLElement {
    const bubble = document.createElement('div');
    bubble.style.cssText = `position:absolute;width:${size}px;height:${size}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle at 35% 28%,#ffffffdd 0 7%,#C8F6FF 20%,#5CD6F4 62%,#2A9CD8);box-shadow:0 0 12px #A8ECFF;opacity:.92`;
    return bubble;
  }

  /**
   * Bounce, turn 1: a light-blue bubble forms round the user, which fades
   * into it; the bubble squats down like a spring and leaps up out of the
   * top of the screen. The user stays away until turn 2.
   */
  private static async playBounceUp(refs: BattleStageRefs, launch: Point) {
    const { launchEl: el, fxEl } = refs;
    el.getAnimations?.().forEach((a) => a.cancel());
    const r = Fx.rect(el);
    const size = Math.max(Math.max(r.width, r.height) * 1.05, 60);
    const bubble = FlyingMoveAnimations.skyBubble(size);
    bubble.style.transformOrigin = 'center bottom';
    Fx.place(bubble, launch);
    fxEl.appendChild(bubble);

    Fx.anim(el, [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(.6)', opacity: 0 }
    ], { duration: 260, easing: 'ease-in', fill: 'forwards' });
    await Fx.anim(bubble, [
      { transform: 'scale(0)', opacity: 0 },
      { transform: 'scale(1.1)', opacity: 0.92, offset: 0.7 },
      { transform: 'scale(1)', opacity: 0.92 }
    ], { duration: 260, easing: 'ease-out' });
    el.style.opacity = '0';

    // Squat, then spring up and out (stretched tall while rising).
    await Fx.anim(bubble, [
      { transform: 'translateY(0) scale(1,1)' },
      { transform: 'translateY(0) scale(1.22,.74)' }
    ], { duration: 140, easing: 'ease-out', fill: 'forwards' });
    await Fx.anim(bubble, [
      { transform: 'translateY(0) scale(1.22,.74)' },
      { transform: `translateY(${-size * 0.4}px) scale(.86,1.22)`, offset: 0.25 },
      { transform: `translateY(${-(launch.y + size * 1.5)}px) scale(.9,1.15)` }
    ], { duration: 480, easing: 'cubic-bezier(.2,.7,.4,1)' });
    bubble.remove();
    await Fx.wait(150);
  }

  /**
   * Bounce, turn 2: the light-blue bubble drops from above onto the target,
   * squashes flat on impact and bursts into a shower of white sparkles while
   * the target shakes; then the user drops back into its place.
   */
  private static async playBounceDown(refs: BattleStageRefs, target: Point) {
    const { launchEl, fieldEl, fxEl, targetEl } = refs;
    // Away in the air until the end (also when Power Herb skipped turn 1).
    launchEl.getAnimations?.().forEach((a) => a.cancel());
    launchEl.style.opacity = '0';
    const r = Fx.rect(targetEl);
    const size = Math.max(Math.max(r.width, r.height) * 0.85, 56);
    const bubble = FlyingMoveAnimations.skyBubble(size);
    const high = `translateY(${-(target.y + size * 1.5)}px) scale(.88,1.2)`;
    bubble.style.transformOrigin = 'center bottom';
    // Start off-screen above, so it never shows on the target before the fall.
    bubble.style.transform = high;
    Fx.place(bubble, target);
    fxEl.appendChild(bubble);
    await Fx.wait(120);
    await Fx.anim(bubble, [
      { transform: high },
      { transform: 'translateY(0) scale(.9,1.15)' }
    ], { duration: 420, easing: 'ease-in', fill: 'forwards' });

    // Impact: the bubble squashes and pops into white sparkles.
    Fx.anim(bubble, [
      { transform: 'scale(.9,1.15)', opacity: 0.92 },
      { transform: 'scale(1.35,.7)', opacity: 0.85, offset: 0.4 },
      { transform: 'scale(1.6,.6)', opacity: 0 }
    ], { duration: 360, easing: 'ease-out' }).then(() => bubble.remove());
    for (let i = 0; i < 26; i++) {
      const s = 3 + Math.random() * 5;
      const dot = document.createElement('div');
      dot.style.cssText = `position:absolute;width:${s}px;height:${s}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#fff,#E4ECF4 55%,#C8D2DC00);box-shadow:0 0 4px #ffffffcc`;
      Fx.place(dot, target);
      fxEl.appendChild(dot);
      const ang = Math.random() * Math.PI * 2;
      const dist = size * (0.35 + Math.random() * 0.45);
      const dx = Math.cos(ang) * dist;
      const dy = Math.sin(ang) * dist * 0.8;
      Fx.anim(dot, [
        { transform: 'translate(0,0) scale(.4)', opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx * 1.15}px,${dy * 1.15 + 10}px) scale(.5)`, opacity: 0 }
      ], { duration: 520 + Math.random() * 220, easing: 'ease-out', delay: Math.random() * 80 }).then(() => dot.remove());
    }
    Fx.flash(targetEl, '#ffffff', 0.6);
    Fx.shake(targetEl, 6);
    Fx.shakeField(fieldEl, 0.5);
    await Fx.blink(targetEl);
    await Fx.wait(300);
    await FxEffects.dropBackIn(launchEl);
  }

  /**
   * A bright blue sky backdrop (light column in the middle, deeper blue at the
   * sides) with white wind streaks endlessly rushing up or down. Remove it when done.
   */
  private static skyBackdrop(fieldEl: HTMLElement, dir: 'up' | 'down'): HTMLElement {
    const sky = Fx.backdrop(
      fieldEl,
      'background:linear-gradient(90deg,#1A56C8,#3E8CEA 22%,#A8D4FF 42%,#E4F2FF 50%,#A8D4FF 58%,#3E8CEA 78%,#1A56C8)'
    );
    const { width, height } = Fx.rect(fieldEl);
    for (let i = 0; i < 26; i++) {
      const w = 5 + Math.random() * 9;
      const h = 30 + Math.random() * 50;
      const streak = document.createElement('div');
      streak.style.cssText = `position:absolute;left:${Math.random() * width}px;top:0;width:${w}px;height:${h}px;border-radius:50%;background:radial-gradient(ellipse,#ffffff,#ffffffaa 50%,#ffffff00 75%);opacity:${0.55 + Math.random() * 0.4}`;
      sky.appendChild(streak);
      const from = height + h;
      const to = -h;
      const dur = 450 + Math.random() * 450;
      streak.animate(
        [{ transform: `translateY(${dir === 'up' ? from : to}px)` }, { transform: `translateY(${dir === 'up' ? to : from}px)` }],
        // Negative delay: the streaks are already spread over the screen when it appears.
        { duration: dur, iterations: Infinity, delay: -Math.random() * dur, easing: 'linear' }
      );
    }
    return sky;
  }

  /**
   * Drill Peck: the caster steps forward, then rapid pecks land one after
   * another on different spots of the target, turning round it like a
   * revolver's cylinder. Each peck is a small yellow starburst with a puff of
   * grey dust. The target shakes the whole time; then the caster steps back.
   */
  private static async playDrillPeck(refs: BattleStageRefs, target: Point, v: MoveVisual) {
    const { launchEl, targetEl, fxEl } = refs;
    const r = Fx.rect(targetEl);
    const fwd = v.dir * 30;

    // 1. Step forward.
    await Fx.anim(launchEl, [{ transform: 'translateX(0)' }, { transform: `translateX(${fwd}px)` }], {
      duration: 200,
      easing: 'ease-out'
    });

    // 2. Pecks round the target, each spot 135° on from the last.
    const pecks = 9;
    const gap = 75;
    const rad = Math.max(Math.min(r.width, r.height) * 0.28, 16);
    const start = Math.random() * Math.PI * 2;
    for (let i = 0; i < pecks; i++) {
      const a = start + i * ((Math.PI * 3) / 4);
      const at = { x: target.x + Math.cos(a) * rad, y: target.y + Math.sin(a) * rad * 0.9 };
      FlyingMoveAnimations.peckSpark(fxEl, at);
      // The caster jabs in a little with every peck.
      Fx.anim(launchEl, [
        { transform: `translateX(${fwd}px)` },
        { transform: `translateX(${fwd + v.dir * 8}px)`, offset: 0.4 },
        { transform: `translateX(${fwd}px)` }
      ], { duration: gap, easing: 'ease-out' });
      if (i % 2 === 0) Fx.shake(targetEl, 4);
      if (i % 3 === 0) Fx.flash(targetEl, '#FFF2A0', 0.35);
      await Fx.wait(gap);
    }
    await Fx.wait(150);

    // 3. Step back.
    await Fx.anim(launchEl, [{ transform: `translateX(${fwd}px)` }, { transform: 'translateX(0)' }], {
      duration: 220,
      easing: 'ease-in-out',
      fill: 'none'
    });
    launchEl.getAnimations().forEach((a) => a.cancel());
  }

  /**
   * Peck, after the Gen 4 / Gen 5 animation:
   * - Gen 4: https://www.pokewiki.de/images/d/df/Pikser_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/9/94/Pikser_Gen5.png
   *
   * The user lunges forward (0-0.15 s) and jabs twice: a yellow starburst
   * with a spray of dust pops on the target with each peck (hits at 0.17 s
   * and 0.31 s), then the user draws back (to ~0.55 s).
   */
  private static async playPeck(refs: BattleStageRefs, target: Point, v: MoveVisual) {
    const { launchEl, targetEl, fxEl } = refs;
    const r = Fx.rect(targetEl);
    const base = launchEl.style.transform;
    const at = (i: number): Point => ({ x: target.x + (i ? 1 : -1) * r.width * 0.08, y: target.y - r.height * (0.08 + i * 0.1) });
    const lunge = Fx.anim(launchEl, [
      { transform: `${base} translateX(0)` },
      { transform: `${base} translateX(${v.dir * 30}px)`, offset: 0.3 },
      { transform: `${base} translateX(${v.dir * 20}px)`, offset: 0.45 },
      { transform: `${base} translateX(${v.dir * 32}px)`, offset: 0.58 },
      { transform: `${base} translateX(0)` }
    ], { duration: 550, easing: 'ease-out', fill: 'none' });
    for (const [i, t] of [[0, 170], [1, 140]] as const) {
      await Fx.wait(t);
      FlyingMoveAnimations.peckSpark(fxEl, at(i));
      Fx.flash(targetEl, '#FFF2A0', 0.35);
      Fx.shake(targetEl, 3);
    }
    await lunge;
  }

  /** One peck: a small yellow starburst that pops, with grey dust spraying out. */
  private static peckSpark(fxEl: HTMLElement, at: Point) {
    const burst = document.createElement('div');
    burst.style.cssText = 'position:absolute;width:22px;height:22px;pointer-events:none;filter:drop-shadow(0 0 3px #FFE36A)';
    const shape = document.createElement('div');
    shape.style.cssText = 'width:100%;height:100%;clip-path:polygon(50% 0,58% 34%,85% 15%,66% 42%,100% 50%,66% 58%,85% 85%,58% 66%,50% 100%,42% 66%,15% 85%,34% 58%,0 50%,34% 42%,15% 15%,42% 34%);background:radial-gradient(circle,#fff,#FFE04A 55%,#F2B21A)';
    burst.appendChild(shape);
    Fx.place(burst, at);
    fxEl.appendChild(burst);
    const rot = Math.random() * 90;
    Fx.anim(burst, [
      { transform: `scale(.3) rotate(${rot}deg)`, opacity: 1 },
      { transform: `scale(1.1) rotate(${rot + 20}deg)`, opacity: 1, offset: 0.4 },
      { transform: `scale(.6) rotate(${rot + 30}deg)`, opacity: 0 }
    ], { duration: 200, easing: 'ease-out' }).then(() => burst.remove());

    for (let i = 0; i < 6; i++) {
      const s = 2 + Math.random() * 3;
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;width:${s}px;height:${s}px;border-radius:50%;pointer-events:none;background:${i % 2 ? '#C8C4B8' : '#F4F0E4'}`;
      Fx.place(d, at);
      fxEl.appendChild(d);
      const ang = Math.random() * Math.PI * 2;
      const dist = 10 + Math.random() * 14;
      Fx.anim(d, [
        { transform: 'translate(0,0)', opacity: 1 },
        { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist}px)`, opacity: 0 }
      ], { duration: 260 + Math.random() * 120, easing: 'ease-out' }).then(() => d.remove());
    }
  }
}
