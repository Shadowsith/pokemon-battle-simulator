import type { Move } from '../models/move.model';
import type { BattlePokemon } from '../models/pokemon.model';
import {
  FieldView,
  PROTECT_MOVES,
  REDIRECT_MOVES,
  Slot,
  forcesSwitch,
  isSpreadMove,
  livingAlly,
  livingFoes,
  moveTarget,
  slotKey
} from './battle-format';
import { itemScoreMult, isChoiceItem } from './item-effects';
import { isItemSwapMove, isKnockOffMove, isRemovableItem, knockOffPowerMult } from './item-disruption';
import { canAffordSubstitute } from './substitute';
import { isFutureMove } from './future-sight';
import { canBellyDrum } from './belly-drum';
import {
  isTailwindMove,
  isTrickRoomMove,
  moveSetsTerrain,
  terrainPowerMult,
} from './field-effects';

/** The slice of DamageCalcService the AI scores with (kept small so it can be stubbed). */
export interface AiCalc {
  isStatusMove(move: Move): boolean;
  basePower(move: Move): number;
  accuracy(move: Move): number;
  effectiveness(move: Move, defender: BattlePokemon): number;
  hitChance(move: Move, attacker: BattlePokemon, defender: BattlePokemon): number;
}

/**
 * Rough "how useful is this move against `target`" for the NPC. Damaging moves
 * score as base power × STAB × type effectiveness × hit chance × held-item boost,
 * scaled by the terrain on the field (Electric / Grassy boost a grounded
 * attacker's own-type moves, Grassy / Misty halve moves against a grounded
 * defender); status moves score low so they stay situational rather than spammed.
 */
export function scoreMove(
  calc: AiCalc,
  move: Move,
  user: BattlePokemon,
  target: BattlePokemon,
  field?: FieldView,
): number {
  if (calc.isStatusMove(move)) return 12 * calc.accuracy(move);
  const bp = calc.basePower(move);
  if (bp <= 0) return 25; // fixed / variable damage (Seismic Toss, Night Shade, …)
  const eff = calc.effectiveness(move, target); // 0, .25, .5, 1, 2, 4
  if (eff === 0) return 0;
  const stab = user.types.includes(move.type.toLowerCase()) ? 1.5 : 1;
  const terrain = terrainPowerMult(field?.terrain ?? null, move, user, target);
  // Knock Off's ×1.5 lands through the damage calc, so the score scales too.
  const knockOff = isKnockOffMove(move) ? knockOffPowerMult(target) : 1;
  return bp * stab * eff * calc.hitChance(move, user, target) * itemScoreMult(user, move) * terrain * knockOff;
}

export interface NpcContext {
  calc: AiCalc;
  field: FieldView;
  slot: Slot;
  user: BattlePokemon;
  moves: Move[];
  /** The Pokémon standing in a slot (null when empty). */
  monAt(slot: Slot): BattlePokemon | null;
  /** The partner's moveset (doubles), used to value Helping Hand. */
  allyMoves: Move[];
  /** Successful protection moves in a row for this Pokémon. */
  protectStreak: number;
  /** The user already hides behind a Substitute. */
  hasSubstitute?: boolean;
  /** Slot keys ("p0" …) that already have a Future Sight / Doom Desire coming. */
  foreseen?: ReadonlySet<string>;
  /** Healthy reserves on the foe's bench (Whirlwind / Roar fail without any). */
  foeReserves?: number;
  /** Healthy reserves on the NPC's own bench (Baton Pass fails without any). */
  ownReserves?: number;
  /** Slot keys ("p0" …) of foes that are taunted already (Taunt would fail). */
  foeTaunted?: ReadonlySet<string>;
  /** Slot keys of foes that carry a Leech Seed already (it would fail). */
  foeSeeded?: ReadonlySet<string>;
  /** Slot keys of foes that are trapped already (Mean Look / Block would fail). */
  foeTrapped?: ReadonlySet<string>;
  rng?: () => number;
}

