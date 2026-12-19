import type { Move } from '../models/move.model';
import { hasVariablePower } from './variable-power';
import { BattlePokemon, StatKey } from '../models/pokemon.model';
import type { AbilityId } from '../models/ability.model';
import { MOVE_DEX } from './move-dex';
import { WeatherKind } from './weather';

/**
 * What an ability does at each point of a move / turn (Gen 8 values). Pure
 * functions over BattlePokemon + Move, mirroring item-effects.ts: they return
 * multipliers, immunities, HP deltas and entry effects; the battle engine
 * applies them and writes the log lines. A curated subset of the Gen 6
 * ability set - an ability not listed here is inert (its name still shows).
 */

/** Every ability this file gives an effect; any other ability is inert in battle. */
export const MODELLED_ABILITIES: ReadonlySet<AbilityId> = new Set<AbilityId>([
  // switch-in
  'drizzle', 'drought', 'sandstream', 'snowwarning', 'intimidate',
  // offense
  'blaze', 'overgrow', 'torrent', 'swarm', 'hugepower', 'purepower', 'guts', 'technician',
  'ironfist', 'strongjaw', 'megalauncher', 'toughclaws', 'tintedlens',
  // defense / immunities
  'levitate', 'flashfire', 'voltabsorb', 'waterabsorb', 'stormdrain', 'lightningrod', 'motordrive',
  'sapsipper', 'thickfat', 'filter', 'solidrock', 'multiscale', 'marvelscale', 'furcoat',
  // speed
  'chlorophyll', 'swiftswim', 'sandrush', 'slushrush', 'quickfeet',
  // end of turn
  'raindish', 'icebody', 'dryskin',
]);

/** The Pokémon's active ability id, or null. */
export function abilityOf(mon: BattlePokemon): AbilityId | null {
  return mon.ability ?? null;
}

function moveData(move: Move) {
  const md = MOVE_DEX.moves.get(move.showdownId);
  return {
    type: md?.type ?? move.type,
    category: md?.category ?? 'Status',
    basePower: md?.basePower ?? 0,
    damaging: !!md?.exists && md.category !== 'Status' && (md.basePower > 0 || hasVariablePower(move.showdownId)),
    contact: !!md?.flags?.['contact'],
    flags: md?.flags ?? {},
  };
}

// --- switch-in ------------------------------------------------------------

export interface EntryAbility {
  /** The weather the ability sets on entry (Drizzle, Drought, Sand Stream, Snow Warning). */
  weather?: WeatherKind;
  /** Stat-stage drop applied to every opposing active Pokémon (Intimidate). */
  statDrop?: { stat: StatKey; delta: number };
}

/** What `mon`'s ability does when it enters the field, or null. */
export function entryAbility(mon: BattlePokemon): EntryAbility | null {
  switch (abilityOf(mon)) {
    case 'drizzle':
      return { weather: 'rain' };
    case 'drought':
      return { weather: 'sun' };
    case 'sandstream':
      return { weather: 'sand' };
    case 'snowwarning':
      return { weather: 'hail' };
    case 'intimidate':
      return { statDrop: { stat: 'atk', delta: -1 } };
    default:
      return null;
  }
}

// --- damage ---------------------------------------------------------------

/** The pinch abilities: ×1.5 of their type below ⅓ max HP (Blaze, Overgrow, Torrent, Swarm). */
const PINCH_TYPES: Record<string, string> = {
  blaze: 'Fire',
  overgrow: 'Grass',
  torrent: 'Water',
  swarm: 'Bug',
};

/**
 * Exact 4096-based fractions of @pkmn/sim's chainModify values: Iron Fist
 * boosts punching moves by 4915/4096, Tough Claws contact moves by 5325/4096.
 * The damage calc consumes these as 4096 numerators, so they must stay exact
 * multiples of 1/4096 (never the rounded 1.2 / 1.3).
 */
const IRON_FIST_MULT = 4915 / 4096;
const TOUGH_CLAWS_MULT = 5325 / 4096;

export interface AbilityOffenseMods {
  /** Base power multiplier (Technician, Iron Fist, Strong Jaw, Mega Launcher, Tough Claws). */
  powerMult: number;
  /** Attacking stat multiplier (Huge Power, Guts, pinch abilities). */
  atkStatMult: number;
  /** Final damage multiplier (Tinted Lens). */
  finalMult: number;
}

export function abilityOffenseMods(
  attacker: BattlePokemon,
  move: Move,
  effectiveness: number,
): AbilityOffenseMods {
  const mods: AbilityOffenseMods = { powerMult: 1, atkStatMult: 1, finalMult: 1 };
  const id = abilityOf(attacker);
  if (!id) return mods;
  const md = moveData(move);
  if (!md.damaging) return mods;

  // The pinch abilities boost the attacking STAT ×1.5 (not the base power),
  // exactly where @pkmn/sim applies them (ModifyAtk / ModifySpA).
  const pinch = PINCH_TYPES[id];
  if (pinch && md.type === pinch && attacker.currentHp <= attacker.maxHp / 3) mods.atkStatMult *= 1.5;

  switch (id) {
    case 'hugepower':
    case 'purepower':
      mods.atkStatMult *= 2;
      break;
    case 'guts':
      if (attacker.status.major) mods.atkStatMult *= 1.5;
      break;
    case 'technician':
      if (md.basePower > 0 && md.basePower <= 60) mods.powerMult *= 1.5;
      break;
    case 'ironfist':
      if (md.flags['punch']) mods.powerMult *= IRON_FIST_MULT;
      break;
    case 'strongjaw':
      if (md.flags['bite']) mods.powerMult *= 1.5;
      break;
    case 'megalauncher':
      if (md.flags['pulse']) mods.powerMult *= 1.5;
      break;
    case 'toughclaws':
      if (md.contact) mods.powerMult *= TOUGH_CLAWS_MULT;
      break;
    case 'tintedlens':
      if (effectiveness < 1) mods.finalMult *= 2;
      break;
  }
  return mods;
}

