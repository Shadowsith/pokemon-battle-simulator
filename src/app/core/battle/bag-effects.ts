import type { Move } from '../models/move.model';
import { BattlePokemon, freshStatus } from '../models/pokemon.model';
import type { BagItem } from '../models/bag-item.model';
import { L, LogLine, monRef, moveRef, joinLines } from './log-line';

/**
 * The pure rules of consumable bag items: whether an item can be used on a
 * Pokémon right now ({@link canUseOn}) and what it does ({@link applyBagItem}).
 * No Angular, no battle state — the engine ({@link engine/bag-action.ts}) and
 * the menu both ask these, so validation and effect can never drift apart.
 * A bag item that would have no effect is not usable (the games' "Es hätte
 * keine Wirkung.").
 */

/** What the item rules need to know about the target (its moves and PP). */
export interface BagItemContext {
  /** The target's moves (PP restorers pick one of them). */
  moves: Move[];
  /** PP left for a move id; null when the side's PP isn't tracked (the NPC). */
  ppOf(moveId: string): number | null;
  maxPp(move: Move): number;
}

/** The result of using `item` on `mon`: state patch, new PP values, log line. */
export interface BagItemResult {
  patch: Partial<BattlePokemon>;
  /** New PP per move id (absolute values), only for restorePp effects. */
  pp?: Record<string, number>;
  log: LogLine;
}

function hasCurableStatus(item: BagItem, mon: BattlePokemon): boolean {
  const e = item.effect;
  const cures = e.kind === 'cure' ? e.statuses : e.kind === 'heal' ? (e.cures ?? []) : [];
  if (mon.status.major && cures.includes(mon.status.major)) return true;
  return mon.status.confusionTurns > 0 && cures.includes('confusion');
}

/**
 * Whether `item` has an effect on `mon` right now. For single-move PP items,
 * `moveId` picks the move; without one any move missing PP makes it usable.
 */
export function canUseOn(
  item: BagItem,
  mon: BattlePokemon,
  moveId: string | null,
  ctx: BagItemContext,
): boolean {
  const e = item.effect;
  switch (e.kind) {
    case 'heal':
      if (mon.currentHp <= 0) return false;
      return mon.currentHp < mon.maxHp || hasCurableStatus(item, mon);
    case 'cure':
      return mon.currentHp > 0 && hasCurableStatus(item, mon);
    case 'revive':
      return mon.currentHp <= 0;
    case 'restorePp': {
      if (mon.currentHp <= 0) return false;
      const missing = (m: Move): boolean => {
        const pp = ctx.ppOf(m.showdownId);
        return pp !== null && pp < ctx.maxPp(m);
      };
      if (e.allMoves) return ctx.moves.some(missing);
      if (moveId) {
        const move = ctx.moves.find((m) => m.showdownId === moveId);
        return !!move && missing(move);
      }
      return ctx.moves.some(missing);
    }
    case 'boost':
      return mon.currentHp > 0 && mon.boosts[e.stat] < 6;
  }
}

/** Apply `item` to `mon`; the caller has checked {@link canUseOn}. */
export function applyBagItem(
  item: BagItem,
  mon: BattlePokemon,
  moveId: string | null,
  ctx: BagItemContext,
): BagItemResult {
  const e = item.effect;
  switch (e.kind) {
    case 'heal': {
      const missing = mon.maxHp - mon.currentHp;
      const healed = Math.min(missing, e.amount === 'full' ? mon.maxHp : e.amount);
      const patch: Partial<BattlePokemon> = { currentHp: mon.currentHp + healed };
      const logs: LogLine[] = [
        healed >= missing && missing > 0
          ? L('battle.log.bag.healFull', { name: monRef(mon) })
          : L('battle.log.bag.heal', { name: monRef(mon), hp: healed }),
      ];
      if (e.cures && hasCurableStatus(item, mon)) {
        patch.status = curedStatus(mon, e.cures);
        logs.push(cureLog(mon, e.cures));
      }
      return { patch, log: joinLines(...logs)! };
    }
    case 'cure': {
      return {
        patch: { status: curedStatus(mon, e.statuses) },
        log: cureLog(mon, e.statuses),
      };
    }
    case 'revive': {
      return {
        patch: { currentHp: Math.max(1, Math.round(mon.maxHp * e.fraction)), status: freshStatus() },
        log: L('battle.log.bag.revived', { name: monRef(mon) }),
      };
    }
    case 'restorePp': {
      const pp: Record<string, number> = {};
      const moves = e.allMoves ? ctx.moves : ctx.moves.filter((m) => m.showdownId === moveId);
      for (const m of moves) {
        const cur = ctx.ppOf(m.showdownId) ?? ctx.maxPp(m);
        pp[m.showdownId] = Math.min(ctx.maxPp(m), e.amount === 'full' ? ctx.maxPp(m) : cur + e.amount);
      }
      return {
        patch: {},
        pp,
        log: e.allMoves
          ? L('battle.log.bag.ppAll', { name: monRef(mon) })
          : L('battle.log.bag.ppOne', {
              name: monRef(mon),
              move: moveRef(ctx.moves.find((m) => m.showdownId === moveId) ?? { showdownId: moveId ?? '', name: moveId ?? '' }),
            }),
      };
    }
    case 'boost': {
      const boosts = { ...mon.boosts, [e.stat]: Math.min(6, mon.boosts[e.stat] + e.stages) };
      return {
        patch: { boosts },
        log: L('battle.log.bag.boosted', { name: monRef(mon), stat: L(`stat.${e.stat}`) }),
      };
    }
  }
}

/** The target's status after curing everything in `cures` that it has. */
function curedStatus(mon: BattlePokemon, cures: readonly string[]): BattlePokemon['status'] {
  const status = { ...mon.status };
  if (status.major && cures.includes(status.major)) {
    status.major = null;
    status.toxicTurns = 0;
    status.sleepTurns = 0;
  }
  if (status.confusionTurns > 0 && cures.includes('confusion')) status.confusionTurns = 0;
  return status;
}

/** The effect line for a status cure: woke up / not confused / cured. */
function cureLog(mon: BattlePokemon, cures: readonly string[]): LogLine {
  if (mon.status.major === 'slp' && cures.includes('slp')) {
    return L('battle.log.bag.wokeUp', { name: monRef(mon) });
  }
  if (!mon.status.major && mon.status.confusionTurns > 0 && cures.includes('confusion')) {
    return L('battle.log.bag.notConfused', { name: monRef(mon) });
  }
  const major = mon.status.major;
  return L('battle.log.bag.cured', { name: monRef(mon), status: L(`status.${major ?? 'confusion'}`) });
}
