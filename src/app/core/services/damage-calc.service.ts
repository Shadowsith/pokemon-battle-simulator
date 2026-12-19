import { Injectable } from '@angular/core';
import { Dex, StatsTable } from '@pkmn/sim';
import { BattlePokemon } from '../models/pokemon.model';
import { BattleStatId, NatureId, applyNature } from '../models/nature.model';
import { Move } from '../models/move.model';
import { accuracyStageMultiplier, stageMultiplier } from './stat-change.service';
import { accuracyMult, speedMult } from '../battle/item-effects';
import { abilitySpeedMult } from '../battle/ability-effects';
import { Rng } from '../battle/engine/rng';
import { MOVE_DEX } from '../battle/move-dex';
import { dexTypes, effectivenessExponent } from '../battle/move-type-rules';
import { NOMINAL_VARIABLE_POWER, fixedDamage, hasFixedDamage, isReactiveDamage, hasVariablePower, variablePower } from '../battle/variable-power';
import {
  WeatherKind,
  rockSpdMult,
  weatherAccuracy,
  weatherDamageMult,
  weatherHealFraction,
} from '../battle/weather';

/** Every Pokémon in this simulator is level 100. */
const LEVEL = 100;
const NEUTRAL_IV = 31;
const NEUTRAL_EV = 0;

/**
 * Self-heal moves whose amount depends on the weather (½ HP under clear sky,
 * ⅔ in sun, ¼ in other weather — see weather.ts).
 */
const WEATHER_HEAL_MOVES = new Set(['moonlight', 'synthesis', 'morningsun']);

/** Two-turn moves whose user disappears and is (mostly) untargetable turn 1. */
const SEMI_INVULN = new Set(['fly', 'dig', 'bounce', 'dive', 'skydrop', 'shadowforce', 'phantomforce']);

/**
 * The Gen 5+ damage chain works on integers, truncating at every step, exactly
 * like @pkmn/sim (`battle.trunc` is `>>> 0`, a floor for our positive values).
 */
const tr = Math.floor;

/**
 * Snap a multiplier float to its 4096-based numerator (@pkmn/sim's modifier
 * representation). Every multiplier this engine hands in - item, ability and
 * weather multipliers, screens, spread - is an exact multiple of 1/4096, so
 * this recovers the numerator without floating-point error; a product of two
 * such fractions snaps to the sim's chained numerator ((a*b + 0x800) >> 12).
 */
const numerator4096 = (mult: number): number => tr(mult * 4096 + 0.5);

/** @pkmn/sim's `chainModify` step: M'' = (M * M' + 0x800) >> 12. */
const chainNumerator = (prev: number, next: number): number => tr((prev * next + 2048) / 4096);

/**
 * @pkmn/sim's `modify()`: the value times a 4096-based numerator, rounded the
 * way the sim rounds it (its "pokeRound" - exact halves land on the lower
 * neighbor, unlike Math.round).
 */
const pokeRound = (value: number, numerator: number): number =>
  tr((tr(value * numerator) + 2047) / 4096);

/** A stat after its stage multiplier, truncated the way @pkmn/sim truncates it. */
function applyStage(stat: number, stage: number): number {
  return stage >= 0 ? tr((stat * (2 + stage)) / 2) : tr((stat * 2) / (2 - stage));
}

export type Recovery = { amount: number; kind: 'drain' | 'selfHeal' | 'none' };
export type SelfDamage = { amount: number; kind: 'recoil' | 'selfKo' | 'none' };

/**
 * Doubles damage modifiers for one hit. Every multiplier is consumed as a
 * 4096-based fraction exactly like @pkmn/sim's modifiers: the values are
 * (products of) exact multiples of 1/4096 (1.5 = 6144/4096, 0.5 = 2048/4096,
 * Life Orb 5324/4096, ...), snapped to their numerator and chained with the
 * sim's chainModify arithmetic at the right point of the damage chain.
 */