/** Type immunities granted by abilities (the holder's own typing doesn't matter); `absorb` heals ¼ max HP instead. */
const ABILITY_IMMUNITIES: Record<string, { type: string; absorb: boolean }> = {
  levitate: { type: 'Ground', absorb: false },
  flashfire: { type: 'Fire', absorb: false },
  voltabsorb: { type: 'Electric', absorb: true },
  waterabsorb: { type: 'Water', absorb: true },
  stormdrain: { type: 'Water', absorb: false },
  lightningrod: { type: 'Electric', absorb: false },
  motordrive: { type: 'Electric', absorb: false },
  sapsipper: { type: 'Grass', absorb: false },
};

export interface AbilityDefenseMods {
  /** Defending stat multiplier (Marvel Scale, Fur Coat). */
  defStatMult: number;
  /**
   * The attacker's attacking-stat multiplier granted by the *defender's*
   * ability (Thick Fat: ×0.5 on Fire / Ice moves) - exactly where @pkmn/sim
   * applies it (`onSourceModifyAtk` / `onSourceModifySpA`, chainModify(0.5)
   * on the attacker's stat, not ×2 on the defender's).
   */
  atkStatMult: number;
  /** Final damage multiplier (Filter / Solid Rock, Multiscale). */
  finalMult: number;
  /** The move's type is immunized by the ability (Levitate …): the hit lands nowhere. */
  immune: boolean;
  /** An immunity that heals the defender for ¼ max HP instead (Volt Absorb, Water Absorb). */
  absorb: boolean;
}

export function abilityDefenseMods(
  defender: BattlePokemon,
  move: Move,
  effectiveness: number,
): AbilityDefenseMods {
  const mods: AbilityDefenseMods = { defStatMult: 1, atkStatMult: 1, finalMult: 1, immune: false, absorb: false };
  const id = abilityOf(defender);
  if (!id) return mods;
  const md = moveData(move);
  if (!md.damaging) return mods;

  const imm = ABILITY_IMMUNITIES[id];
  if (imm && md.type === imm.type) {
    mods.immune = true;
    mods.absorb = imm.absorb;
  }

  switch (id) {
    case 'thickfat':
      // Halve the attacker's Attack / Sp.Atk against Fire / Ice moves
      // (@pkmn/sim's onSourceModifyAtk / onSourceModifySpA), not double the
      // defender's stat.
      if (md.type === 'Fire' || md.type === 'Ice') mods.atkStatMult *= 0.5;
      break;
    case 'filter':
    case 'solidrock':
      if (effectiveness > 1) mods.finalMult *= 0.75;
      break;
    case 'multiscale':
      if (defender.currentHp === defender.maxHp) mods.finalMult *= 0.5;
      break;
    case 'marvelscale':
      if (defender.status.major) mods.defStatMult *= 1.5;
      break;
    case 'furcoat':
      if (md.category === 'Physical') mods.defStatMult *= 2;
      break;
  }
  return mods;
}

// --- speed ----------------------------------------------------------------

/** Weather-dependent Speed multiplier of an ability (Chlorophyll in sun, Swift Swim in rain, …; Gen 8: ×2). */
export function abilitySpeedMult(mon: BattlePokemon, weather: WeatherKind | null): number {
  const id = abilityOf(mon);
  if (!id) return 1;
  switch (id) {
    case 'chlorophyll':
      return weather === 'sun' ? 2 : 1;
    case 'swiftswim':
      return weather === 'rain' ? 2 : 1;
    case 'sandrush':
      return weather === 'sand' ? 2 : 1;
    case 'slushrush':
      return weather === 'hail' ? 2 : 1;
    case 'quickfeet':
      return mon.status.major ? 1.5 : 1;
    default:
      return 1;
  }
}

// --- end of turn ----------------------------------------------------------

export interface AbilityResidual {
  /** HP delta (positive heals, negative hurts). */
  delta: number;
  /** Heal (Rain Dish, Dry Skin in rain, Ice Body) or hurt (Dry Skin in sun). */
  kind: 'heal' | 'hurt';
}

/** End-of-turn HP change of an ability under `weather` (Rain Dish, Dry Skin, Ice Body), or null. */
export function abilityResidual(mon: BattlePokemon, weather: WeatherKind | null): AbilityResidual | null {
  if (mon.currentHp <= 0) return null;
  const sixteenth = Math.max(1, Math.floor(mon.maxHp / 16));
  switch (abilityOf(mon)) {
    case 'raindish':
      return weather === 'rain' && mon.currentHp < mon.maxHp ? { delta: sixteenth, kind: 'heal' } : null;
    case 'icebody':
      return weather === 'hail' && mon.currentHp < mon.maxHp ? { delta: sixteenth, kind: 'heal' } : null;
    case 'dryskin':
      if (weather === 'rain' && mon.currentHp < mon.maxHp)
        return { delta: Math.max(1, Math.floor(mon.maxHp / 8)), kind: 'heal' };
      if (weather === 'sun') return { delta: -sixteenth, kind: 'hurt' };
      return null;
    default:
      return null;
  }
}
