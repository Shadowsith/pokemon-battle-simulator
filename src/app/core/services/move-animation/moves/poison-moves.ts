import { Point, BattleStageRefs, MoveAnimRegistry } from '../animation.types';
import { Fx } from '../fx';
import { FxEffects } from '../fx-effects';
import { FxGlyphs } from '../fx-glyphs';
import { Coil } from './poison/coil';
import { PoisonGas } from './poison/poison-gas';
import { PoisonJab } from './poison/poison-jab';
import { PoisonPowder } from './poison/poison-powder';
import { SludgeWave } from './poison/sludge-wave';
import { Smog } from './poison/smog';
import { ToxicSpikes } from './poison/toxic-spikes';
import { PoisonFang } from './poison/poison-fang';
import { PoisonTail } from './poison/poison-tail';
import { GastroAcid } from './poison/gastro-acid';
import { AcidSpray } from './poison/acid-spray';
import { ClearSmog } from './poison/clear-smog';
import { Venoshock } from './poison/venoshock';

/** Hand-made animations for Poison-type moves (Acid Spray, Clear Smog, Coil, Gastro Acid, Poison Fang, Poison Gas, Poison Jab, Poison Powder, Poison Tail, Sludge Wave, Smog, Toxic Spikes and Venoshock live in `poison/`). */
export class PoisonMoveAnimations {
  /** Hand-made Poison move animations, by @pkmn/sim move id. */
  static readonly anims: MoveAnimRegistry = {
    acid: (refs, launch, target) => PoisonMoveAnimations.playAcidSpit(refs, launch, target),
    acidarmor: (refs, launch) => PoisonMoveAnimations.playAcidArmor(refs, launch),
    acidspray: (refs, launch, target, v) => AcidSpray.play(refs, launch, target, v),
    belch: (refs, launch, target) => PoisonMoveAnimations.playBelch(refs, launch, target),
    clearsmog: (refs, _launch, target) => ClearSmog.play(refs, target),
    coil: (refs, launch) => Coil.play(refs, launch),
    crosspoison: (refs, _launch, target) => PoisonMoveAnimations.playCrossPoison(refs, target),
    gastroacid: (refs, _launch, target) => GastroAcid.play(refs, target),
    gunkshot: (refs, launch, target) => PoisonMoveAnimations.playGunkShot(refs, launch, target),
    poisonfang: (refs, _launch, target) => PoisonFang.play(refs, target),
    poisongas: (refs, launch, target) => PoisonGas.play(refs, launch, target),
    poisonjab: (refs, _launch, target, v) => PoisonJab.play(refs, target, v),
    poisonpowder: (refs, _launch, target) => PoisonPowder.play(refs, target),
    poisonsting: (refs, launch, target) => PoisonMoveAnimations.playPoisonSting(refs, launch, target),
    poisontail: (refs, _launch, target, v) => PoisonTail.play(refs, target, v),
    sludge: (refs, launch, target) => PoisonMoveAnimations.playSludge(refs, launch, target),
    sludgebomb: (refs, launch, target) => PoisonMoveAnimations.playSludgeBomb(refs, launch, target),
    sludgewave: (refs, launch, target) => SludgeWave.play(refs, launch, target),
    smog: (refs, _launch, target) => Smog.play(refs, target),
    toxic: (refs, _launch, target) => PoisonMoveAnimations.playToxic(refs, target),
    toxicspikes: (refs, launch, target) => ToxicSpikes.play(refs, launch, target),
    venomdrench: (refs, _launch, target) => PoisonMoveAnimations.playVenomDrench(refs, target),
    venoshock: (refs, launch, target, v) => Venoshock.play(refs, launch, target, v)
  };