export interface DamageMods {
  /** The move hits more than one target this turn (0.75× = 3072/4096). */
  spread?: boolean;
  /** The user's partner used Helping Hand on it this turn (1.5× power). */
  helpingHand?: boolean;
  /** Exact damage dealt (reactive moves: Counter, Mirror Coat, Metal Burst); type immunity still applies. */
  fixedDamage?: number;
  /** Exact base power before modifiers (Spit Up: 100 per Stockpile layer). */
  basePower?: number;
  /** The move's type when it differs from the data (Natural Gift takes the berry's type). */
  moveType?: string;
  /** Held-item / ability multipliers (item-effects.ts, ability-effects.ts); all default to 1. */
  powerMult?: number;
  atkStatMult?: number;
  defStatMult?: number;
  finalMult?: number;
  /**
   * Critical hit (Gen 6+): ×1.5 damage, the attacker's negative offensive
   * stage and the defender's positive defensive stage are ignored.
   */
  crit?: boolean;
  /**
   * Damage multiplier of the screen standing on the defender's side
   * (Reflect / Light Screen: ½ singles, 2732/4096 doubles, Gen 8). The
   * caller passes 1 for a critical hit - crits ignore screens.
   */
  screen?: number;
  /** The weather on the field (sun / rain boost or weaken Fire / Water; sandstorm gives Rock-types ×1.5 SpD). */
  weather?: WeatherKind | null;
  /** The defender is grounded (Gravity, Smack Down, Ingrain): Ground moves hit its Flying type. */
  groundsTarget?: boolean;
  /** Wonder Room: the defender's raw Defense and Sp. Def trade places. */
  wonderRoom?: boolean;
  /** STAB multiplier when the move shares a type with the attacker (Adaptability: 2; default 1.5). */
  stab?: number;
  /** Unaware on the defender: the attacker's offensive stage is ignored. */
  ignoreAtkStage?: boolean;
  /** Unaware on the attacker: the defender's defensive stage is ignored. */
  ignoreDefStage?: boolean;
  /** Scrappy: Normal and Fighting moves hit Ghost types (neutral on the Ghost part). */
  scrappy?: boolean;
}

/** Accuracy modifiers from abilities (Compound Eyes, Hustle, No Guard, Keen Eye, Unaware …). */
export interface AccuracyMods {
  /** Multiplier on the final hit chance (Compound Eyes 1.3, Hustle 0.8, Sand Veil 0.8 …). */
  mult?: number;
  /** The defender's evasion stage is ignored (Keen Eye, Unaware on the attacker). */
  ignoreEvasion?: boolean;
  /** The attacker's accuracy stage is ignored (Unaware on the defender). */
  ignoreAccuracy?: boolean;
  /** Wonder Skin: a status move's accuracy is capped at 50 %. */
  statusCap?: number;
}

/** Ground moves against a grounded Pokémon (or Thousand Arrows) ignore its Flying type. */
function groundedTypes(types: string[], moveType: string, grounded: boolean): string[] {
  if (moveType !== 'Ground' || !grounded || !types.includes('Flying')) return types;
  const rest = types.filter((t) => t !== 'Flying');
  return rest.length ? rest : ['Normal'];
}

/** Heavy Metal doubles a Pokémon's weight, Light Metal halves it (never below 0.1 kg). */
function abilityWeight(mon: BattlePokemon, kg: number): number {
  if (mon.ability === 'heavymetal') return kg * 2;
  if (mon.ability === 'lightmetal') return Math.max(0.1, Math.floor(kg * 5) / 10);
  return kg;
}

/** Scrappy: a Normal or Fighting move treats a Ghost defender as if it had no Ghost type. */
function scrappyTypes(types: string[], moveType: string, scrappy: boolean): string[] {
  if (!scrappy || (moveType !== 'Normal' && moveType !== 'Fighting') || !types.includes('Ghost')) return types;
  return types.filter((t) => t !== 'Ghost');
}

/**
 * Gen 7/8 critical-hit chance denominators, indexed by crit ratio:
 * ratio 1 (a normal move) → 1/24, 2 (high-crit move or +1 stage) → 1/8,
 * 3 → 1/2, 4 → always. Index 0 never crits (only a move explicitly flagged
 * `critRatio: 0`). Same table as @pkmn/sim's `critMult` for gen >= 7.
 */
const CRIT_CHANCE = [0, 24, 8, 2, 1];

/**
 * Standard Pokémon stat formula (no EVs, max IVs) - identical to @pkmn/sim's
 * own `spreadModify` for a neutral nature, so a level-100 result matches the
 * simulator. Non-HP stats then get the nature modifier applied
 * (`floor(floor(stat × 110) / 100)` / `× 90`, same as @pkmn/sim's
 * `Battle.statModify`); HP is never nature-affected.
 */
function calcStat(base: number, isHp: boolean, nature?: NatureId, statId?: BattleStatId): number {
  const core = Math.floor(((2 * base + NEUTRAL_IV + Math.floor(NEUTRAL_EV / 4)) * LEVEL) / 100);
  const stat = isHp ? core + LEVEL + 10 : core + 5;
  return isHp || !statId ? stat : applyNature(stat, nature, statId);
}

/**
 * Computes real damage via @pkmn/sim's bundled Gen data (species base stats, move
 * power/category/type, type chart) using the standard damage formula, against the
 * defender's real level-100 HP total.
 */
/** The damage formula's random factor: 85-100 %, in whole percent steps. */
export function damageRoll(rng: Rng): number {
  return (85 + Math.floor(rng() * 16)) / 100;
}

