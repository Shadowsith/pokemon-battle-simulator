import type { Move } from '../../models/move.model';
import type { BattlePokemon, StatKey } from '../../models/pokemon.model';
import type { AccuracyMods } from '../../services/damage-calc.service';
import type { WeatherKind } from '../weather';
import { abilityOf, moveData } from './ability-core';

/**
 * Ability rules around the turn (Gen 8 values): entry effects, Speed and
 * priority, accuracy and critical hits, the end-of-turn HP changes and the
 * stat-stage rules (Contrary, Simple, Clear Body …). Pure; the engine and
 * the move resolver apply them and write the log lines.
 */

// --- switch-in ------------------------------------------------------------

export interface EntryAbility {
  /** The weather the ability sets on entry (Drizzle, Drought, Sand Stream, Snow Warning). */
  weather?: WeatherKind;
  /** Stat-stage drop applied to every opposing active Pokémon (Intimidate). */
  statDrop?: { stat: StatKey; delta: number };
}

/** What `mon`'s ability does to the weather / the foes when it enters, or null. */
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

/** Abilities that announce themselves on entry and work passively afterwards. */
export const ANNOUNCED_ON_ENTRY: Record<string, string> = {
  pressure: 'battle.log.ability.pressure',
  moldbreaker: 'battle.log.ability.moldBreaker',
  teravolt: 'battle.log.ability.teravolt',
  turboblaze: 'battle.log.ability.turboblaze',
  unnerve: 'battle.log.ability.unnerve',
  airlock: 'battle.log.ability.airLock',
  cloudnine: 'battle.log.ability.airLock',
  slowstart: 'battle.log.ability.slowStart',
  fairyaura: 'battle.log.ability.fairyAura',
  darkaura: 'battle.log.ability.darkAura',
  aurabreak: 'battle.log.ability.auraBreak',
};

/** Slow Start: turns at half Attack and Speed after entering. */
export const SLOW_START_TURNS = 5;

/** Weather suppressors: while one is active the weather has no effect (it still counts down). */
export const WEATHER_SUPPRESSORS = new Set(['airlock', 'cloudnine']);

// --- speed and priority ---------------------------------------------------

/** Ability Speed multiplier (Chlorophyll in sun, Swift Swim in rain, Quick Feet, Unburden, Slow Start; Gen 8: ×2). */
export function abilitySpeedMult(mon: BattlePokemon, weather: WeatherKind | null): number {
  switch (abilityOf(mon)) {
    case 'chlorophyll':
      return weather === 'sun' ? 2 : 1;
    case 'swiftswim':
      return weather === 'rain' ? 2 : 1;
    case 'sandrush':
      return weather === 'sand' ? 2 : 1;
    case 'slushrush':
      return weather === 'hail' ? 2 : 1;
    case 'quickfeet':
      // Quick Feet also cancels paralysis' halving (Gen 8): ×1.5, and ×2 to undo par's ½.
      return mon.status.major ? (mon.status.major === 'par' ? 3 : 1.5) : 1;
    case 'unburden':
      // The item it entered with is gone (eaten, thrown, knocked off, stolen).
      return mon.abilityState?.heldOnEntry && !mon.item ? 2 : 1;
    case 'slowstart':
      return (mon.abilityState?.slowStart ?? 0) > 0 ? 0.5 : 1;
    default:
      return 1;
  }
}

/**
 * The priority an ability adds to `move` (Prankster +1 on status moves, Gale
 * Wings +1 on Flying moves at full HP - Gen 7+), and Stall's "moves last
 * within its bracket" as -0.1.
 */
export function abilityPriority(mon: BattlePokemon, move: Move, moveType?: string): number {
  const md = moveData(move);
  switch (abilityOf(mon)) {
    case 'prankster':
      return md.category === 'Status' ? 1 : 0;
    case 'galewings':
      return (moveType ?? md.type) === 'Flying' && mon.currentHp >= mon.maxHp ? 1 : 0;
    case 'stall':
      return -0.1;
    default:
      return 0;
  }
}