  /**
   * Acid Armor, after the Gen 4 / Gen 5 animation:
   * - Gen 4: https://www.pokewiki.de/images/b/bf/S%C3%A4urepanzer_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/b/b5/S%C3%A4urepanzer_Gen5.png
   *
   * The user turns purple and melts into a flat puddle (0-0.5 s) while drops
   * of acid bubble up off it and fall back (0.3-1.0 s), then it re-forms
   * (0.95-1.3 s) and the stat-up aura plays (1.3-2.1 s).
   */
  private static async playAcidArmor(refs: BattleStageRefs, launch: Point) {
    const { fxEl, launchEl } = refs;
    const r = Fx.rect(launchEl);
    const origin = launchEl.style.transformOrigin;
    const base = launchEl.style.transform;
    const tint = 'sepia(1) saturate(4) hue-rotate(230deg) brightness(.95)';
    launchEl.style.transformOrigin = 'center bottom';
    const melt = Fx.anim(launchEl, [
      { transform: `${base} scale(1,1)`, filter: 'none' },
      { transform: `${base} scale(1.08,.9)`, filter: tint, offset: 0.12 },
      { transform: `${base} scale(1.3,.3)`, filter: tint, offset: 0.38 },
      { transform: `${base} scale(1.34,.26)`, filter: tint, offset: 0.72 },
      { transform: `${base} scale(.95,1.06)`, filter: tint, offset: 0.92 },
      { transform: `${base} scale(1,1)`, filter: 'none' }
    ], { duration: 1300, easing: 'ease-in-out', fill: 'none' }).then(() => (launchEl.style.transformOrigin = origin));

    // Acid drops bubble up out of the puddle and fall back into it.
    const floor = launch.y + r.height * 0.4;
    const drops: Promise<void>[] = [];
    for (let i = 0; i < 9; i++) {
      const s = 7 + Math.random() * 6;
      const x = (Math.random() * 2 - 1) * r.width * 0.45;
      const up = 26 + Math.random() * 30;
      drops.push(
        Fx.spawn(fxEl, FxGlyphs.poisonBubble(s), { x: launch.x + x, y: floor }, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${x * 0.2}px,${-up}px) scale(1)`, opacity: 1, offset: 0.45 },
          { transform: `translate(${x * 0.35}px,0) scale(.6)`, opacity: 0 }
        ], { duration: 520, easing: 'ease-in-out', delay: 300 + i * 50 + Math.random() * 60 })
      );
    }
    await Promise.all([melt, ...drops]);
    await FxEffects.statUpAura(refs, launch);
  }

  /**
   * Poison Sting, after the Gen 4 / Gen 5 animation:
   * - Gen 4: https://www.pokewiki.de/images/c/c0/Giftstachel_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/f/f1/Giftstachel_Gen5.png
   *
   * A small white barb with a pink tip flies straight at the target
   * (0-0.35 s). It stings (hit at 0.35 s): the target turns purple and poison
   * bubbles pop out round it and float up and away (0.35-1.1 s).
   */
  private static async playPoisonSting(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const len = Math.max(tr.width * 0.3, 22);
    const barb = Fx.box(len, 6, 'clip-path:polygon(0 30%,70% 20%,100% 50%,70% 80%,0 70%);background:linear-gradient(90deg,#E8E8EE,#FFFFFF 55%,#F070C8)');
    await Fx.spawn(fxEl, barb, launch, [
      { transform: `translate(0,0) rotate(${deg}deg)`, opacity: 0 },
      { transform: `translate(${dx * 0.15}px,${dy * 0.15}px) rotate(${deg}deg)`, opacity: 1, offset: 0.15 },
      { transform: `translate(${dx}px,${dy}px) rotate(${deg}deg)`, opacity: 1 }
    ], { duration: 350, easing: 'linear' });

    Fx.shake(targetEl, 4);
    const effects: Promise<unknown>[] = [Fx.glow(targetEl, 'sepia(1) saturate(3.5) hue-rotate(240deg) brightness(1.05)', 650)];
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (Math.random() * 2 - 1) * Math.PI * 0.6;
      const d = Math.max(tr.width * 0.5, 34) * (0.5 + Math.random() * 0.6);
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.poisonBubble(7 + Math.random() * 7), target, [
          { transform: 'translate(0,0) scale(.3)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * d * 0.5}px,${Math.sin(a) * d * 0.5}px) scale(1)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 24}px) scale(.6)`, opacity: 0 }
        ], { duration: 700, delay: i * 30, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
  }

  /**
   * Belch, after the XY animation: the user rears up and a pink gas puff with
   * yellow sparks bursts at its mouth (0-0.4 s). The scene turns a dusky
   * maroon and pink-orange sound rings travel to the target, swelling
   * (0.4-1.1 s); rings close in round it with a pink zigzag ring
   * (1.0-1.6 s), then pink gas bursts all round the target (1.5-2.1 s) and the
   * scene clears (to ~2.4 s).
   */
  private static async playBelch(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);
    const pink: [string, string] = ['#FFB0D8', '#F070B0'];
    const dir = target.x >= launch.x ? 1 : -1;

    // The user rears up and burps a pink gas puff with sparks.
    const original = launchEl.style.transform;
    const rear = Fx.anim(launchEl, [
      { transform: `${original} translateY(0) scale(1,1)` },
      { transform: `${original} translateY(-6px) scale(.97,1.05)`, offset: 0.4 },
      { transform: `${original} translateY(0) scale(1.03,.97)`, offset: 0.7 },
      { transform: `${original} translateY(0) scale(1,1)` }
    ], { duration: 500, easing: 'ease-out', fill: 'none' });
    const mouth: Point = { x: launch.x + dir * lr.width * 0.3, y: launch.y - lr.height * 0.15 };
    const effects: Promise<unknown>[] = [rear, Fx.wait(150).then(() => FxEffects.smokePuff(fxEl, mouth, Math.max(lr.width * 0.6, 50), pink))];
    for (let i = 0; i < 3; i++) {
      const spark = FxGlyphs.sparkStar(10, '#FFE04A');
      Fx.place(spark, { x: mouth.x + dir * (10 + i * 8), y: mouth.y + (i - 1) * 10 });
      fxEl.appendChild(spark);
      effects.push(
        Fx.anim(spark, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.4 }, { transform: 'scale(0)', opacity: 0 }], {
          duration: 300,
          delay: 200 + i * 60,
          easing: 'ease-out'
        }).then(() => spark.remove())
      );
    }
    await Fx.wait(400);

    // A dusky scene; sound rings travel to the target, swelling.
    const dusk = Fx.backdrop(fieldEl, 'background:radial-gradient(circle at 50% 50%,#9A4A60,#6A2A40 60%,#3A1424)');
    effects.push(Fx.anim(dusk, [{ opacity: 0 }, { opacity: 0.85, offset: 0.1 }, { opacity: 0.85, offset: 0.85 }, { opacity: 0 }], { duration: 2000, easing: 'linear' }).then(() => dusk.remove()));
    const ringSize = Math.max(tr.height * 0.9, 70);
    const dx = target.x - mouth.x;
    const dy = target.y - mouth.y;
    for (let i = 0; i < 5; i++) {
      const ring = document.createElement('div');
      ring.style.cssText = `width:${ringSize}px;height:${ringSize}px;border-radius:50%;pointer-events:none;border:4px solid #FF9AC0;box-shadow:0 0 8px #FFA060,inset 0 0 8px #FFA060`;
      Fx.place(ring, mouth);
      fxEl.appendChild(ring);
      effects.push(
        Fx.anim(ring, [
          { transform: 'translate(0,0) scale(.2)', opacity: 0 },
          { transform: `translate(${dx * 0.3}px,${dy * 0.3}px) scale(.6)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${dx}px,${dy}px) scale(1.3)`, opacity: 0 }
        ], { duration: 500, delay: i * 100, easing: 'ease-in' }).then(() => ring.remove())
      );
    }
    await Fx.wait(600);

    // Rings close in round the target with a pink zigzag ring.
    for (const [delay, k] of [[0, 1.6], [120, 1.3], [240, 1.0]] as const) {
      const ring = document.createElement('div');
      ring.style.cssText = `width:${ringSize * k}px;height:${ringSize * k}px;border-radius:50%;pointer-events:none;border:4px solid #FF7AB8;box-shadow:0 0 8px #FF5AA0`;
      Fx.place(ring, target);
      fxEl.appendChild(ring);
      effects.push(
        Fx.anim(ring, [{ transform: 'scale(1.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.3 }, { transform: 'scale(.4)', opacity: 0 }], {
          duration: 550,
          delay,
          easing: 'ease-in'
        }).then(() => ring.remove())
      );
    }
    const zig = PoisonMoveAnimations.zigzagRing(ringSize * 0.8);
    Fx.place(zig, target);
    fxEl.appendChild(zig);
    effects.push(
      Fx.anim(zig, [
        { transform: 'scale(.4) rotate(0deg)', opacity: 0 },
        { transform: 'scale(1) rotate(20deg)', opacity: 1, offset: 0.3 },
        { transform: 'scale(.9) rotate(40deg)', opacity: 1, offset: 0.7 },
        { transform: 'scale(1.2) rotate(60deg)', opacity: 0 }
      ], { duration: 600, easing: 'ease-out' }).then(() => zig.remove())
    );
    Fx.shake(targetEl, 4);
    await Fx.wait(500);

    // Pink gas bursts all round the target.
    Fx.shake(targetEl, 6);
    effects.push(
      Fx.anim(targetEl, [
        { filter: 'none' },
        { filter: 'sepia(1) saturate(3) hue-rotate(-60deg) brightness(1.1)', offset: 0.3 },
        { filter: 'none' }
      ], { duration: 600, easing: 'ease-out', fill: 'none' })
    );
    for (let i = 0; i < 4; i++) {
      const at: Point = { x: target.x + (Math.random() * 2 - 1) * tr.width * 0.45, y: target.y + (Math.random() * 2 - 1) * tr.height * 0.35 };
      effects.push(Fx.wait(i * 80).then(() => FxEffects.smokePuff(fxEl, at, Math.max(tr.width * 0.8, 60), pink)));
    }
    await Promise.all(effects);
  }

  /** A pink zigzag (star-edged) ring `size` px across. */
  private static zigzagRing(size: number): HTMLElement {
    const pts: string[] = [];
    const spikes = 18;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (Math.PI * 2 * i) / (spikes * 2);
      const rad = i % 2 ? 40 : 46;
      pts.push(`${(50 + Math.cos(a) * rad).toFixed(1)},${(50 + Math.sin(a) * rad).toFixed(1)}`);
    }
    const el = document.createElement('div');
    el.style.cssText = `width:${size}px;height:${size}px;pointer-events:none;filter:drop-shadow(0 0 4px #FF5AA0)`;
    el.innerHTML = `<svg viewBox="0 0 100 100" width="100%" height="100%" style="display:block"><polygon points="${pts.join(' ')}" fill="none" stroke="#FF8AC8" stroke-width="2.5"/></svg>`;
    return el;
  }

  /** Poison palette: body, shadow, bubble highlight. */
  private static readonly PURPLE = '#7A2E9E';
  private static readonly DARK = '#3A0F55';
  private static readonly BUBBLE = '#D77CF0';

  /** A lumpy, cloud-like glob of purple sludge, `size` px across. */
  private static sludgeGlob(size: number): HTMLElement {
    const el = document.createElement('div');
    el.style.cssText =
      `position:absolute;width:${size}px;height:${size}px;pointer-events:none;border-radius:46% 54% 50% 50%/52% 48% 52% 48%;` +
      'background:radial-gradient(circle at 30% 32%,#C88AE6 0 16%,#C88AE600 30%),' +
      'radial-gradient(circle at 68% 40%,#B474D8 0 12%,#B474D800 26%),' +
      'radial-gradient(circle at 45% 70%,#8A3AB0 0 20%,#8A3AB000 36%),' +
      `radial-gradient(circle,#9A4CC2,${PoisonMoveAnimations.PURPLE} 55%,${PoisonMoveAnimations.DARK}cc 72%,${PoisonMoveAnimations.DARK}00 74%);` +
      'filter:blur(.4px)';
    return el;
  }

  /**
   * Sludge, after the Gen 4 / Gen 5 animation:
   * - Gen 4: https://www.pokewiki.de/images/4/42/Schlammbad_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/e/e9/Schlammbad_Gen5.png
   *
   * A single wobbling purple sludge glob is lobbed at the target (0-0.45 s)
   * and splats on it (hit at 0.45 s), throwing small blobs off. The target
   * turns magenta (0.45-1.25 s) while purple and blue bubbles rise off it and
   * pop (0.5-1.35 s).
   */
  private static async playSludge(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const r = Fx.rect(targetEl);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const lift = 40 + Math.abs(dx) * 0.1;
    const size = Math.max(r.width * 0.35, 26);
    const frames: Keyframe[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const wob = k % 2 ? 1.12 : 0.9;
      const s = 0.6 + t * 0.5;
      frames.push({ transform: `translate(${dx * t}px,${dy * t - Math.sin(t * Math.PI) * lift}px) scale(${s * wob},${s / wob})`, opacity: t === 0 ? 0 : 1 });
    }
    await Fx.spawn(fxEl, PoisonMoveAnimations.sludgeGlob(size), launch, frames, { duration: 450, easing: 'linear' });

    Fx.shake(targetEl, 4);
    const effects: Promise<unknown>[] = [Fx.glow(targetEl, 'sepia(1) saturate(5) hue-rotate(255deg) brightness(1.15)', 800)];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6 + Math.random() * 0.4;
      const d = size * (0.8 + Math.random() * 0.4);
      effects.push(
        Fx.spawn(fxEl, PoisonMoveAnimations.sludgeGlob(size * 0.35), target, [
          { transform: 'translate(0,0) scale(1)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d * 0.7}px) scale(.5)`, opacity: 0 }
        ], { duration: 380, easing: 'ease-out' })
      );
    }
    for (let i = 0; i < 10; i++) {
      const s = 7 + Math.random() * 8;
      const bubble = i % 3 === 0
        ? Fx.box(s, s, 'border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#5A7CF0 45%,#2A3CB0);box-shadow:0 0 4px #5A7CF0')
        : FxGlyphs.poisonBubble(s);
      const x = (Math.random() * 2 - 1) * r.width * 0.4;
      const rise = 20 + Math.random() * 22;
      effects.push(
        Fx.spawn(fxEl, bubble, { x: target.x + x, y: target.y - r.height * (Math.random() * 0.3) }, [
          { transform: 'translate(0,0) scale(.3)', opacity: 0 },
          { transform: `translate(${x * 0.1}px,${-rise * 0.5}px) scale(1)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${-x * 0.1}px,${-rise}px) scale(1.2)`, opacity: 1, offset: 0.85 },
          { transform: `translate(${-x * 0.1}px,${-rise}px) scale(1.6)`, opacity: 0 }
        ], { duration: 550, delay: 50 + Math.random() * 300, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
  }

  /**
   * Sludge Bomb: a trail of lumpy purple sludge globs is hurled in an arc at
   * the target and bursts there (0.52 s) into a wobbling mass of sludge,
   * with poison bubbles bobbing around it while the target turns purple.
   */
  private static async playSludgeBomb(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const { PURPLE } = PoisonMoveAnimations;
    const r = Fx.rect(targetEl);
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const lift = 50 + Math.abs(dx) * 0.12;
    const travel = 440;

    // 1. The bomb: a lead glob with smaller globs trailing behind it.
    const flights: Promise<void>[] = [];
    for (let i = 0; i < 5; i++) {
      const size = (30 - i * 4) * (0.9 + Math.random() * 0.2);
      const glob = PoisonMoveAnimations.sludgeGlob(size);
      Fx.place(glob, launch);
      fxEl.appendChild(glob);
      const frames: Keyframe[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const wob = k % 2 ? 1.12 : 0.9;
        frames.push({
          transform: `translate(${dx * t}px,${dy * t - Math.sin(t * Math.PI) * lift}px) scale(${(0.5 + t * 0.6) * wob},${(0.5 + t * 0.6) / wob})`,
          opacity: t === 0 ? 0 : 1 - i * 0.12
        });
      }
      flights.push(Fx.anim(glob, frames, { duration: travel, delay: 40 + i * 45, easing: 'linear' }).then(() => glob.remove()));
    }
    await Fx.wait(40 + travel);

    // 2. Burst (0.52 s): a wobbling mass of sludge covers the target.
    Fx.flash(targetEl, PURPLE, 0.5);
    Fx.shake(targetEl, 5);
    const effects: Promise<void>[] = [...flights];
    const spreadX = Math.max(r.width * 0.42, 26);
    const spreadY = Math.max(r.height * 0.35, 22);
    for (let i = 0; i < 8; i++) {
      const size = Math.max(r.width * 0.5, 36) * (0.75 + Math.random() * 0.5);
      const glob = PoisonMoveAnimations.sludgeGlob(size);
      Fx.place(glob, {
        x: target.x + (Math.random() * 2 - 1) * spreadX * 0.7,
        y: target.y + (Math.random() * 2 - 1) * spreadY * 0.6
      });
      fxEl.appendChild(glob);
      const frames: Keyframe[] = [{ transform: 'scale(.2)', opacity: 0 }];
      for (let k = 1; k <= 6; k++) {
        const wob = k % 2 ? 1.1 : 0.92;
        frames.push({ transform: `scale(${wob},${2 - wob})`, opacity: 0.95, offset: 0.1 + k * 0.12 });
      }
      frames.push({ transform: 'scale(1.15,.8)', opacity: 0 });
      effects.push(Fx.anim(glob, frames, { duration: 950, delay: i * 25, easing: 'ease-in-out' }).then(() => glob.remove()));
    }

    // Poison bubbles bob up and wobble around the sludge.
    for (let i = 0; i < 14; i++) {
      const size = 8 + Math.random() * 12;
      const b = FxGlyphs.poisonBubble(size);
      const ang = Math.random() * Math.PI * 2;
      Fx.place(b, {
        x: target.x + Math.cos(ang) * spreadX * (0.8 + Math.random() * 0.5),
        y: target.y + Math.sin(ang) * spreadY * (0.8 + Math.random() * 0.5)
      });
      fxEl.appendChild(b);
      const rise = 14 + Math.random() * 18;
      const sway = 4 + Math.random() * 5;
      effects.push(
        Fx.anim(b, [
          { transform: 'translate(0,0) scale(.2)', opacity: 0 },
          { transform: `translate(${sway}px,${-rise * 0.3}px) scale(1)`, opacity: 0.95, offset: 0.25 },
          { transform: `translate(${-sway}px,${-rise * 0.6}px) scale(1.1,.9)`, opacity: 0.95, offset: 0.55 },
          { transform: `translate(${sway * 0.5}px,${-rise * 0.85}px) scale(.95,1.05)`, opacity: 0.85, offset: 0.8 },
          { transform: `translate(0,${-rise}px) scale(1.3)`, opacity: 0 }
        ], { duration: 800 + Math.random() * 300, easing: 'ease-in-out', delay: 60 + Math.random() * 300 }).then(() => b.remove())
      );
    }

    // Poisoned (0.65 s): the sprite turns purple for a moment.
    await Fx.wait(130);
    effects.push(
      Fx.anim(targetEl, [
        { filter: 'none' },
        { filter: 'sepia(1) saturate(3.5) hue-rotate(240deg) brightness(1.05)', offset: 0.2 },
        { filter: 'sepia(1) saturate(3.5) hue-rotate(240deg) brightness(.95)', offset: 0.8 },
        { filter: 'none' }
      ], { duration: 800, easing: 'ease-in-out', fill: 'none' })
    );
    setTimeout(() => Fx.shake(targetEl, 2), 250);
    await Promise.all(effects);
  }

  /**
   * Toxic: a glowing purple poison pool spreads on the ground under the target,
   * pink-purple bubbles well up around it and the sprite turns purple.
   */
  private static async playToxic(refs: BattleStageRefs, target: Point) {
    const { fieldEl, fxEl, targetEl } = refs;
    const purple = PoisonMoveAnimations.PURPLE;
    const dark = PoisonMoveAnimations.DARK;
    const r = Fx.rect(targetEl);
    const spreadX = Math.max(r.width * 0.55, 30);
    const spreadY = Math.max(r.height * 0.5, 28);

    // 1. Ground layer: above the platforms, below HUD and sprites.
    const ground = document.createElement('div');
    ground.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
    fieldEl.insertBefore(ground, fieldEl.querySelector('.hud') ?? fieldEl.querySelector('.sprite'));
    const foot = Fx.footOf(targetEl, fieldEl);
    const w = Math.max(r.width * 1.7, 110);
    const pool = document.createElement('div');
    pool.style.cssText = `position:absolute;width:${w}px;height:${w * 0.32}px;border-radius:50%;background:radial-gradient(ellipse at 50% 50%,#FFE8FF 0%,#F2B8FF 18%,${purple} 42%,${dark} 72%,${dark}00 100%);box-shadow:0 0 18px ${purple}`;
    Fx.place(pool, foot);
    ground.appendChild(pool);
    const poolDur = 1900;
    const poolDone = Fx.anim(pool, [
      { transform: 'scale(.15)', opacity: 0 },
      { transform: 'scale(1)', opacity: 0.95, offset: 0.22 },
      { transform: 'scale(1.04)', opacity: 0.85, offset: 0.55 },
      { transform: 'scale(1)', opacity: 0.95, offset: 0.8 },
      { transform: 'scale(1.08)', opacity: 0 }
    ], { duration: poolDur, easing: 'ease-out' });
    await Fx.wait(300);

    // 2. Poisoned: the sprite turns purple while bubbles rise around it.
    const tint = Fx.anim(targetEl, [
      { filter: 'none' },
      { filter: 'sepia(1) saturate(3.5) hue-rotate(240deg) brightness(1.05)', offset: 0.15 },
      { filter: 'sepia(1) saturate(3.5) hue-rotate(240deg) brightness(.95)', offset: 0.85 },
      { filter: 'none' }
    ], { duration: 1400, easing: 'ease-in-out', fill: 'none' });
    const bubbles: Promise<void>[] = [];
    for (let i = 0; i < 16; i++) {
      const size = 9 + Math.random() * 14;
      const b = FxGlyphs.poisonBubble(size);
      Fx.place(b, {
        x: target.x + (Math.random() * 2 - 1) * spreadX,
        y: target.y + (0.2 + Math.random() * 0.8) * spreadY
      });
      fxEl.appendChild(b);
      const rise = 26 + Math.random() * spreadY;
      const drift = Math.random() * 14 - 7;
      bubbles.push(
        Fx.anim(b, [
          { transform: 'translate(0,0) scale(.2)', opacity: 0 },
          { transform: `translate(${drift * 0.4}px,${-rise * 0.3}px) scale(1)`, opacity: 0.9, offset: 0.3 },
          { transform: `translate(${drift}px,${-rise}px) scale(1.25)`, opacity: 0 }
        ], { duration: 650 + Math.random() * 250, easing: 'ease-out', delay: i * 60 }).then(() => b.remove())
      );
      if (i % 5 === 0) setTimeout(() => Fx.shake(targetEl, 2), i * 60);
    }
    await Promise.all([tint, ...bubbles, poolDone]);
    ground.remove();
  }

  /**
   * Acid:the caster spits a quick volley of dark purple poison droplets that
   * fly in a shallow arc and splash on the target.
   */
  private static async playAcidSpit(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fxEl, targetEl } = refs;
    const purple = '#5A1F8C';
    const dark = '#2A0B45';
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const lift = 36 + Math.abs(dx) * 0.08;
    const drops = 7;
    const gap = 75;
    const travel = 440;
    const steps = 8;

    const landed: Promise<void>[] = [];
    for (let i = 0; i < drops; i++) {
      const size = 11 + Math.random() * 7;
      const drop = document.createElement('div');
      drop.style.cssText = `position:absolute;width:${size}px;height:${size}px;pointer-events:none;border-radius:50% 50% 50% 50%/60% 60% 40% 40%;background:radial-gradient(circle at 35% 30%,#C79BEA,${purple} 45%,${dark});box-shadow:0 0 5px ${purple}`;
      Fx.place(drop, { x: launch.x + (Math.random() * 10 - 5), y: launch.y + (Math.random() * 10 - 5) });
      fxEl.appendChild(drop);
      // Each droplet lands a little off-centre so the volley spreads over the target.
      const hx = dx + (Math.random() * 30 - 15);
      const hy = dy + (Math.random() * 24 - 12);
      const frames: Keyframe[] = [];
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const wobble = k % 2 ? 1.15 : 0.88;
        frames.push({
          transform: `translate(${hx * t}px,${hy * t - Math.sin(t * Math.PI) * lift}px) scale(${(0.6 + t * 0.5) * wobble},${(0.6 + t * 0.5) / wobble})`,
          opacity: t === 0 ? 0 : 1
        });
      }
      landed.push(
        Fx.anim(drop, frames, { duration: travel, easing: 'linear', delay: i * gap }).then(() => {
          drop.remove();
          PoisonMoveAnimations.acidSplash(fxEl, { x: launch.x + hx, y: launch.y + hy }, purple);
          if (i === 0) Fx.flash(targetEl, purple, 0.45);
          if (i % 2 === 0) Fx.shake(targetEl, 3);
        })
      );
    }
    await Promise.all(landed);
    Fx.flash(targetEl, purple, 0.5);
    await Fx.wait(250);
  }

  /** A few dark purple specks that burst out where a poison droplet hits. */
  private static acidSplash(fxEl: HTMLElement, at: Point, color: string) {
    for (let i = 0; i < 4; i++) {
      const s = 4 + Math.random() * 4;
      const speck = document.createElement('div');
      speck.style.cssText = `position:absolute;width:${s}px;height:${s}px;border-radius:50%;pointer-events:none;background:${color}`;
      Fx.place(speck, at);
      fxEl.appendChild(speck);
      const ang = Math.random() * Math.PI * 2;
      const dist = 10 + Math.random() * 14;
      Fx.anim(speck, [
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist + 8}px) scale(.4)`, opacity: 0 }
      ], { duration: 320, easing: 'ease-out' }).then(() => speck.remove());
    }
  }

  /**
   * Cross Poison, after the Gen 4 / Gen 5 animation:
   * - Gen 4: https://www.pokewiki.de/images/e/ed/Giftstreich_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/2/2b/Giftstreich_Gen5.png
   *
   * Two purple blades slash across the target one after the other and form
   * an X (0-0.3 s). A ball of purple poison bursts on it (0.3 s), the target
   * turns purple and poison bubbles scatter outward and float up while it
   * shakes (0.3-1.15 s).
   */
  private static async playCrossPoison(refs: BattleStageRefs, target: Point) {
    const { fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const len = Math.max(Math.max(tr.width, tr.height) * 1.3, 90);

    // The X: two slashes, top-right to bottom-left, then top-left to bottom-right.
    const slashes = [-45, 45].map((deg, i) => {
      const blade = document.createElement('div');
      blade.style.cssText =
        `position:absolute;left:${target.x - len / 2}px;top:${target.y - 4}px;width:${len}px;height:8px;pointer-events:none;` +
        `transform-origin:${i ? 0 : 100}% 50%;clip-path:polygon(0 50%,15% 0,85% 0,100% 50%,85% 100%,15% 100%);` +
        'background:linear-gradient(90deg,#7A2E9E,#C860F0 40%,#F8E0FF 50%,#C860F0 60%,#7A2E9E)';
      fxEl.appendChild(blade);
      return Fx.anim(blade, [
        { transform: `rotate(${deg}deg) scaleX(0)`, opacity: 1 },
        { transform: `rotate(${deg}deg) scaleX(1)`, opacity: 1, offset: 0.3 },
        { transform: `rotate(${deg}deg) scaleX(1)`, opacity: 1, offset: 0.7 },
        { transform: `rotate(${deg}deg) scaleX(1) scaleY(.3)`, opacity: 0 }
      ], { duration: 450, delay: i * 100, easing: 'ease-out' }).then(() => blade.remove());
    });
    await Fx.wait(300);

    // The poison burst: a purple ball, a purple tint and scattering bubbles.
    const size = Math.max(tr.width * 0.9, 60);
    const ball = document.createElement('div');
    ball.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#F0C8FFdd 0 20%,#C860F0bb 50%,#7A2E9E00 72%)`;
    Fx.place(ball, target);
    fxEl.appendChild(ball);
    Fx.flash(targetEl, '#D77CF0', 0.7);
    Fx.shake(targetEl, 6);
    setTimeout(() => Fx.shake(targetEl, 4), 250);
    const effects: Promise<void>[] = [
      ...slashes,
      Fx.anim(ball, [
        { transform: 'scale(.3)', opacity: 1 },
        { transform: 'scale(1.1)', opacity: 1, offset: 0.4 },
        { transform: 'scale(1.4)', opacity: 0 }
      ], { duration: 500, easing: 'ease-out' }).then(() => ball.remove()),
      Fx.anim(targetEl, [
        { filter: 'none' },
        { filter: 'sepia(1) saturate(4) hue-rotate(230deg) brightness(.9)', offset: 0.2 },
        { filter: 'sepia(1) saturate(4) hue-rotate(230deg) brightness(.9)', offset: 0.7 },
        { filter: 'none' }
      ], { duration: 850, easing: 'ease-in-out', fill: 'none' })
    ];
    for (let i = 0; i < 14; i++) {
      const bubble = FxGlyphs.poisonBubble(7 + Math.random() * 9);
      Fx.place(bubble, target);
      fxEl.appendChild(bubble);
      const ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
      const d = size * (0.6 + Math.random() * 0.6);
      const x = Math.cos(ang) * d;
      const y = Math.sin(ang) * d * 0.8;
      effects.push(
        Fx.anim(bubble, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${x * 0.6}px,${y * 0.6}px) scale(1)`, opacity: 1, offset: 0.3 },
          { transform: `translate(${x}px,${y - 30}px) scale(.6)`, opacity: 0 }
        ], { duration: 750 + Math.random() * 100, easing: 'ease-out', delay: Math.random() * 80 }).then(() => bubble.remove())
      );
    }
    await Promise.all(effects);
  }

  /**
   * Gunk Shot, after the Gen 4 / Gen 5 animation:
   * - Gen 4: https://www.pokewiki.de/images/2/20/M%C3%BClltreffer_Gen4.png
   * - Gen 5: https://www.pokewiki.de/images/c/c5/M%C3%BClltreffer_Gen5.png
   *
   * The scene turns purple with light streaks rushing past (0-0.3 s). A dark
   * glob of sludge swells at the user inside a pulsing magenta ring
   * (0.3-0.7 s), then is hurled at the target in an arc, dropping bubbles
   * (0.7-1.05 s). It splats there (hit at 1.05 s): a spray of poison bubbles
   * bursts outward and drifts up while the target flashes purple (to ~1.8 s);
   * the scene clears (to ~2.1 s).
   */
  private static async playGunkShot(refs: BattleStageRefs, launch: Point, target: Point) {
    const { fieldEl, fxEl, launchEl, targetEl } = refs;
    const { PURPLE, BUBBLE } = PoisonMoveAnimations;
    const W = fieldEl.clientWidth;
    const H = fieldEl.clientHeight;
    const lr = Fx.rect(launchEl);
    const tr = Fx.rect(targetEl);

    const bg = Fx.backdrop(fieldEl, 'background:linear-gradient(180deg,#8A2EB8,#C468E8 45%,#A040D0 70%,#6A1A94)');
    FxEffects.speedLines(bg, W, H, target.x >= launch.x ? -1 : 1, ['#F4D8FF', '#E0A8FF']);
    await Fx.anim(bg, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });

    // The glob swells at the user inside a pulsing magenta ring.
    const size = Math.max(Math.max(lr.width, lr.height) * 0.45, 34);
    const glob = PoisonMoveAnimations.sludgeGlob(size);
    Fx.place(glob, launch);
    fxEl.appendChild(glob);
    const ring = document.createElement('div');
    ring.style.cssText = `position:absolute;width:${size * 1.5}px;height:${size * 1.5}px;border-radius:50%;pointer-events:none;border:4px solid #FF4AB8;box-shadow:0 0 8px #FF7AD0,inset 0 0 8px #FF7AD0`;
    Fx.place(ring, launch);
    fxEl.appendChild(ring);
    const pulse = Fx.anim(ring, [
      { transform: 'scale(1.6)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1, offset: 0.4 },
      { transform: 'scale(1.1)', opacity: 0.8, offset: 0.7 },
      { transform: 'scale(.8)', opacity: 0 }
    ], { duration: 400, easing: 'ease-in-out' }).then(() => ring.remove());
    await Promise.all([
      pulse,
      Fx.anim(glob, [
        { transform: 'scale(.2)', opacity: 0 },
        { transform: 'scale(1.1,.9)', opacity: 1, offset: 0.5 },
        { transform: 'scale(.92,1.08)', opacity: 1, offset: 0.75 },
        { transform: 'scale(1)', opacity: 1 }
      ], { duration: 400, easing: 'ease-out', fill: 'forwards' })
    ]);

    // The throw: an arc to the target, dropping bubbles.
    const dx = target.x - launch.x;
    const dy = target.y - launch.y;
    const lift = 40 + Math.abs(dx) * 0.1;
    const flight = 350;
    const frames: Keyframe[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const wob = k % 2 ? 1.1 : 0.92;
      frames.push({ transform: `translate(${dx * t}px,${dy * t - Math.sin(t * Math.PI) * lift}px) scale(${(1 + t * 0.3) * wob},${(1 + t * 0.3) / wob})` });
    }
    const effects: Promise<void>[] = [];
    for (let i = 0; i < 5; i++) {
      const t = (i + 1) / 6;
      effects.push(
        Fx.wait(t * flight).then(() => {
          const b = FxGlyphs.poisonBubble(6 + Math.random() * 5);
          Fx.place(b, { x: launch.x + dx * t, y: launch.y + dy * t - Math.sin(t * Math.PI) * lift });
          fxEl.appendChild(b);
          return Fx.anim(b, [{ transform: 'translateY(0)', opacity: 0.9 }, { transform: 'translateY(14px) scale(.5)', opacity: 0 }], { duration: 400, easing: 'ease-in' }).then(() => b.remove());
        })
      );
    }
    await Fx.anim(glob, frames, { duration: flight, easing: 'linear' });
    glob.remove();

    // The splat: a spray of bubbles bursts out and drifts up.
    Fx.flash(targetEl, PURPLE, 0.8);
    Fx.shake(targetEl, 7);
    const spread = Math.max(tr.width, 60);
    for (let i = 0; i < 18; i++) {
      const s = 10 + Math.random() * 16;
      const b = FxGlyphs.poisonBubble(s);
      Fx.place(b, target);
      fxEl.appendChild(b);
      const ang = -Math.PI / 2 + (Math.random() * 2 - 1) * Math.PI * 0.75;
      const d = spread * (0.35 + Math.random() * 0.45);
      const x = Math.cos(ang) * d;
      const y = Math.sin(ang) * d * 0.8;
      effects.push(
        Fx.anim(b, [
          { transform: 'translate(0,0) scale(.3)', opacity: 0 },
          { transform: `translate(${x * 0.8}px,${y * 0.8}px) scale(1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${x}px,${y - 18}px) scale(1.2)`, opacity: 0 }
        ], { duration: 650 + Math.random() * 200, delay: Math.random() * 120, easing: 'ease-out' }).then(() => b.remove())
      );
    }
    effects.push(FxEffects.smokePuff(fxEl, target, Math.max(tr.width * 0.8, 60), [BUBBLE, PURPLE]));
    setTimeout(() => Fx.shake(targetEl, 4), 250);
    await Promise.all(effects);

    await Fx.anim(bg, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in' });
    bg.remove();
  }

  /**
   * Venom Drench, after the XY animation: a glossy purple bubble swells above
   * the target (0-0.4 s), drops and bursts into a pink-purple cloud of poison
   * over it as the scene flashes violet (0.4-1.0 s), then its stats fall
   * (1.0-2.0 s).
   * Reference: https://www.pokewiki.de/images/b/b3/Giftfalle_Gen6.png
   */
  private static async playVenomDrench(refs: BattleStageRefs, target: Point) {
    const { fieldEl, fxEl, targetEl } = refs;
    const tr = Fx.rect(targetEl);
    const size = Math.max(tr.width * 0.45, 32);
    const top: Point = { x: target.x, y: target.y - tr.height * 0.7 };
    await Fx.spawn(fxEl, FxGlyphs.poisonBubble(size), top, [
      { transform: 'translateY(0) scale(.2)', opacity: 0 },
      { transform: 'translateY(0) scale(1)', opacity: 1, offset: 0.6 },
      { transform: `translateY(${tr.height * 0.6}px) scale(1.1)`, opacity: 1 }
    ], { duration: 550, easing: 'ease-in' });

    const wash = Fx.backdrop(fieldEl, 'background:#B04AE0a0');
    Fx.shake(targetEl, 4);
    const effects: Promise<unknown>[] = [
      Fx.anim(wash, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { duration: 600, easing: 'ease-in-out' }).then(() => wash.remove()),
      Fx.glow(targetEl, 'brightness(.9) sepia(1) saturate(3) hue-rotate(-120deg) drop-shadow(0 0 8px #D77CF0)', 700),
      FxEffects.smokePuff(fxEl, target, Math.max(tr.width * 1.1, 70), ['#F08AF0cc', '#A04AD0aa'])
    ];
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.max(tr.width * 0.5, 34) * (0.6 + Math.random() * 0.5);
      effects.push(
        Fx.spawn(fxEl, FxGlyphs.poisonBubble(6 + Math.random() * 6), target, [
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * d * 0.7}px,${Math.sin(a) * d * 0.7}px) scale(1)`, opacity: 1, offset: 0.4 },
          { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 14}px) scale(.6)`, opacity: 0 }
        ], { duration: 600, delay: i * 25, easing: 'ease-out' })
      );
    }
    await Promise.all(effects);
    await FxEffects.statDropCloud(refs, target);
  }
}
