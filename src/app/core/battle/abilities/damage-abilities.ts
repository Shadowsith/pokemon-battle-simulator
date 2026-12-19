import type { Move } from '../../models/move.model';
import type { AbilityId } from '../../models/ability.model';
import type { BattlePokemon, Boosts } from '../../models/pokemon.model';
import type { WeatherKind } from '../weather';
import type { TerrainKind } from '../field-effects';
import { abilityOf, moveData } from './ability-core';

/**
 * What abilities do to one hit's damage (Gen 8 values, @pkmn/sim's
 * BasePower / ModifyAtk / ModifyDef / ModifyDamage handlers): multipliers
 * the damage calc chains in as exact 4096-based fractions, and the type
 * immunities abilities grant. Pure; the move resolver applies them.
 */

/**
 * Exact 4096-based fractions of @pkmn/sim's chainModify values: Iron Fist,
 * Reckless and the -ate abilities 4915/4096 (×1.2), Tough Claws, Sheer
 * Force, Sand Force and Analytic 5325/4096 (×1.3), the auras 5448/4096
 * (×1.33; 3072/4096 under Aura Break). The damage calc consumes these as
 * 4096 numerators, so they must stay exact multiples of 1/4096.
 */
const X1_2 = 4915 / 4096;
const X1_3 = 5325 / 4096;
const AURA = 5448 / 4096;
const AURA_BROKEN = 3072 / 4096;

/** The pinch abilities: ×1.5 attacking stat of their type at ⅓ max HP or below. */
const PINCH_TYPES: Record<string, string> = {
  blaze: 'Fire',
  overgrow: 'Grass',
  torrent: 'Water',
  swarm: 'Bug',
};

/** Normal moves turn into this type, with ×1.2 power (Gen 7+). */
export const TYPE_CHANGERS: Record<string, string> = {
  pixilate: 'Fairy',
  refrigerate: 'Ice',
  aerilate: 'Flying',
};

/** Moves whose own type rule wins over the -ate abilities and Normalize. */
const KEEP_TYPE = new Set(['judgment', 'naturalgift', 'technoblast', 'weatherball', 'hiddenpower', 'struggle']);

/**
 * The type `attacker`'s ability turns `move` into (Pixilate, Refrigerate,
 * Normalize), or null when it keeps its type. `type` is the move's type
 * before the ability (Weather Ball & co. already decided).
 */
export function abilityMoveType(attacker: BattlePokemon, move: Move, type: string): string | null {
  const id = abilityOf(attacker);
  if (!id || KEEP_TYPE.has(move.showdownId)) return null;
  if (id === 'normalize') return 'Normal';
  const to = TYPE_CHANGERS[id];
  return to && type === 'Normal' ? to : null;
}

/** What the field and the turn add to an ability's decision. */
export interface AbilityDamageContext {
  /** The move's type in this battle (after Weather Ball, Pixilate …). */
  moveType?: string;
  weather?: WeatherKind | null;
  terrain?: TerrainKind | null;
  /** The hit is a critical hit (Sniper, Anger Point). */
  crit?: boolean;
  /** Every other active Pokémon has moved this turn (Analytic). */
  movesLast?: boolean;
  /** The attacker's ability changed the move's type (Pixilate … ×1.2). */
  typeChanged?: boolean;
  /** Fairy Aura / Dark Aura / Aura Break somewhere on the field. */
  auras?: { fairy: boolean; dark: boolean; broken: boolean };
  /** The ability of the partner next to the Pokémon (Plus / Minus, Friend Guard, Flower Gift). */
  allyAbility?: AbilityId | null;
}

export interface AbilityOffenseMods {
  /** Base power multiplier (Technician, Iron Fist, Sheer Force, Reckless …). */
  powerMult: number;
  /** Attacking stat multiplier (Huge Power, Guts, pinch abilities, Hustle …). */
  atkStatMult: number;
  /** Final damage multiplier (Tinted Lens, Sniper). */
  finalMult: number;
  /** STAB multiplier (Adaptability: 2). */
  stab: number;
}