// --- accuracy and critical hits -------------------------------------------

/**
 * Accuracy modifiers of the attacker's and the defender's ability (Gen 8):
 * Compound Eyes ×1.3, Hustle ×0.8 on physical moves, Victory Star ×1.1,
 * Sand Veil / Snow Cloak ×0.8 in their weather, Tangled Feet ×0.5 while
 * confused, Keen Eye / Unaware ignore evasion, Unaware on the defender
 * ignores accuracy, Wonder Skin caps status moves at 50 %. `defender` is the
 * Mold Breaker view (its breakable ability already removed).
 */
export function abilityAccuracyMods(
  attacker: BattlePokemon,
  defender: BattlePokemon,
  move: Move,
  weather: WeatherKind | null,
  allyAbility: string | null = null,
): AccuracyMods {
  const md = moveData(move);
  const mods: AccuracyMods = { mult: 1 };
  const mult = (x: number) => (mods.mult = (mods.mult ?? 1) * x);
  switch (abilityOf(attacker)) {
    case 'compoundeyes':
      mult(1.3);
      break;
    case 'hustle':
      if (md.category === 'Physical') mult(0.8);
      break;
    case 'victorystar':
      mult(1.1);
      break;
    case 'keeneye':
    case 'unaware':
      mods.ignoreEvasion = true;
      break;
  }
  if (allyAbility === 'victorystar') mult(1.1);
  switch (abilityOf(defender)) {
    case 'sandveil':
      if (weather === 'sand') mult(0.8);
      break;
    case 'snowcloak':
      if (weather === 'hail') mult(0.8);
      break;
    case 'tangledfeet':
      if (defender.status.confusionTurns > 0) mult(0.5);
      break;
    case 'unaware':
      mods.ignoreAccuracy = true;
      break;
    case 'wonderskin':
      mods.statusCap = 0.5;
      break;
  }
  return mods;
}

/** No Guard on either side: every move hits. */
export function noGuard(attacker: BattlePokemon, defender: BattlePokemon): boolean {
  return attacker.ability === 'noguard' || defender.ability === 'noguard';
}

/** Battle Armor / Shell Armor keep critical hits off their holder. */
export function blocksCrits(defender: BattlePokemon): boolean {
  return defender.ability === 'battlearmor' || defender.ability === 'shellarmor';
}

/** Critical-hit stages an ability adds (Super Luck +1). */
export function abilityCritBonus(attacker: BattlePokemon): number {
  return attacker.ability === 'superluck' ? 1 : 0;
}

/** Skill Link: a 2-5 hit move always hits five times. */
export function skillLinkHits(attacker: BattlePokemon, move: Move, rolled: number, multihit: unknown): number {
  return attacker.ability === 'skilllink' && Array.isArray(multihit) ? multihit[1] : rolled;
}

// --- end of turn ----------------------------------------------------------

export interface AbilityResidual {
  /** HP delta (positive heals, negative hurts). */
  delta: number;
  /** Heal (Rain Dish, Dry Skin in rain, Ice Body) or hurt (Dry Skin / Solar Power in sun). */
  kind: 'heal' | 'hurt';
}

/** End-of-turn HP change of an ability under `weather` (Rain Dish, Dry Skin, Ice Body, Solar Power), or null. */
export function abilityResidual(mon: BattlePokemon, weather: WeatherKind | null): AbilityResidual | null {
  if (mon.currentHp <= 0) return null;
  const sixteenth = Math.max(1, Math.floor(mon.maxHp / 16));
  const eighth = Math.max(1, Math.floor(mon.maxHp / 8));
  switch (abilityOf(mon)) {
    case 'raindish':
      return weather === 'rain' && mon.currentHp < mon.maxHp ? { delta: sixteenth, kind: 'heal' } : null;
    case 'icebody':
      return weather === 'hail' && mon.currentHp < mon.maxHp ? { delta: sixteenth, kind: 'heal' } : null;
    case 'dryskin':
      if (weather === 'rain' && mon.currentHp < mon.maxHp) return { delta: eighth, kind: 'heal' };
      // Gen 8 (@pkmn/sim onWeather): ⅛ max HP in sun.
      if (weather === 'sun') return { delta: -eighth, kind: 'hurt' };
      return null;
    case 'solarpower':
      return weather === 'sun' ? { delta: -eighth, kind: 'hurt' } : null;
    default:
      return null;
  }
}

