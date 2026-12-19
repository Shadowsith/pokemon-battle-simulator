import type { BattlePokemon } from '../../models/pokemon.model';
import { MOVE_DEX } from '../move-dex';
import { Side, Slot, slotKey } from '../battle-format';
import { L, LogLine, monRef } from '../log-line';
import type { BattleState } from './battle-state';
import type { ResidualPasses } from './volatile-residuals';

/**
 * Field, side and per-Pokémon timers of the less common moves (Gen 8,
 * `docs/exotic-moves.md`): Mist, Safeguard, Lucky Chant, Gravity, Wonder
 * Room, Magic Room, Aqua Ring, Ingrain, Magnet Rise, Telekinesis, Heal Block,
 * Embargo, Smack Down's grounding. The state is {@link BattleState.fx}; this
 * file answers the questions the resolver asks and runs their end-of-turn
 * parts. No Angular, no DOM.
 */

/** Turns of Mist, Safeguard, Lucky Chant, Gravity, the rooms, Magnet Rise, Heal Block and Embargo. */
export const FIELD_MOVE_TURNS = 5;
/** Turns of Telekinesis. */
export const TELEKINESIS_TURNS = 3;

/** Moves Gravity keeps from being used (Gen 8). */
export const GRAVITY_BANNED = new Set([
  'bounce',
  'fly',
  'flyingpress',
  'highjumpkick',
  'jumpkick',
  'magnetrise',
  'skydrop',
  'splash',
  'telekinesis',
]);

/** A move Heal Block forbids: one that heals its user or target (the dex's `heal` flag). */
export function isHealingMove(id: string): boolean {
  return !!MOVE_DEX.moves.get(id)?.flags?.heal;
}

export type SideTimer = 'mist' | 'safeguard' | 'luckychant';

/** Whether `side` is shielded by Mist / Safeguard / Lucky Chant right now. */
export function sideShielded(s: BattleState, side: Side, timer: SideTimer): boolean {
  return s.fx.side[side][timer] > 0;
}

/** Magic Room on the field or Embargo on the Pokémon: its held item does nothing. */
export function itemsSuppressed(s: BattleState, slot: Slot): boolean {
  return s.fx.field.magicRoom > 0 || (s.fx.embargo[slotKey(slot)] ?? 0) > 0;
}

/** The Pokémon in `slot` as the item rules should see it: without its item while that is suppressed. */
export function itemView(s: BattleState, slot: Slot): BattlePokemon {
  const mon = s.monAt(slot)!;
  return itemsSuppressed(s, slot) && mon.item ? { ...mon, item: null } : mon;
}

/** Gravity, Smack Down / Thousand Arrows or Ingrain pin the Pokémon to the ground. */
export function forcedGrounded(s: BattleState, slot: Slot): boolean {
  const key = slotKey(slot);
  return s.fx.field.gravity > 0 || s.fx.grounded.has(key) || s.fx.ingrained.has(key);
}

/** Magnet Rise / Telekinesis keep the Pokémon in the air (unless something grounds it). */
export function floating(s: BattleState, slot: Slot): boolean {
  const key = slotKey(slot);
  if (forcedGrounded(s, slot)) return false;
  return (s.fx.magnetRise[key] ?? 0) > 0 || (s.fx.telekinesis[key] ?? 0) > 0;
}

/** Heal Block stands on the Pokémon. */
export function healBlocked(s: BattleState, slot: Slot): boolean {
  return (s.fx.healBlock[slotKey(slot)] ?? 0) > 0;
}

/**
 * Aqua Ring and Ingrain (residual order 6 / 7): each heals 1/16 of the
 * Pokémon's max HP at the end of the turn - not under Heal Block.
 */
export async function ringPass(p: ResidualPasses): Promise<void> {
  const { s, presenter } = p;
  for (const kind of ['aquaRing', 'ingrained'] as const) {
    for (const slot of p.order()) {
      const key = slotKey(slot);
      if (!s.fx[kind].has(key)) continue;
      const mon = s.monAt(slot);
      if (!mon || mon.currentHp <= 0 || mon.currentHp >= mon.maxHp || healBlocked(s, slot)) continue;
      s.applyHp(slot, Math.max(1, Math.floor(mon.maxHp / 16)));
      s.log.set(L(kind === 'aquaRing' ? 'battle.log.fx.aquaRing.heal' : 'battle.log.fx.ingrain.heal', { name: monRef(mon) }));
      await presenter.wait(750);
    }
  }
}

/** Count `timers[key]` down; true when it just ran out. */
function tick(timers: Record<string, number>, key: string): boolean {
  const left = timers[key];
  if (left === undefined) return false;
  if (left > 1) {
    timers[key] = left - 1;
    return false;
  }
  delete timers[key];
  return true;
}

/**
 * The late countdowns: Magnet Rise, Telekinesis, Heal Block and Embargo per
 * Pokémon, Mist / Safeguard / Lucky Chant per side, Gravity and the rooms on
 * the field - each with its end line.
 */
export async function fieldMoveCountdownPass(p: ResidualPasses): Promise<void> {
  const { s, presenter } = p;
  const say = async (line: LogLine) => {
    s.log.set(line);
    await presenter.wait(750);
  };
  for (const slot of p.order()) {
    const key = slotKey(slot);
    const mon = s.monAt(slot);
    if (!mon || mon.currentHp <= 0) continue;
    if (tick(s.fx.magnetRise, key)) await say(L('battle.log.fx.magnetRise.end', { name: monRef(mon) }));
    if (tick(s.fx.telekinesis, key)) await say(L('battle.log.fx.telekinesis.end', { name: monRef(mon) }));
    if (tick(s.fx.healBlock, key)) await say(L('battle.log.fx.healBlock.end', { name: monRef(mon) }));
    if (tick(s.fx.embargo, key)) await say(L('battle.log.fx.embargo.end', { name: monRef(mon) }));
  }
  for (const side of ['player', 'opponent'] as const) {
    const timers = s.fx.side[side];
    for (const timer of ['mist', 'safeguard', 'luckychant'] as const) {
      if (timers[timer] > 0 && --timers[timer] === 0) {
        await say(
          L(`battle.log.fx.${timer}.end`, {
            team: L(side === 'player' ? 'battle.log.teamPlayer' : 'battle.log.teamOpponent'),
          }),
        );
      }
    }
  }
  for (const room of ['gravity', 'wonderRoom', 'magicRoom'] as const) {
    if (s.fx.field[room] > 0 && --s.fx.field[room] === 0) await say(L(`battle.log.fx.${room}.end`));
  }
}