@Injectable({ providedIn: 'root' })
export class DamageCalcService {
  private speciesByDexId: Map<number, { baseStats: StatsTable; types: string[]; weightkg: number }> | null = null;
  private readonly ppByMove = new Map<string, number>();

  /** The level every Pokémon in this simulator is set to. */
  readonly level = LEVEL;

  /**
   * A species' real max HP at {@link level} (31 IVs, 0 EVs, from its @pkmn/sim
   * base HP stat) - the value the HP bar is denominated in. Falls back to 100
   * for an unknown dex id.
   */
  hpStat(dexId: number): number {
    const species = this.lookupSpecies(dexId);
    return species ? calcStat(species.baseStats['hp'], true) : 100;
  }

  /** A species' base Attack stat (Beat Up's power), 0 for an unknown dex id. */
  baseAttack(dexId: number): number {
    return this.lookupSpecies(dexId)?.baseStats['atk'] ?? 0;
  }

  /**
   * A species' full battle stat line at {@link level} (atk/def/spa/spd/spe + hp),
   * nature-adjusted (31 IVs, 0 EVs). HP is never nature-affected. Callers that
   * don't know a nature stay neutral.
   */
  statLine(dexId: number, nature?: NatureId): StatsTable | null {
    const species = this.lookupSpecies(dexId);
    if (!species) return null;
    return {
      hp: calcStat(species.baseStats['hp'], true),
      atk: calcStat(species.baseStats['atk'], false, nature, 'atk'),
      def: calcStat(species.baseStats['def'], false, nature, 'def'),
      spa: calcStat(species.baseStats['spa'], false, nature, 'spa'),
      spd: calcStat(species.baseStats['spd'], false, nature, 'spd'),
      spe: calcStat(species.baseStats['spe'], false, nature, 'spe')
    };
  }

  /** Base PP of a move (no PP Ups), from @pkmn/sim. Cached. */
  maxPp(move: Move): number {
    const cached = this.ppByMove.get(move.showdownId);
    if (cached !== undefined) return cached;
    const pp = MOVE_DEX.moves.get(move.showdownId)?.pp || 1;
    this.ppByMove.set(move.showdownId, pp);
    return pp;
  }

  /** Priority bracket of a move (Quick Attack +1, Roar -6, most moves 0). */
  movePriority(move: Move): number {
    return MOVE_DEX.moves.get(move.showdownId)?.priority ?? 0;
  }

  /** A move's base power from @pkmn/sim (0 for status / fixed-damage moves). */
  basePower(move: Move): number {
    const bp = MOVE_DEX.moves.get(move.showdownId)?.basePower ?? 0;
    // Weight / speed / HP based moves are 0 in the data: nominal power without a battle.
    return bp || (hasVariablePower(move.showdownId) || hasFixedDamage(move.showdownId) || isReactiveDamage(move.showdownId) ? NOMINAL_VARIABLE_POWER : 0);
  }

  /** Does the move deal fixed damage (Seismic Toss, Super Fang, OHKO moves …) instead of using the formula? */
  isFixedDamage(move: Move): boolean {
    return hasFixedDamage(move.showdownId) || isReactiveDamage(move.showdownId);
  }

  private powerContext(attacker: BattlePokemon, defender: BattlePokemon) {
    const a = this.lookupSpecies(attacker.dexId);
    const d = this.lookupSpecies(defender.dexId);
    if (!a || !d) return null;
    return {
      // Autotomize sheds 100 kg per use, down to 0.1 kg.
      userWeightKg: abilityWeight(attacker, Math.max(0.1, a.weightkg - (attacker.weightLossKg ?? 0))),
      targetWeightKg: abilityWeight(defender, Math.max(0.1, d.weightkg - (defender.weightLossKg ?? 0))),
      userSpeed: this.effectiveSpeed(attacker),
      targetSpeed: this.effectiveSpeed(defender),
      userHp: attacker.currentHp,
      userMaxHp: attacker.maxHp,
      targetHp: defender.currentHp,
      targetMaxHp: defender.maxHp,
      targetPositiveBoosts: Object.values(defender.boosts).reduce((n, b) => n + Math.max(0, b), 0),
    };
  }

  /** The move's power in this duel (variable-power moves computed, others from the data). */
  powerAgainst(move: Move, attacker: BattlePokemon, defender: BattlePokemon): number {
    const data = MOVE_DEX.moves.get(move.showdownId);
    if (data?.basePower) return data.basePower;
    const ctx = this.powerContext(attacker, defender);
    return (ctx && variablePower(move.showdownId, ctx)) ?? 0;
  }