/** Abilities that make their holder immune to sandstorm / hail chip damage. */
export function weatherChipAbilityImmune(mon: BattlePokemon, weather: WeatherKind | null): boolean {
  const id = abilityOf(mon);
  if (id === 'overcoat' || id === 'magicguard') return true;
  if (weather === 'sand') return id === 'sandveil' || id === 'sandrush' || id === 'sandforce';
  if (weather === 'hail') return id === 'icebody' || id === 'snowcloak';
  return false;
}

/** Magic Guard: only direct attacks hurt the holder (no weather, status, hazard, recoil or item chip). */
export function noIndirectDamage(mon: BattlePokemon | null | undefined): boolean {
  return mon?.ability === 'magicguard';
}

/** Moody (Gen 8): +2 in one random stat and -1 in another (never accuracy / evasion). */
export const MOODY_STATS: readonly StatKey[] = ['atk', 'def', 'spa', 'spd', 'spe'];

// --- stat stages ----------------------------------------------------------

/** Contrary inverts every stage change, Simple doubles it. */
export function abilityStageDelta(ability: string | null | undefined, delta: number): number {
  if (ability === 'contrary') return -delta;
  if (ability === 'simple') return delta * 2;
  return delta;
}

/**
 * The stat drops a foe's move or ability may NOT make on `mon` (Clear Body /
 * White Smoke: none at all, Hyper Cutter: Attack, Big Pecks: Defense, Keen
 * Eye: accuracy, Flower Veil on a Grass type: none). Returns the guarded
 * stats, or null when nothing is guarded.
 */
export function guardedStats(mon: BattlePokemon, allyAbility: string | null = null): ReadonlySet<StatKey> | 'all' | null {
  const grass = mon.types.some((t) => t.toLowerCase() === 'grass');
  if ((mon.ability === 'flowerveil' || allyAbility === 'flowerveil') && grass) return 'all';
  switch (abilityOf(mon)) {
    case 'clearbody':
    case 'whitesmoke':
      return 'all';
    case 'hypercutter':
      return new Set<StatKey>(['atk']);
    case 'bigpecks':
      return new Set<StatKey>(['def']);
    case 'keeneye':
      return new Set<StatKey>(['accuracy']);
    default:
      return null;
  }
}

/** Defiant / Competitive: +2 Attack / Sp. Atk after a foe lowered any of the holder's stats. */
export function dropRetort(mon: BattlePokemon): StatKey | null {
  if (mon.ability === 'defiant') return 'atk';
  if (mon.ability === 'competitive') return 'spa';
  return null;
}

/**
 * The stage changes `mon`'s ability makes after a damaging hit from a foe
 * (Justified: Dark → +1 Atk, Rattled: Bug / Dark / Ghost → +1 Spe, Weak
 * Armor: physical → -1 Def +2 Spe (Gen 7+), Steadfast: flinch → +1 Spe is
 * handled at the flinch). Anger Point's crit → +12 Atk is in `crit`.
 */
export function hitStatReaction(mon: BattlePokemon, move: Move, moveType: string, crit: boolean): Partial<Record<StatKey, number>> | null {
  const md = moveData(move);
  switch (abilityOf(mon)) {
    case 'justified':
      return moveType === 'Dark' ? { atk: 1 } : null;
    case 'rattled':
      return moveType === 'Bug' || moveType === 'Dark' || moveType === 'Ghost' ? { spe: 1 } : null;
    case 'weakarmor':
      return md.category === 'Physical' ? { def: -1, spe: 2 } : null;
    case 'angerpoint':
      return crit ? { atk: 12 } : null;
    default:
      return null;
  }
}
