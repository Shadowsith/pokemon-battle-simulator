import { Dex } from '@pkmn/sim';
import { BattlePokemon } from '../models/pokemon.model';
import type { Move } from '../models/move.model';

/**
 * Knock Off, Trick and Switcheroo (Gen 8, item disruption): the pure rules -
 * whether a held item can leave its holder, Knock Off's power boost, and the
 * Trick / Switcheroo swap. Every value follows @pkmn/sim's `Pokemon.takeItem`
 * (the item's own `onTakeItem` rule decides, run exactly like the sim's
 * `TakeItem` event) and the moves' dex data (Knock Off `onBasePower` ×1.5,
 * Gen 6+; Trick / Switcheroo swap the two held items).
 *
 * Sticky Hold (the ability rule that keeps items on their holder) is not
 * modelled - it is not in MODELLED_ABILITIES.
 */

/** Gen 8 item data, with the mods merged in (the Griseous Orb rule lives in the gen8 mod). */
const ITEM_DEX = Dex.forGen(8);

/** Knock Off's base-power boost against a target whose item can be taken (×1.5 = 6144/4096). */
export const KNOCK_OFF_MULT = 1.5;

/** True when `move` is Knock Off. */
export function isKnockOffMove(move: Pick<Move, 'showdownId'>): boolean {
  return move.showdownId === 'knockoff';
}

/** True when `move` is Trick or Switcheroo (the two swap the items the same way). */
export function isItemSwapMove(move: Pick<Move, 'showdownId'>): boolean {
  return move.showdownId === 'trick' || move.showdownId === 'switcheroo';
}

/**
 * What the sim's `onTakeItem` handlers read off a Pokémon: its base species'
 * dex number and name (`source.baseSpecies.baseSpecies`, `pokemon.baseSpecies.num`).
 */
interface SpeciesView {
  baseSpecies: { num: number; baseSpecies: string };
}

const UNKNOWN_SPECIES: SpeciesView = { baseSpecies: { num: -1, baseSpecies: '' } };
const speciesByDex = new Map<number, SpeciesView>();

/** The base-species view of `dexId`, built once from the dex (base formes preferred). */
function speciesViewOf(dexId: number): SpeciesView {
  let view = speciesByDex.get(dexId);
  if (!view) {
    if (!speciesByDex.size) {
      for (const species of ITEM_DEX.species.all()) {
        if (species.num < 1) continue;
        if (!species.forme || !speciesByDex.has(species.num)) {
          speciesByDex.set(species.num, {
            baseSpecies: { num: species.num, baseSpecies: species.baseSpecies },
          });
        }
      }
    }
    view = speciesByDex.get(dexId) ?? UNKNOWN_SPECIES;
  }
  return view;
}

/**
 * The `this` the item handlers are called with: all of them read only their
 * arguments except Mail, which checks `this.activeMove` (mail can only be
 * knocked off, never Tricked away). The log calls are no-ops here.
 */
type TakeItemHandler = (item: unknown, pokemon: SpeciesView, source: SpeciesView) => unknown;

const handlerThis = (moveId: string | null): { activeMove: { id: string } | null } => ({
  activeMove: moveId ? { id: moveId } : null,
});

/** The `onTakeItem` rule @pkmn/sim's item data carries (absent = always removable). */
type ItemTakeRule = { onTakeItem?: TakeItemHandler | false };

/**
 * Whether the item `mon` holds can be taken off it - @pkmn/sim's `TakeItem`
 * event, run on the item's own rule:
 *
 * - an item without an `onTakeItem` rule always leaves its holder;
 * - `onTakeItem: false` (Z-crystals, the Rusted items' kin) never leaves;
 * - a Mega Stone, Griseous Orb, a plate, a drive, a memory or a Blue / Red
 *   Orb does not leave the species line it belongs to (it leaves any other
 *   holder).
 *
 * `taker` is who pulls the item: Knock Off lets the holder pull itself
 * (`takeItem()` without a source), Trick / Switcheroo pass the other Pokémon.
 * `byMove` is the move taking the item (Mail only leaves via Knock Off).
 */
export function isRemovableItem(
  mon: BattlePokemon,
  taker: BattlePokemon = mon,
  byMove: string | null = null,
): boolean {
  if (!mon.item) return false;
  // Sticky Hold: nobody else can take the holder's item.
  if (mon.ability === 'stickyhold' && taker !== mon) return false;
  return takeItemAllowed(mon.item, mon, taker, byMove);
}

/**
 * Whether `item` passes the sim's `TakeItem` event for a given event target and
 * source - the same rule `isRemovableItem` runs, but with the event target
 * and source chosen freely (the sim's Trick / Switcheroo receiver-side check
 * evaluates the item against the Pokémon that would receive it).
 */
function takeItemAllowed(
  item: string,
  eventTarget: BattlePokemon,
  source: BattlePokemon,
  byMove: string | null = null,
): boolean {
  const rule = ITEM_DEX.items.get(item) as unknown as ItemTakeRule;
  if (rule.onTakeItem === false) return false;
  if (typeof rule.onTakeItem !== 'function') return true;
  const verdict = rule.onTakeItem.call(
    handlerThis(byMove),
    rule,
    speciesViewOf(eventTarget.dexId),
    speciesViewOf(source.dexId),
  );
  // The sim's singleEvent treats an undefined return as the relay var (true):
  // Mail's rule returns nothing once the taking move is Knock Off.
  return verdict === undefined ? true : !!verdict;
}

/**
 * Knock Off's base-power boost against `target`: ×1.5 when it holds an item
 * that can be taken (the sim's `onBasePower` runs the same `TakeItem` rule on
 * the target's item), ×1 otherwise - also behind a Substitute, which only
 * stops the removal, not the boost.
 */
export function knockOffPowerMult(target: BattlePokemon): number {
  return target.item && isRemovableItem(target, target, 'knockoff') ? KNOCK_OFF_MULT : 1;
}

/** The swapped items of a Trick / Switcheroo; null when the swap fails. */
export interface ItemSwap {
  /** What the user ends up holding (the target's old item; null = nothing). */
  userItem: string | null;
  /** What the target ends up holding (the user's old item; null = nothing). */
  targetItem: string | null;
}

/**
 * Trick / Switcheroo: the user's and the target's items trade places, like
 * the sim's `onHit`. Fails (null) when both hold nothing, or when any of the
 * sim's four `TakeItem` events rejects:
 *
 * 1. the target's item leaving the target (eventTarget = target, source = user);
 * 2. the user's item leaving the user (eventTarget = source = user);
 * 3. the user's item being received by the target (eventTarget = target, source = user);
 * 4. the target's item being received by the user (eventTarget = user, source = target).
 *
 * Checks 3 and 4 are the receiver-side rule: a Mega Stone, Blue / Red Orb, …
 * cannot be swapped onto the species line it belongs to. One side holding
 * nothing is fine - the other's item simply moves over.
 */
export function itemSwap(user: BattlePokemon, target: BattlePokemon): ItemSwap | null {
  const userItem = user.item ?? null;
  const targetItem = target.item ?? null;
  if (!userItem && !targetItem) return null;
  if (targetItem && !takeItemAllowed(targetItem, target, user)) return null;
  if (userItem && !takeItemAllowed(userItem, user, user)) return null;
  if (userItem && !takeItemAllowed(userItem, target, user)) return null;
  if (targetItem && !takeItemAllowed(targetItem, user, target)) return null;
  return { userItem: targetItem, targetItem: userItem };
}