  /**
   * A move's base accuracy as a 0-1 fraction. Never-miss moves (Swift, Aerial
   * Ace, Aura Sphere, most self-targeted status moves) report 1.
   */
  accuracy(move: Move): number {
    const acc = MOVE_DEX.moves.get(move.showdownId)?.accuracy;
    return typeof acc === 'number' ? acc / 100 : 1;
  }

  /**
   * Chance (0-1) that `move` connects: its base accuracy scaled by the gap
   * between the attacker's accuracy stage and the defender's evasion stage
   * (Sand-Attack, Double Team, …), with the weather override applied
   * (Thunder / Hurricane never miss in rain, Blizzard never misses in hail).
   * Never-miss moves always return 1.
   */
  hitChance(
    move: Move,
    attacker: BattlePokemon,
    defender: BattlePokemon,
    weather: WeatherKind | null = null,
    gravity = false,
    ability: AccuracyMods = {},
  ): number {
    const override = weatherAccuracy(move, weather);
    const md = MOVE_DEX.moves.get(move.showdownId);
    const acc = md?.accuracy;
    let base = override ?? (typeof acc === 'number' ? acc / 100 : 1);
    if (ability.statusCap !== undefined && md?.category === 'Status' && typeof acc === 'number') {
      base = Math.min(base, ability.statusCap);
    }
    if (base >= 1) return 1;
    // Sacred Sword / Chip Away ignore the target's evasion stage.
    const evasion = md?.ignoreEvasion || ability.ignoreEvasion ? 0 : defender.boosts.evasion;
    const stage = (ability.ignoreAccuracy ? 0 : attacker.boosts.accuracy) - evasion;
    const item = accuracyMult(attacker, defender); // Wide Lens / Bright Powder
    const field = gravity ? 5 / 3 : 1; // Gravity raises every move's accuracy by 5/3
    return Math.max(0, Math.min(1, base * accuracyStageMultiplier(stage) * item * field * (ability.mult ?? 1)));
  }

  /** Roll {@link hitChance}: `true` when the move lands this time. */
  rollHit(
    move: Move,
    attacker: BattlePokemon,
    defender: BattlePokemon,
    rng: Rng = Math.random,
    weather: WeatherKind | null = null,
    gravity = false,
    ability: AccuracyMods = {},
  ): boolean {
    return rng() < this.hitChance(move, attacker, defender, weather, gravity, ability);
  }

  /**
   * The move's own critical-hit ratio: 1 for a normal move, 2 for a
   * high-crit move (Slash, Stone Edge, Cross Chop …), 3 for
   * 10 000 000 Volt Thunderbolt. @pkmn/sim's move data defaults this to 1.
   */
  baseCritRatio(move: Move): number {
    return MOVE_DEX.moves.get(move.showdownId)?.critRatio ?? 1;
  }

  /**
   * Critical-hit ratio after stage bonuses, clamped to 0-4 like @pkmn/sim's
   * `ModifyCritRatio` clamp: Focus Energy adds 2 stages (Gen 6+), Scope Lens
   * and Razor Claw 1 each. Use {@link CRIT_CHANCE} to turn it into a chance.
   */
  critRatio(move: Move, bonusStages = 0): number {
    return Math.max(0, Math.min(4, this.baseCritRatio(move) + bonusStages));
  }

  /** Moves that always crit (Storm Throw, Frost Breath, Wicked Blow …). */
  willCrit(move: Move): boolean {
    return !!MOVE_DEX.moves.get(move.showdownId)?.willCrit;
  }

  /**
   * Multi-hit data of a move from @pkmn/sim: a number (fixed hits, e.g. Double
   * Kick = 2) or [min, max] (variable, e.g. Bullet Seed = [2, 5]). undefined
   * for single-hit moves.
   */
  multihit(move: Move): number | [number, number] | undefined {
    return MOVE_DEX.moves.get(move.showdownId)?.multihit as number | [number, number] | undefined;
  }

  /**
   * Roll how many times a multi-hit move hits, Gen 5+ distribution:
   * [2, 5] moves → 35 % 2, 35 % 3, 15 % 4, 15 % 5 (out of 100).
   * A fixed number (2, 3, 10) is returned as-is. Single-hit moves return 1.
   */
  rollHitCount(move: Move, rng: Rng = Math.random): number {
    const mh = this.multihit(move);
    if (!mh) return 1;
    if (typeof mh === 'number') return mh;
    if (mh[0] === 2 && mh[1] === 5) {
      // Gen 5+: 35-35-15-15 out of 100 for 2-3-4-5 hits
      const roll = Math.floor(rng() * 100);
      if (roll < 35) return 2;
      if (roll < 70) return 3;
      if (roll < 85) return 4;
      return 5;
    }
    // Other ranges: uniform between min and max inclusive
    return mh[0] + Math.floor(rng() * (mh[1] - mh[0] + 1));
  }

