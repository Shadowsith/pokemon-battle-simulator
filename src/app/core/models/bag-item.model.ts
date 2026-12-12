import { MajorStatus, StatKey } from './pokemon.model';
import { StatusCure } from './item.model';

/**
 * Consumable bag items (potions, status cures, revives, PP restorers, X items)
 * a trainer uses as their turn – see docs/consumable-items-concept.md.
 *
 * @pkmn/sim doesn't know these items, so the catalogue is hand-written (Gen 8
 * battle values: X items raise two stages since Gen 7; prices are Gen 6).
 * Names and descriptions are i18n keys (`bag.item.<id>.name / .desc`);
 * the icons are original SVGs drawn by scripts/build-bag-icons.mjs.
 */

export type BagPocket = 'hp' | 'status' | 'revive' | 'pp' | 'battle';

export const BAG_POCKETS: readonly BagPocket[] = ['hp', 'status', 'revive', 'pp', 'battle'];

export type BagItemEffect =
  /** Restores `amount` HP, or the whole bar when `amount` is 'full'; optionally cures too. */
  | { kind: 'heal'; amount: number | 'full'; cures?: readonly StatusCure[] }
  | { kind: 'cure'; statuses: readonly StatusCure[] }
  /** Fainted → `fraction` of max HP. */
  | { kind: 'revive'; fraction: number }
  /** +`amount` PP (or full) to one move, or to every move when `allMoves`. */
  | { kind: 'restorePp'; amount: number | 'full'; allMoves: boolean }
  | { kind: 'boost'; stat: StatKey; stages: number };

export interface BagItem {
  id: string;
  pocket: BagPocket;
  effect: BagItemEffect;
  /** Shop price in Pokédollars (Gen 6); selling back yields half of it. */
  price: number;
}

const ALL_MAJOR: readonly MajorStatus[] = ['psn', 'tox', 'brn', 'frz', 'slp', 'par'];
const ALL_CURES: readonly StatusCure[] = [...ALL_MAJOR, 'confusion'];

const heal = (id: string, amount: number | 'full', price: number, cures?: readonly StatusCure[]): BagItem => ({
  id,
  pocket: 'hp',
  price,
  effect: cures ? { kind: 'heal', amount, cures } : { kind: 'heal', amount },
});
const cure = (id: string, statuses: readonly StatusCure[], price: number): BagItem => ({
  id,
  pocket: 'status',
  price,
  effect: { kind: 'cure', statuses },
});
const revive = (id: string, fraction: number, price: number): BagItem => ({
  id,
  pocket: 'revive',
  price,
  effect: { kind: 'revive', fraction },
});
const pp = (id: string, amount: number | 'full', allMoves: boolean, price: number): BagItem => ({
  id,
  pocket: 'pp',
  price,
  effect: { kind: 'restorePp', amount, allMoves },
});
/** Gen 7+: X items raise the stat by two stages (Gen 6 raised one). */
const boost = (id: string, stat: StatKey, price: number): BagItem => ({
  id,
  pocket: 'battle',
  price,
  effect: { kind: 'boost', stat, stages: 2 },
});

/** The catalogue in menu order (ids follow the Showdown naming style). */
export const BAG_ITEMS: readonly BagItem[] = [
  heal('potion', 20, 300),
  heal('superpotion', 50, 700),
  heal('hyperpotion', 200, 1200),
  heal('maxpotion', 'full', 2500),
  heal('fullrestore', 'full', 3000, ALL_CURES),
  heal('freshwater', 50, 200),
  heal('sodapop', 60, 300),
  heal('lemonade', 80, 350),
  heal('moomoomilk', 100, 500),
  cure('antidote', ['psn', 'tox'], 100),
  cure('burnheal', ['brn'], 250),
  cure('iceheal', ['frz'], 250),
  cure('awakening', ['slp'], 250),
  cure('paralyzeheal', ['par'], 200),
  cure('fullheal', ALL_CURES, 600),
  revive('revive', 0.5, 1500),
  revive('maxrevive', 1, 4000),
  pp('ether', 10, false, 500),
  pp('maxether', 'full', false, 3000),
  pp('elixir', 10, true, 3000),
  pp('maxelixir', 'full', true, 6000),
  boost('xattack', 'atk', 500),
  boost('xdefense', 'def', 500),
  boost('xspatk', 'spa', 500),
  boost('xspdef', 'spd', 500),
  boost('xspeed', 'spe', 500),
  boost('xaccuracy', 'accuracy', 500),
];

const BY_ID = new Map(BAG_ITEMS.map((it) => [it.id, it]));

export function bagItem(id: string | null | undefined): BagItem | undefined {
  return id ? BY_ID.get(id) : undefined;
}

export function knownBagItemId(id: unknown): id is string {
  return typeof id === 'string' && BY_ID.has(id);
}

export function bagItemIconPath(id: string): string {
  return `assets/sprites/bag/${id}.svg`;
}

/** What a shop pays for a used item: half the buy price (Gen 6 behavior). */
export function bagItemSellPrice(item: BagItem): number {
  return Math.floor(item.price / 2);
}