export interface NpcChoice {
  move: Move;
  /** Chosen target for single-target moves; null for spread / self moves. */
  target: Slot | null;
}

/**
 * The NPC's action for one active Pokémon. Scores every move against every
 * foe (spread moves: all foes at 0.75×, minus what they'd do to the partner),
 * values Helping Hand by the partner's best attack, and occasionally protects
 * when low or redirects to shield a weak partner. Usually takes a top pick,
 * with a small chance of a free pick so it isn't perfectly predictable.
 */
export function chooseNpcMove(ctx: NpcContext): NpcChoice {
  const { calc, field, slot, user, moves } = ctx;
  const rng = ctx.rng ?? Math.random;
  const foes = livingFoes(slot, field)
    .map((s) => ({ slot: s, mon: ctx.monAt(s) }))
    .filter((f): f is { slot: Slot; mon: BattlePokemon } => !!f.mon);
  const allySlot = livingAlly(slot, field);
  const ally = allySlot ? ctx.monAt(allySlot) : null;

  const protect = moves.find((m) => PROTECT_MOVES.has(m.showdownId));
  if (protect && ctx.protectStreak === 0 && foes.length && user.currentHp / user.maxHp < 0.4 && rng() < 0.25) {
    return { move: protect, target: null };
  }
  const redirect = moves.find((m) => REDIRECT_MOVES.has(m.showdownId));
  if (redirect && ally && ally.currentHp / ally.maxHp < 0.35 && rng() < 0.35) {
    return { move: redirect, target: null };
  }

  const scored = moves.map((move) => evaluate(move));
  if (!scored.length) throw new Error('NPC has no moves');
  const best = Math.max(...scored.map((x) => x.score));

  if (best <= 0 || rng() < 0.15) {
    const pick = scored[Math.floor(rng() * scored.length)];
    return { move: pick.move, target: pick.target };
  }
  const top = scored.filter((x) => x.score >= best * 0.85);
  const pick = top[Math.floor(rng() * top.length)];
  return { move: pick.move, target: pick.target };

  function evaluate(move: Move): { move: Move; target: Slot | null; score: number } {
    const id = move.showdownId;
    if (PROTECT_MOVES.has(id) || REDIRECT_MOVES.has(id)) return { move, target: null, score: 0 };
    // Substitute only while there's no doll yet and the HP to pay for one.
    if (id === 'substitute' && (ctx.hasSubstitute || !canAffordSubstitute(user))) return { move, target: null, score: 0 };
    if (forcesSwitch(move) && calc.isStatusMove(move) && ctx.foeReserves === 0) return { move, target: null, score: 0 };
    if (id === 'batonpass' && ctx.ownReserves === 0) return { move, target: null, score: 0 };
    if (id === 'bellydrum' && !canBellyDrum(user)) return { move, target: null, score: 0 };

    // Trick / Switcheroo: only worth a top pick when the user wants rid of
    // its Choice item and a foe holds a removable item that is not the same
    // kind (the harmful orbs, Iron Ball, Lagging Tail, Sticky Barb and Ring
    // Target do not exist in our item data, so Choice items are the whole
    // rule). Otherwise barely above nothing, so it stays situational.
    if (isItemSwapMove(move)) {
      const worthIt = (f: { slot: Slot; mon: BattlePokemon }) =>
        isChoiceItem(user) && !!f.mon.item && !isChoiceItem(f.mon) && isRemovableItem(f.mon, user);
      const pick = foes.find(worthIt);
      return { move, target: pick?.slot ?? null, score: pick ? 20 : 2 };
    }

    // Field setup (Gen 8): never re-cast an effect that's already up (it would
    // fail - or, for Trick Room, end it); when it's down, the setup scores like
    // a situational status move.
    if (isTailwindMove(move)) {
      const up = !!ctx.field.tailwind?.[slot.side];
      return { move, target: null, score: up ? 0 : 16 };
    }
    if (isTrickRoomMove(move)) {
      return { move, target: null, score: ctx.field.trickRoom ? 0 : 14 };
    }
    const terrain = moveSetsTerrain(move);
    if (terrain) {
      return { move, target: null, score: ctx.field.terrain === terrain ? 0 : 15 };
    }

    if (id === 'helpinghand') {
      if (!ally) return { move, target: null, score: 0 };
      const allyBest = Math.max(
        0,
        ...ctx.allyMoves.flatMap((am) => foes.map((f) => scoreMove(calc, am, ally, f.mon, ctx.field)))
      );
      return { move, target: null, score: 0.5 * allyBest };
    }

    if (isSpreadMove(move)) {
      if (!foes.length) return { move, target: null, score: 0 };
      const mod = foes.length > 1 || (ally && moveTarget(move) === 'allAdjacent') ? 0.75 : 1;
      let score = foes.reduce((sum, f) => sum + scoreMove(calc, move, user, f.mon, ctx.field) * mod, 0);
      if (ally && moveTarget(move) === 'allAdjacent' && !calc.isStatusMove(move)) {
        score -= scoreMove(calc, move, user, ally, ctx.field) * mod; // friendly fire (0 if the partner is immune)
      }
      return { move, target: null, score };
    }

    const t = moveTarget(move);
    if (t === 'normal' || t === 'any' || t === 'adjacentFoe' || t === 'scripted' || t === 'randomNormal') {
      let bestFoe: { slot: Slot; score: number } | null = null;
      const future = isFutureMove(move);
      for (const f of foes) {
        if (future && ctx.foreseen?.has(slotKey(f.slot))) continue; // would fail
        // The new volatile moves only score on a foe they would actually
        // work on (otherwise they'd be re-cast into a wall every turn).
        if (id === 'taunt' && ctx.foeTaunted?.has(slotKey(f.slot))) continue;
        if (id === 'leechseed' && (ctx.foeSeeded?.has(slotKey(f.slot)) || f.mon.types.some((x) => x.toLowerCase() === 'grass'))) continue;
        if ((id === 'meanlook' || id === 'block') && (ctx.foeTrapped?.has(slotKey(f.slot)) || f.mon.types.some((x) => x.toLowerCase() === 'ghost'))) continue;
        const s = scoreMove(calc, move, user, f.mon, ctx.field);
        if (!bestFoe || s > bestFoe.score) bestFoe = { slot: f.slot, score: s };
      }
      return { move, target: bestFoe?.slot ?? null, score: bestFoe?.score ?? 0 };
    }

    // Self / field moves. Perish Song sings against both sides, so it only
    // tempts while the AI has more healthy team members left than the foe.
    if (id === 'perishsong') {
      return { move, target: null, score: (ctx.ownReserves ?? 0) > (ctx.foeReserves ?? 0) ? 8 : 0 };
    }

    // Self / field moves.
    return { move, target: null, score: scoreMove(calc, move, user, foes[0]?.mon ?? user, ctx.field) };
  }
}

/**
 * Index of the healthy reserve with the best matchup against the given foes,
 * or -1 when nobody is left. `excluded` holds party indices already on the
 * field (or already chosen to come in).
 */
export function pickSwitchIn(
  calc: AiCalc,
  team: BattlePokemon[],
  movesets: Move[][],
  foes: BattlePokemon[],
  excluded: ReadonlySet<number>
): number {
  let bestIdx = -1;
  let best = -Infinity;
  for (let i = 0; i < team.length; i++) {
    if (excluded.has(i) || team[i].currentHp <= 0) continue;
    const set = movesets[i] ?? [];
    const score = set.reduce(
      (mx, mv) => Math.max(mx, ...foes.map((f) => scoreMove(calc, mv, team[i], f)), 0),
      0
    );
    if (score > best) {
      best = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}