  /**
   * Roll a critical hit, Gen 7/8 rates (see {@link CRIT_CHANCE}):
   * ratio 1 → 1/24, 2 → 1/8, 3 → 1/2, 4 → always. Always-crit moves
   * return true without spending an RNG value.
   */
  rollCrit(move: Move, bonusStages = 0, rng: Rng = Math.random): boolean {
    if (this.willCrit(move)) return true;
    const denom = CRIT_CHANCE[this.critRatio(move, bonusStages)];
    return denom > 0 && rng() * denom < 1;
  }

  /**
   * HP a "crash damage" move (Jump Kick, Hi Jump Kick) costs its user when it
   * misses: half the user's max HP (Gen 6+ / Gen 8). 0 for every other move.
   */
  crashDamage(move: Move, user: BattlePokemon): number {
    return MOVE_DEX.moves.get(move.showdownId)?.hasCrashDamage ? Math.floor(user.maxHp / 2) : 0;
  }

  /**
   * Type-effectiveness multiplier of a damaging move against `defender`:
   * 0 (immune), 0.25, 0.5, 1, 2 or 4. Status / no-power moves report 1, and a
   * typeless move ('???' - Struggle) is always neutral.
   */
  effectiveness(move: Move, defender: BattlePokemon, typeOverride?: string, grounded = false, scrappy = false): number {
    const moveData = MOVE_DEX.moves.get(move.showdownId);
    if (!moveData?.exists || moveData.category === 'Status' || !this.basePower(move)) return 1;
    if (this.moveType(move, moveData) === '???') return 1;
    const own = this.battleTypes(defender);
    if (!own) return 1;
    const type = typeOverride ?? moveData.type;
    const types = scrappyTypes(groundedTypes(own, type, grounded || moveData.id === 'thousandarrows'), type, scrappy);
    if (!Dex.getImmunity(type, types)) return 0;
    return Math.pow(2, effectivenessExponent(moveData.id, type, types));
  }

  /** Physical / Special / Status as the move data says. */
  categoryOf(move: Move): 'Physical' | 'Special' | 'Status' {
    return (MOVE_DEX.moves.get(move.showdownId)?.category as 'Physical' | 'Special' | 'Status') ?? 'Status';
  }

  /** A non-damaging status move (Swords Dance, Toxic, Thunder Wave …). */
  isStatusMove(move: Move): boolean {
    return MOVE_DEX.moves.get(move.showdownId)?.category === 'Status';
  }

  /** Two-turn move (Solar Beam, Fly, Dig, Sky Attack …): charges turn 1, hits turn 2. */
  isChargeMove(move: Move): boolean {
    return !!MOVE_DEX.moves.get(move.showdownId)?.flags?.['charge'];
  }

  /**
   * Recharge move (Hyper Beam, Giga Impact, Blast Burn, Hydro Cannon, Frenzy
   * Plant, Rock Wrecker, Roar of Time): hits on the turn it is used, then the
   * user must spend the following turn recharging and cannot act.
   */
  needsRecharge(move: Move): boolean {
    return !!MOVE_DEX.moves.get(move.showdownId)?.flags?.['recharge'];
  }

  /** The subset of two-turn moves where the user vanishes and dodges attacks turn 1. */
  isSemiInvulnMove(move: Move): boolean {
    return SEMI_INVULN.has(move.showdownId);
  }

  /**
   * Effective Speed used for turn order: base Speed stat, scaled by the Speed
   * stage, halved while paralysed (Gen 7+ / Gen 8 mechanics — Gen 1-6 quartered),
   * times the held item's and the ability's multiplier (Chlorophyll in sun …).
   */
  effectiveSpeed(mon: BattlePokemon, weather: WeatherKind | null = null): number {
    const species = this.statSpecies(mon);
    if (!species) return 0;
    let spe =
      calcStat(species.baseStats['spe'], false, this.statNature(mon), 'spe') *
      stageMultiplier(mon.boosts.spe) *
      speedMult(mon) *
      abilitySpeedMult(mon, weather);
    if (mon.status.major === 'par') spe *= 0.5;
    return spe;
  }

  /**
   * A move's damage-relevant type: '???' for a typeless move (Struggle is
   * typeless - neutral effectiveness, no STAB, hits Ghost-types), the @pkmn/sim
   * type otherwise. The move model's own type wins when it is the typeless
   * marker, because the raw dex entry still carries the old typed value;
   * Struggle is also typeless per @pkmn/sim's own onModifyMove, which the
   * engine resolves like any other move off its library entry.
   */
  private moveType(move: Move, moveData: { id?: string; type?: string }): string {
    const modelType = (move as { type?: string }).type;
    if (modelType === '???' || modelType === '??') return '???';
    if (moveData.id === 'struggle') return '???';
    return moveData.type ?? '???';
  }

