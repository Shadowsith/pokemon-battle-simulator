import type { Move } from '../models/move.model';
import type { BattlePokemon } from '../models/pokemon.model';
import { BagItem, bagItem } from '../models/bag-item.model';
import { Bag } from './bag';
import { BagItemContext, canUseOn } from './bag-effects';

/**
 * The NPC trainer's bag decisions (docs/consumable-items-concept.md §6): a
 * separate scorer that competes with the best move. Heals a Pokémon in danger
 * only when the heal is meaningful and the foe can't just KO it again, cures
 * sleep / freeze / paralysis, revives a strong fainted member when safe, and
 * uses X items early. Anti-stall: a per-battle use limit, no heal two turns in
 * a row, and never heal when the foe out-damages the heal. All choices go
 * through the battle rng, so seeded battles replay identically.
 */

/** The slice of DamageCalcService the bag scorer needs. */
export interface NpcBagCalc {
  basePower(move: Move): number;
  /** Max-roll damage of `move` from attacker onto defender (randomFactor 1). */
  calculateDamage(
    attacker: BattlePokemon,
    defender: BattlePokemon,
    move: Move,
    mods?: object,
    randomFactor?: number,
  ): number;
}

export interface NpcBagContext {
  bag: Bag;
  /** Party index of the active Pokémon of the commanding slot. */
  userIdx: number;
  user: BattlePokemon;
  team: BattlePokemon[];
  movesOf(partyIdx: number): Move[];
  ppOf(partyIdx: number, moveId: string): number | null;
  maxPp(move: Move): number;
  /** The living foes on the field, with their movesets. */
  foes: { mon: BattlePokemon; moves: Move[] }[];
  calc: NpcBagCalc;
  rng: () => number;
  turn: number;
  /** Items this trainer has used so far ({ turn, itemId }). */
  uses: readonly { turn: number; itemId: string }[];
  /** Per-battle item use limit (0 = unlimited). */
  maxUses: number;
}

export interface NpcBagChoice {
  itemId: string;
  /** Party index the item is used on. */
  target: number;
  moveId?: string;
}

/** HP a heal item restores for `mon` (full-heal items count as max HP). */
function healAmount(item: BagItem, mon: BattlePokemon): number {
  const e = item.effect;
  return e.kind === 'heal' ? (e.amount === 'full' ? mon.maxHp : e.amount) : 0;
}

/**
 * The NPC's item for this turn, or null to attack instead. The user's own
 * turn is spent on the item either way; the target is usually the active
 * Pokémon, a revive goes to a fainted bench member.
 */
export function chooseNpcBagItem(ctx: NpcBagContext): NpcBagChoice | null {
  if (ctx.maxUses > 0 && ctx.uses.length >= ctx.maxUses) return null;
  const entries = ctx.bag.entries();
  if (!entries.length) return null;
  const usable = (itemId: string, target: number, moveId: string | null = null): boolean => {
    const item = bagItem(itemId);
    const mon = ctx.team[target];
    if (!item || !mon) return false;
    return canUseOn(item, mon, moveId, bagCtx(ctx, target));
  };
  const hpRatio = ctx.user.currentHp / ctx.user.maxHp;
  const healedLastTurn = ctx.uses.some((u) => {
    const e = bagItem(u.itemId)?.effect;
    return u.turn === ctx.turn - 1 && (e?.kind === 'heal' || e?.kind === 'revive');
  });
  const boostUses = ctx.uses.filter((u) => bagItem(u.itemId)?.effect.kind === 'boost').length;

  // 1. Heal the active Pokémon in danger — only when the heal is meaningful and
  //    no foe can KO it right back after (otherwise the turn is wasted).
  if (hpRatio <= 0.35 && !healedLastTurn) {
    const heals = entries.filter(({ item }) => item.effect.kind === 'heal');
    const meaningful = heals.filter(({ item }) => healAmount(item, ctx.user) >= ctx.user.maxHp * 0.4);
    const pool = meaningful.length ? meaningful : heals;
    // Prefer the smallest sufficient heal (Hypertrank before Top-Trank).
    const sorted = [...pool].sort((a, b) => healAmount(a.item, ctx.user) - healAmount(b.item, ctx.user));
    const pick = sorted.find(({ item }) => {
      const healedHp = Math.min(ctx.user.maxHp, ctx.user.currentHp + healAmount(item, ctx.user));
      const worst = worstFoeDamage(ctx, { ...ctx.user, currentHp: healedHp });
      return worst < healedHp && usable(item.id, ctx.userIdx);
    });
    if (pick) return { itemId: pick.item.id, target: ctx.userIdx };
  }

  // 2. Cure sleep / freeze / paralysis when the Pokémon still has good moves.
  const major = ctx.user.status.major;
  if ((major === 'slp' || major === 'frz' || major === 'par') && ctx.user.currentHp > 0) {
    const hasGoodMove = ctx.movesOf(ctx.userIdx).some((m) => ctx.calc.basePower(m) > 0);
    if (hasGoodMove) {
      const cure = entries.find(({ item }) => item.effect.kind === 'cure' && item.effect.statuses.includes(major));
      if (cure && usable(cure.item.id, ctx.userIdx)) return { itemId: cure.item.id, target: ctx.userIdx };
    }
  }

  // 3. Revive a strong fainted member when the active Pokémon isn't in danger.
  if (hpRatio > 0.6) {
    const fainted = ctx.team
      .map((mon, idx) => ({ mon, idx }))
      .filter(({ mon, idx }) => mon.currentHp <= 0 && idx !== ctx.userIdx)
      .sort((a, b) => b.mon.maxHp - a.mon.maxHp);
    const revive = entries.find(({ item }) => item.effect.kind === 'revive' && item.id === 'maxrevive')
      ?? entries.find(({ item }) => item.effect.kind === 'revive');
    if (fainted.length && revive && usable(revive.item.id, fainted[0].idx)) {
      return { itemId: revive.item.id, target: fainted[0].idx };
    }
  }

  // 4. Cure burn / poison when the Pokémon is healthy enough to keep fighting.
  if ((major === 'brn' || major === 'psn' || major === 'tox') && hpRatio > 0.5) {
    const cure = entries.find(({ item }) => item.effect.kind === 'cure' && item.effect.statuses.includes(major));
    if (cure && usable(cure.item.id, ctx.userIdx)) return { itemId: cure.item.id, target: ctx.userIdx };
  }

  // 5. X items early in the battle, at most twice per battle, at high HP.
  if (ctx.turn <= 3 && hpRatio > 0.7 && boostUses < 2) {
    const boost = entries.find(({ item }) => item.id === 'xattack') ?? entries.find(({ item }) => item.id === 'xspeed');
    if (boost && usable(boost.item.id, ctx.userIdx)) {
      return { itemId: boost.item.id, target: ctx.userIdx };
    }
  }

  return null;
}

/** The highest max-roll damage any foe's move deals to `target` right now. */
function worstFoeDamage(ctx: NpcBagContext, target: BattlePokemon): number {
  let worst = 0;
  for (const foe of ctx.foes) {
    for (const move of foe.moves) {
      if (ctx.calc.basePower(move) <= 0) continue;
      worst = Math.max(worst, ctx.calc.calculateDamage(foe.mon, target, move, {}, 1));
    }
  }
  return worst;
}

function bagCtx(ctx: NpcBagContext, partyIdx: number): BagItemContext {
  return {
    moves: ctx.movesOf(partyIdx),
    ppOf: (moveId) => ctx.ppOf(partyIdx, moveId),
    maxPp: (move) => ctx.maxPp(move),
  };
}