export function abilityOffenseMods(
  attacker: BattlePokemon,
  move: Move,
  effectiveness: number,
  ctx: AbilityDamageContext = {},
): AbilityOffenseMods {
  const mods: AbilityOffenseMods = { powerMult: 1, atkStatMult: 1, finalMult: 1, stab: 1.5 };
  const md = moveData(move);
  if (!md.damaging) return mods;
  const type = ctx.moveType ?? md.type;
  const physical = md.category === 'Physical';
  const sun = ctx.weather === 'sun';

  // The auras touch every Pokémon's Fairy / Dark moves, whatever its own ability.
  if (ctx.auras && ((type === 'Fairy' && ctx.auras.fairy) || (type === 'Dark' && ctx.auras.dark))) {
    mods.powerMult *= ctx.auras.broken ? AURA_BROKEN : AURA;
  }
  // The partner's Plus / Minus and Flower Gift.
  const ally = ctx.allyAbility ?? null;
  if (!physical && (ally === 'plus' || ally === 'minus') && (attacker.ability === 'plus' || attacker.ability === 'minus')) {
    mods.atkStatMult *= 1.5;
  }
  if (physical && sun && ally === 'flowergift') mods.atkStatMult *= 1.5;

  const id = abilityOf(attacker);
  if (!id) return mods;

  // The pinch abilities boost the attacking STAT ×1.5 (not the base power),
  // exactly where @pkmn/sim applies them (ModifyAtk / ModifySpA).
  const pinch = PINCH_TYPES[id];
  if (pinch && type === pinch && attacker.currentHp <= attacker.maxHp / 3) mods.atkStatMult *= 1.5;
  const status = attacker.status.major;

  switch (id) {
    case 'hugepower':
    case 'purepower':
      if (physical) mods.atkStatMult *= 2;
      break;
    case 'guts':
      if (status && physical) mods.atkStatMult *= 1.5;
      break;
    case 'hustle':
      if (physical) mods.atkStatMult *= 1.5;
      break;
    case 'solarpower':
      if (!physical && sun) mods.atkStatMult *= 1.5;
      break;
    case 'flowergift':
      if (physical && sun) mods.atkStatMult *= 1.5;
      break;
    case 'defeatist':
      if (attacker.currentHp <= attacker.maxHp / 2) mods.atkStatMult *= 0.5;
      break;
    case 'slowstart':
      if (physical && (attacker.abilityState?.slowStart ?? 0) > 0) mods.atkStatMult *= 0.5;
      break;
    case 'flashfire':
      if (type === 'Fire' && attacker.abilityState?.flashFire) mods.atkStatMult *= 1.5;
      break;
    case 'technician':
      if (md.basePower > 0 && md.basePower <= 60) mods.powerMult *= 1.5;
      break;
    case 'ironfist':
      if (md.flags['punch']) mods.powerMult *= X1_2;
      break;
    case 'strongjaw':
      if (md.flags['bite']) mods.powerMult *= 1.5;
      break;
    case 'megalauncher':
      if (md.flags['pulse']) mods.powerMult *= 1.5;
      break;
    case 'toughclaws':
      if (md.contact) mods.powerMult *= X1_3;
      break;
    case 'sheerforce':
      if (md.hasSecondaries) mods.powerMult *= X1_3;
      break;
    case 'reckless':
      if (md.recoil) mods.powerMult *= X1_2;
      break;
    case 'sandforce':
      if (ctx.weather === 'sand' && (type === 'Rock' || type === 'Ground' || type === 'Steel')) mods.powerMult *= X1_3;
      break;
    case 'analytic':
      if (ctx.movesLast) mods.powerMult *= X1_3;
      break;
    case 'flareboost':
      if (status === 'brn' && !physical) mods.powerMult *= 1.5;
      break;
    case 'toxicboost':
      if ((status === 'psn' || status === 'tox') && physical) mods.powerMult *= 1.5;
      break;
    case 'pixilate':
    case 'refrigerate':
    case 'aerilate':
    case 'normalize':
      if (ctx.typeChanged) mods.powerMult *= X1_2;
      break;
    case 'adaptability':
      mods.stab = 2;
      break;
    case 'tintedlens':
      if (effectiveness < 1) mods.finalMult *= 2;
      break;
    case 'sniper':
      if (ctx.crit) mods.finalMult *= 1.5;
      break;
  }
  return mods;
}

/**
 * Type immunities granted by abilities (the holder's own typing doesn't
 * matter). `absorb` heals ¼ max HP instead, `boost` raises a stat, and
 * `statusToo` means status moves of the type are soaked up as well (Volt
 * Absorb takes Thunder Wave; Levitate only stops damaging Ground moves).
 */