  calculateDamage(
    attacker: BattlePokemon,
    defender: BattlePokemon,
    move: Move,
    mods: DamageMods = {},
    randomFactor = damageRoll(Math.random)
  ): number {
    const moveData = MOVE_DEX.moves.get(move.showdownId);
    if (!moveData?.exists || !this.basePower(move)) return 0;

    const attackerSpecies = this.statSpecies(attacker);
    const defenderSpecies = this.statSpecies(defender);
    const attackerTypes = this.battleTypes(attacker);
    const ownDefenderTypes = this.battleTypes(defender);
    if (!attackerSpecies || !defenderSpecies || !attackerTypes || !ownDefenderTypes) return 0;

    const moveType = mods.moveType ?? this.moveType(move, moveData);
    const defenderTypes = scrappyTypes(
      groundedTypes(ownDefenderTypes, moveType, !!mods.groundsTarget || moveData.id === 'thousandarrows'),
      moveType,
      !!mods.scrappy,
    );
    if (!Dex.getImmunity(moveType, defenderTypes)) return 0;

    // Counter / Mirror Coat / Metal Burst: the resolver passes the damage to return.
    if (mods.fixedDamage !== undefined) return mods.fixedDamage;
    // Fixed-damage moves skip the formula and every modifier.
    if (hasFixedDamage(move.showdownId)) {
      const ctx = this.powerContext(attacker, defender);
      const roll = Math.min(1, Math.max(0, (randomFactor - 0.85) / 0.15));
      return ctx ? Math.max(0, fixedDamage(move.showdownId, ctx, roll) ?? 0) : 0;
    }

    const isPhysical = moveData.category === 'Physical';
    const atkKey = isPhysical ? 'atk' : 'spa';
    // Psyshock / Psystrike / Secret Sword: a special move that hits Defense.
    const defKey = moveData.overrideDefensiveStat === 'def' ? 'def' : isPhysical ? 'def' : 'spd';
    // Foul Play: the target's own Attack and Attack stage strike it.
    const offense = moveData.overrideOffensivePokemon === 'target' ? defender : attacker;
    // A critical hit ignores the attacker's negative offensive stage and the
    // defender's positive defensive stage (Gen 8); screens are handled via
    // mods.screen (the caller passes 1 on a crit - crits ignore screens).
    // Sacred Sword / Chip Away ignore the defender's stages altogether.
    const rawAtkStage = mods.ignoreAtkStage ? 0 : offense.boosts[atkKey];
    const atkStage = mods.crit ? Math.max(0, rawAtkStage) : rawAtkStage;
    const defStage = moveData.ignoreDefensive || mods.ignoreDefStage
      ? 0
      : mods.crit
        ? Math.min(0, defender.boosts[defKey])
        : defender.boosts[defKey];
    // Wonder Room swaps the raw Defense and Sp. Def (the stages stay put).
    const rawDefKey = mods.wonderRoom ? (defKey === 'def' ? 'spd' : 'def') : defKey;
    const stagedAtk = applyStage(this.battleStat(offense, atkKey) || 1, atkStage);
    const stagedDef = applyStage(this.battleStat(defender, rawDefKey) || 1, defStage);
    // Stat modifiers (Choice Band / Specs, Huge Power, Assault Vest, Eviolite,
    // Marvel Scale, Fur Coat) chain into one 4096-based modifier applied to
    // the stat with the sim's rounding, before the integer base damage.
    const attackStat = pokeRound(stagedAtk, numerator4096(mods.atkStatMult ?? 1));
    // Sandstorm raises a Rock-type's Special Defense ×1.5 (Gen 8) - @pkmn/sim
    // applies that as its own pokeRound on the raw stat first (priority 10),
    // then the other stat modifiers chain on top.
    const rockSpd = defKey === 'spd' && rockSpdMult(mods.weather ?? null, defenderTypes) !== 1;
    const rawDefense = rockSpd ? pokeRound(stagedDef, 6144) : stagedDef;
    const defenseStat = pokeRound(rawDefense, numerator4096(mods.defStatMult ?? 1));

    // Base power modifiers (gems 5325/4096, type boosters / Muscle Band,
    // Technician / Iron Fist, Helping Hand ×1.5) chain into one modifier and
    // round into the integer base power (@pkmn/sim's BasePower event).
    const powerNum = chainNumerator(mods.helpingHand ? 6144 : 4096, numerator4096(mods.powerMult ?? 1));
    const power = pokeRound(Math.max(1, mods.basePower ?? this.powerAgainst(move, attacker, defender)), powerNum);

    // Integer base damage, truncated after every step (Gen 5+):
    // tr(tr(tr(tr(2*L/5+2) * bp * atk) / def) / 50)
    let damage = tr(tr(tr(tr(2 * LEVEL / 5 + 2) * power * attackStat) / defenseStat) / 50) + 2;
    // Spread (doubles): pokeRound ×3072/4096 into the integer base.
    if (mods.spread) damage = pokeRound(damage, 3072);
    // Weather: sun ×1.5 Fire / ×0.5 Water, rain the reverse (Gen 8), poked
    // into the integer base before the crit and the roll.
    const weatherNum = numerator4096(weatherDamageMult(mods.weather ?? null, moveType));
    if (weatherNum !== 4096) damage = pokeRound(damage, weatherNum);
    // Critical hits deal 1.5× (Gen 6+), truncated before the roll.
    if (mods.crit) damage = tr(damage * 1.5);
    // The random roll on the integer base: tr(tr(base*(100-r))/100), with the
    // whole-percent factor our damageRoll / randomFactor carries.
    damage = tr((damage * Math.round(randomFactor * 100)) / 100);
    // STAB: pokeRound ×6144/4096 - never for a typeless move.
    if (moveType !== '???' && attackerTypes.includes(moveType)) {
      damage = pokeRound(damage, numerator4096(mods.stab ?? 1.5));
    }
    // Type effectiveness: ×2 per super-effective step, tr(÷2) per resist step.
    const typeMod = moveType === '???' ? 0 : effectivenessExponent(moveData.id, moveType, defenderTypes);
    for (let i = 0; i < typeMod; i++) damage *= 2;
    for (let i = 0; i > typeMod; i--) damage = tr(damage / 2);
    // A burned attacker's physical moves deal half (pokeRound ×2048/4096) -
    // except with Guts or Facade (Gen 8). Burn still applies to crits.
    const burn =
      attacker.status.major === 'brn' &&
      isPhysical &&
      attacker.ability !== 'guts' &&
      moveData.id !== 'facade';
    if (burn) damage = pokeRound(damage, 2048);
    // Final modifiers (screens 2048/4096 or 2732/4096, Life Orb 5324/4096,
    // Expert Belt 4915/4096, resist berries 2048/4096, ability finals) chain
    // into one 4096-based modifier like @pkmn/sim's chainModify, then the
    // minimum-1 check and the 16-bit truncation end the chain.
    const finalNum = chainNumerator(numerator4096(mods.finalMult ?? 1), numerator4096(mods.screen ?? 1));
    damage = pokeRound(damage, finalNum);
    if (!damage) return 1;
    return damage % 65536;
  }

