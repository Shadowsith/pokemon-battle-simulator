import { Dex, StatsTable } from '@pkmn/sim';
import type { Move } from '../models/move.model';
import { HeldItem, ITEMS, heldItem } from '../models/item.model';
import { MOVE_DEX } from './move-dex';
import { isBindMove } from './binding';

/**
 * Picks a fitting held item for a randomly rolled NPC Pokémon from a simple
 * role heuristic (stats + moveset), never repeating an item within one team.
 */

const DEX = Dex.forGen(6);
const TYPES = [
  'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground',
  'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'
];

function itemFor(kind: 'typeBoost' | 'gem' | 'resistBerry', type: string): HeldItem | undefined {
  return ITEMS.find((i) => i.effect.kind === kind && 'type' in i.effect && i.effect.type === type);
}

/** The attacking type this Pokémon leans on most: its STAB type with the most damaging moves. */
function mainAttackType(types: string[], moves: Move[]): string | null {
  const count = new Map<string, number>();
  for (const m of moves) {
    const md = MOVE_DEX.moves.get(m.showdownId);
    if (!md?.exists || md.category === 'Status' || !md.basePower) continue;
    count.set(md.type, (count.get(md.type) ?? 0) + (types.includes(md.type) ? 2 : 1));
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** The attacking type this Pokémon is weakest to (×2 or ×4), if any. */
function worstWeakness(types: string[]): string | null {
  let worst: string | null = null;
  let worstMult = 1;
  for (const t of TYPES) {
    if (!DEX.getImmunity(t, types)) continue;
    const mult = Math.pow(2, DEX.getEffectiveness(t, types));
    if (mult > worstMult) {
      worst = t;
      worstMult = mult;
    }
  }
  return worst;
}

export interface NpcItemInput {
  /** Capitalised type names ("Water"). */
  types: string[];
  /** Level-100 stat line (DamageCalcService.statLine). */
  stats: StatsTable | null;
  moves: Move[];
  /** false = can still evolve (Eviolite becomes the top pick); undefined = derived from `speciesId`. */
  fullyEvolved?: boolean;
  /** @pkmn/sim species id ("pikachu"); only needed when `fullyEvolved` is not given. */
  speciesId?: string;
}

/** What an item check needs to know about the set, computed once per Pokémon. */
interface SetFacts {
  types: string[];
  /** Types of the damaging moves. */
  attackTypes: Set<string>;
  physical: number;
  special: number;
  allAttacks: boolean;
  physicalLeaning: boolean;
  charge: boolean;
  selfDrop: boolean;
  /** Knows a partial trapping move (Binding Band / Grip Claw). */
  binds: boolean;
  fullyEvolved: boolean;
}

function capitalise(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

function setFacts(mon: NpcItemInput): SetFacts {
  const types = mon.types.map(capitalise);
  const attackTypes = new Set<string>();
  let physical = 0;
  let special = 0;
  let charge = false;
  let selfDrop = false;
  let binds = false;
  let allAttacks = mon.moves.length > 0;
  for (const m of mon.moves) {
    const md = MOVE_DEX.moves.get(m.showdownId);
    if (!md?.exists) continue;
    if (isBindMove(m.showdownId)) binds = true;
    const drops = (b: Partial<Record<string, number>> | undefined) => Object.values(b ?? {}).some((v) => (v ?? 0) < 0);
    if (drops(md.self?.boosts) || (md.target === 'self' && drops(md.boosts))) selfDrop = true;
    if (md.category === 'Status') {
      allAttacks = false;
      continue;
    }
    if (md.flags?.['charge']) charge = true;
    if (!md.basePower) continue;
    attackTypes.add(md.type);
    if (md.category === 'Physical') physical++;
    else special++;
  }
  const statsPhysical = mon.stats ? mon.stats.atk >= mon.stats.spa : true;
  const fullyEvolved =
    mon.fullyEvolved ?? (mon.speciesId ? !DEX.species.get(mon.speciesId)?.nfe : true);
  return {
    types,
    attackTypes,
    physical,
    special,
    allAttacks,
    physicalLeaning: physical > special || (physical === special && statsPhysical),
    charge,
    selfDrop,
    binds,
    fullyEvolved,
  };
}

function effectiveness(type: string, defender: string[]): number {
  if (!DEX.getImmunity(type, defender)) return 0;
  return Math.pow(2, DEX.getEffectiveness(type, defender));
}

function usefulFor(itemId: string, f: SetFacts): boolean {
  const item = heldItem(itemId);
  if (!item) return false;
  const e = item.effect;
  const attacks = f.attackTypes.size > 0;
  switch (e.kind) {
    case 'typeBoost':
    case 'gem':
      return f.attackTypes.has(e.type);
    case 'resistBerry':
      return effectiveness(e.type, f.types) >= 2;
    case 'healBerry':
    case 'cureBerry':
    case 'pinchBerry':
    case 'retaliateBerry':
      return true;
    case 'battle':
      switch (e.id) {
        case 'choiceband':
          return f.allAttacks && f.physicalLeaning;
        case 'choicespecs':
          return f.allAttacks && !f.physicalLeaning;
        case 'choicescarf':
        case 'assaultvest':
          return f.allAttacks;
        case 'expertbelt':
          return f.attackTypes.size >= 2;
        case 'eviolite':
          return !f.fullyEvolved;
        case 'blacksludge':
          return f.types.includes('Poison');
        case 'muscleband':
          return f.physical > 0;
        case 'wiseglasses':
          return f.special > 0;
        case 'powerherb':
          return f.charge;
        case 'whiteherb':
          return f.selfDrop;
        case 'bindingband':
        case 'gripclaw':
          return f.binds;
        case 'airballoon':
          return !f.types.includes('Flying') && effectiveness('Ground', f.types) >= 1;
        case 'lifeorb':
        case 'shellbell':
        case 'widelens':
        case 'scopelens':
        case 'razorclaw':
          return attacks;
        default:
          return true;
      }
  }
}

/**
 * Whether `itemId` does something for this Pokémon: a booster / gem needs a
 * damaging move of its type, Choice items an all-attack set of the matching
 * category, Expert Belt attacks of ≥2 types, a resist berry a real (×2+)
 * weakness, Eviolite a Pokémon that can still evolve. Unknown items → false.
 */
export function isUsefulItem(itemId: string, mon: NpcItemInput): boolean {
  return usefulFor(itemId, setFacts(mon));
}

/**
 * A held item id for one NPC Pokémon, or null when no useful candidate is free.
 * Candidates by role: not fully evolved → Eviolite first; fast & frail →
 * Focus Sash / Choice Scarf; strong attacker → Choice Band / Specs (only with
 * an all-attack set) or Life Orb; bulky → Leftovers / Sitrus Berry; always its
 * main attack type's booster or gem, and the resist berry for its worst
 * weakness. Every candidate must pass {@link isUsefulItem}.
 */
export function pickNpcItem(mon: NpcItemInput, used: ReadonlySet<string>, rng: () => number = Math.random): string | null {
  const s = mon.stats;
  const facts = setFacts(mon);
  const types = facts.types;
  const candidates: string[] = [];
  const allAttacks = facts.allAttacks;

  if (!facts.fullyEvolved) candidates.push('eviolite');
  if (s) {
    const physical = facts.physicalLeaning;
    const offense = Math.max(s.atk, s.spa);
    const frail = s.hp + s.def + s.spd < 720;
    if (s.spe >= 250 && frail) candidates.push('focussash', allAttacks ? 'choicescarf' : 'lifeorb');
    if (offense >= 270) candidates.push(allAttacks ? (physical ? 'choiceband' : 'choicespecs') : 'lifeorb', 'lifeorb');
    if (s.hp >= 340 || s.def + s.spd >= 480) candidates.push('leftovers', 'sitrusberry');
  }
  const main = mainAttackType(types, mon.moves);
  if (main) {
    const booster = itemFor('typeBoost', main);
    const gem = itemFor('gem', main);
    if (booster) candidates.push(booster.id);
    if (gem) candidates.push(gem.id);
  }
  const weak = worstWeakness(types);
  const berry = weak ? itemFor('resistBerry', weak) : undefined;
  if (berry) candidates.push(berry.id);
  candidates.push('sitrusberry', 'leftovers', 'expertbelt', 'lumberry');

  const open = [...new Set(candidates)].filter((id) => !used.has(id) && usefulFor(id, facts));
  if (!open.length) return null;
  // Usually one of the best-fitting three, so teams vary between rolls.
  const top = open.slice(0, 3);
  return top[Math.floor(rng() * top.length)];
}
