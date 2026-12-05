import { MajorStatus, StatKey } from './pokemon.model';
import { StatusCure } from './item.model';

/**
 * Consumable bag items (potions, status cures, revives, PP restorers, X items)
 * a trainer uses as their turn – see docs/consumable-items-concept.md.
 *
 * @pkmn/sim doesn't know these items, so the catalogue is hand-written (Gen 6
 * values). Names and descriptions are i18n keys (`bag.item.<id>.name / .desc`);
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
}

const ALL_MAJOR: readonly MajorStatus[] = ['psn', 'tox', 'brn', 'frz', 'slp', 'par'];
const ALL_CURES: readonly StatusCure[] = [...ALL_MAJOR, 'confusion'];

const heal = (id: string, amount: number | 'full', cures?: readonly StatusCure[]): BagItem => ({
  id,
  pocket: 'hp',
  effect: cures ? { kind: 'heal', amount, cures } : { kind: 'heal', amount },
});
const cure = (id: string, statuses: readonly StatusCure[]): BagItem => ({
  id,
  pocket: 'status',
  effect: { kind: 'cure', statuses },
});
const revive = (id: string, fraction: number): BagItem => ({
  id,
  pocket: 'revive',
  effect: { kind: 'revive', fraction },
});
const pp = (id: string, amount: number | 'full', allMoves: boolean): BagItem => ({
  id,
  pocket: 'pp',
  effect: { kind: 'restorePp', amount, allMoves },
});
/** Gen 6: X items raise the stat by one stage (Gen 7 made it two). */
const boost = (id: string, stat: StatKey): BagItem => ({
  id,
  pocket: 'battle',
  effect: { kind: 'boost', stat, stages: 1 },
});

/** The catalogue in menu order (ids follow the Showdown naming style). */
export const BAG_ITEMS: readonly BagItem[] = [
  heal('potion', 20),
  heal('superpotion', 50),
  heal('hyperpotion', 200),
  heal('maxpotion', 'full'),
  heal('fullrestore', 'full', ALL_CURES),
  heal('freshwater', 50),
  heal('sodapop', 60),
  heal('lemonade', 80),
  heal('moomoomilk', 100),
  cure('antidote', ['psn', 'tox']),
  cure('burnheal', ['brn']),
  cure('iceheal', ['frz']),
  cure('awakening', ['slp']),
  cure('paralyzeheal', ['par']),
  cure('fullheal', ALL_CURES),
  revive('revive', 0.5),
  revive('maxrevive', 1),
  pp('ether', 10, false),
  pp('maxether', 'full', false),
  pp('elixir', 10, true),
  pp('maxelixir', 'full', true),
  boost('xattack', 'atk'),
  boost('xdefense', 'def'),
  boost('xspatk', 'spa'),
  boost('xspdef', 'spd'),
  boost('xspeed', 'spe'),
  boost('xaccuracy', 'accuracy'),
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