  /**
   * HP the move restores to its **user**, in the app's 0-100 HP units, using
   * @pkmn/sim move data:
   *  - `drain` moves (Giga Drain, Drain Punch, Absorb, Leech Life, Horn Leech,
   *    Mega Drain, Dream Eater) heal half the damage dealt;
   *  - `heal` moves (Recover, Roost, Soft-Boiled, Milk Drink, Slack Off, Heal
   *    Order) heal a fixed fraction of max HP;
   *  - Moonlight / Synthesis / Morning Sun heal a weather-scaled fraction
   *    (½ clear, ⅔ sun, ¼ otherwise — `weather`);
   *  - Rest fully restores; Wish is applied immediately here.
   * `amount` is already clamped to the missing HP.
   */
  calculateRecovery(move: Move, user: BattlePokemon, damageDealt: number, weather: WeatherKind | null = null): Recovery {
    const md = MOVE_DEX.moves.get(move.showdownId);
    if (!md?.exists) return { amount: 0, kind: 'none' };

    const missing = Math.max(0, user.maxHp - user.currentHp);
    const clamp = (n: number) => Math.max(0, Math.min(missing, n));

    if (md.drain && damageDealt > 0) {
      const raw = Math.round((damageDealt * md.drain[0]) / md.drain[1]);
      return { amount: Math.min(missing, Math.max(1, raw)), kind: 'drain' };
    }

    if (md.heal) {
      return { amount: clamp(Math.round((user.maxHp * md.heal[0]) / md.heal[1])), kind: 'selfHeal' };
    }

    if (WEATHER_HEAL_MOVES.has(md.id)) {
      // ½ under clear sky, ⅔ in sun, ¼ in rain / sandstorm / hail (Gen 8).
      return { amount: clamp(Math.round(user.maxHp * weatherHealFraction(weather))), kind: 'selfHeal' };
    }

    if (md.id === 'wish') {
      return { amount: clamp(Math.round(user.maxHp * 0.5)), kind: 'selfHeal' };
    }

    if (md.id === 'rest') {
      return { amount: missing, kind: 'selfHeal' };
    }

    // Heal-flag moves we don't model (Healing Wish, Lunar Dance, Heal Pulse,
    // Swallow): report as a self-heal so messaging reads "but it failed".
    if (md.flags?.heal) return { amount: 0, kind: 'selfHeal' };

    return { amount: 0, kind: 'none' };
  }