const ABILITY_IMMUNITIES: Record<string, { type: string; absorb: boolean; boost?: Partial<Boosts>; statusToo: boolean }> = {
  levitate: { type: 'Ground', absorb: false, statusToo: false },
  flashfire: { type: 'Fire', absorb: false, statusToo: true },
  voltabsorb: { type: 'Electric', absorb: true, statusToo: true },
  waterabsorb: { type: 'Water', absorb: true, statusToo: true },
  dryskin: { type: 'Water', absorb: true, statusToo: true },
  stormdrain: { type: 'Water', absorb: false, boost: { spa: 1 }, statusToo: true },
  lightningrod: { type: 'Electric', absorb: false, boost: { spa: 1 }, statusToo: true },
  motordrive: { type: 'Electric', absorb: false, boost: { spe: 1 }, statusToo: true },
  sapsipper: { type: 'Grass', absorb: false, boost: { atk: 1 }, statusToo: true },
};

export interface AbilityDefenseMods {
  /** Defending stat multiplier (Marvel Scale, Fur Coat, Grass Pelt, Flower Gift). */
  defStatMult: number;
  /**
   * The attacker's attacking-stat multiplier granted by the *defender's*
   * ability (Thick Fat ×0.5 on Fire / Ice, Heatproof ×0.5 on Fire) - exactly
   * where @pkmn/sim applies it (`onSourceModifyAtk` / `onSourceModifySpA`).
   */
  atkStatMult: number;
  /** Base power multiplier granted by the defender (Dry Skin: Fire ×1.25). */
  powerMult: number;
  /** Final damage multiplier (Filter / Solid Rock, Multiscale, Friend Guard). */
  finalMult: number;
  /** The move's type is immunized by the ability (Levitate, Wonder Guard …): the hit lands nowhere. */
  immune: boolean;
  /** An immunity that heals the defender for ¼ max HP instead (Volt Absorb, Water Absorb, Dry Skin). */
  absorb: boolean;
  /** An immunity that raises a stat instead (Lightning Rod, Storm Drain, Motor Drive, Sap Sipper). */
  boost?: Partial<Boosts>;
  /** Flash Fire catches the move and powers up its holder's Fire moves. */
  flashFire?: boolean;
}

export function abilityDefenseMods(
  defender: BattlePokemon,
  move: Move,
  effectiveness: number,
  ctx: AbilityDamageContext = {},
): AbilityDefenseMods {
  const mods: AbilityDefenseMods = { defStatMult: 1, atkStatMult: 1, powerMult: 1, finalMult: 1, immune: false, absorb: false };
  const md = moveData(move);
  const type = ctx.moveType ?? md.type;
  const physical = md.category === 'Physical';
  if (md.damaging && ctx.allyAbility === 'friendguard') mods.finalMult *= 0.75;
  if (md.damaging && !physical && ctx.weather === 'sun' && ctx.allyAbility === 'flowergift') mods.defStatMult *= 1.5;
  const id = abilityOf(defender);
  if (!id) return mods;

  const imm = ABILITY_IMMUNITIES[id];
  if (imm && type === imm.type && (md.damaging || (imm.statusToo && md.category === 'Status' && move.showdownId !== 'struggle'))) {
    mods.immune = true;
    mods.absorb = imm.absorb;
    mods.boost = imm.boost;
    mods.flashFire = id === 'flashfire';
  }
  // Wonder Guard: only super-effective attacks land (typeless ones always do).
  if (id === 'wonderguard' && md.category !== 'Status' && type !== '???' && effectiveness <= 1) mods.immune = true;
  if (!md.damaging) return mods;

  switch (id) {
    case 'thickfat':
      // Halve the attacker's Attack / Sp.Atk against Fire / Ice moves
      // (@pkmn/sim's onSourceModifyAtk / onSourceModifySpA), not double the
      // defender's stat.
      if (type === 'Fire' || type === 'Ice') mods.atkStatMult *= 0.5;
      break;
    case 'heatproof':
      if (type === 'Fire') mods.atkStatMult *= 0.5;
      break;
    case 'dryskin':
      if (type === 'Fire') mods.powerMult *= 1.25;
      break;
    case 'filter':
    case 'solidrock':
      if (effectiveness > 1) mods.finalMult *= 0.75;
      break;
    case 'multiscale':
      if (defender.currentHp === defender.maxHp) mods.finalMult *= 0.5;
      break;
    case 'marvelscale':
      if (defender.status.major && physical) mods.defStatMult *= 1.5;
      break;
    case 'furcoat':
      if (physical) mods.defStatMult *= 2;
      break;
    case 'grasspelt':
      if (physical && ctx.terrain === 'grassyterrain') mods.defStatMult *= 1.5;
      break;
    case 'flowergift':
      if (!physical && ctx.weather === 'sun') mods.defStatMult *= 1.5;
      break;
  }
  return mods;
}