  /**
   * HP the move costs its **user** right after it connects:
   *  - recoil moves (Brave Bird, Flare Blitz, Volt Tackle, Double-Edge, Wood
   *    Hammer, Take Down, Head Smash, Submission, Wild Charge, Head Charge)
   *    cost a fraction of the damage dealt (rounded, min 1);
   *  - self-KO moves (Explosion, Self-Destruct, Memento, Final Gambit, …) make
   *    the user faint.
   * `amount` is clamped to the user's current HP. Jump Kick / Hi Jump Kick
   * crash damage on a miss is handled separately by {@link crashDamage}.
   */
  calculateSelfDamage(move: Move, user: BattlePokemon, damageDealt: number): SelfDamage {
    const md = MOVE_DEX.moves.get(move.showdownId);
    if (!md?.exists) return { amount: 0, kind: 'none' };

    if (md.selfdestruct) return { amount: user.currentHp, kind: 'selfKo' };

    if (md.recoil && damageDealt > 0) {
      const raw = Math.max(1, Math.round((damageDealt * md.recoil[0]) / md.recoil[1]));
      return { amount: Math.min(user.currentHp, raw), kind: 'recoil' };
    }

    if (md.struggleRecoil) {
      const raw = Math.max(1, Math.round(user.maxHp / 4));
      return { amount: Math.min(user.currentHp, raw), kind: 'recoil' };
    }

    return { amount: 0, kind: 'none' };
  }

  /** Damage a confused Pokémon does to itself: a 40-BP typeless physical hit. */
  confusionSelfDamage(mon: BattlePokemon, rng: Rng = Math.random): number {
    const species = this.statSpecies(mon);
    if (!species) return Math.max(1, Math.round(mon.maxHp * 0.1));
    const atk = calcStat(species.baseStats['atk'], false, this.statNature(mon), 'atk');
    const def = calcStat(species.baseStats['def'], false, this.statNature(mon), 'def');
    const randomFactor = damageRoll(rng);
    const raw = (((2 * LEVEL) / 5 + 2) * 40 * (atk / def)) / 50 + 2;
    return Math.max(1, Math.floor(raw * randomFactor));
  }

  /**
   * A raw battle stat (level 100, nature, no stages): Power Trick / Split and
   * Guard Split overrides first, then the species `mon` fights as. 0 for an
   * unknown species.
   */
  battleStat(mon: BattlePokemon, key: 'atk' | 'def' | 'spa' | 'spd'): number {
    const override = mon.statOverrides?.[key];
    if (override !== undefined) return override;
    const species = this.statSpecies(mon);
    return species ? calcStat(species.baseStats[key], false, this.statNature(mon), key) : 0;
  }

  /** The Pokémon's weight in kg right now (Autotomize sheds 100 kg, never below 0.1). */
  weightKg(mon: BattlePokemon): number {
    const species = this.statSpecies(mon);
    return abilityWeight(mon, Math.max(0.1, (species?.weightkg ?? 1) - (mon.weightLossKg ?? 0)));
  }

  /** The species whose stats `mon` fights with: its own, or the one it transformed into. */
  private statSpecies(mon: BattlePokemon) {
    return this.lookupSpecies(mon.transformedInto?.dexId ?? mon.dexId);
  }

  /** The nature behind `mon`'s battle stats (Transform copies the target's). */
  private statNature(mon: BattlePokemon) {
    return mon.transformedInto ? mon.transformedInto.nature : mon.nature;
  }

  /**
   * The capitalised types `mon` fights with: the species' types, or - while
   * a move changed them (Roost, Transform; `baseTypes` is set) - its current
   * {@link BattlePokemon.types}. null for an unknown species.
   */
  battleTypes(mon: BattlePokemon): string[] | null {
    if (mon.baseTypes) return dexTypes(mon.types);
    return this.lookupSpecies(mon.dexId)?.types ?? null;
  }

  private lookupSpecies(dexId: number) {
    if (!this.speciesByDexId) {
      this.speciesByDexId = new Map();
      for (const species of Dex.species.all()) {
        if (species.num < 1) continue;
        // Prefer the base forme so a Pokémon's canonical types (e.g. Steelix
        // Steel/Ground) are used for effectiveness regardless of the order
        // Dex.species.all() happens to yield its alternate formes in.
        if (!species.forme || !this.speciesByDexId.has(species.num)) {
          this.speciesByDexId.set(species.num, {
            baseStats: species.baseStats,
            types: species.types,
            weightkg: species.weightkg
          });
        }
      }
    }
    return this.speciesByDexId.get(dexId);
  }
}
