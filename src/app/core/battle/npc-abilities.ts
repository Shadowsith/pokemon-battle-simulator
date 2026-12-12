import { StatsTable } from '@pkmn/sim';
import type { Move } from '../models/move.model';
import { AbilityId, speciesAbilities } from '../models/ability.model';
import { MODELLED_ABILITIES } from './ability-effects';
import { MOVE_DEX } from './move-dex';
import { WeatherKind, moveSetsWeather } from './weather';

/**
 * Picks a fitting ability for a rolled Pokémon (random teams, NPCs): one of
 * the species' slots, preferring abilities the engine models that fit the
 * moveset and stats, never a harmful one while there is another option.
 * Pure and Angular-free; the caller passes the rng.
 */

/** Abilities that hurt their holder; only chosen when the species has nothing else. */
const HARMFUL = new Set<AbilityId>(['truant', 'slowstart', 'defeatist', 'klutz', 'stall']);

/** Always good when the species has them: weather on entry, Intimidate. */
const ALWAYS_GOOD = new Set<AbilityId>(['drizzle', 'drought', 'sandstream', 'snowwarning', 'intimidate']);

/** The weather each setter ability brings on entry. */
const WEATHER_SETTERS: Record<string, WeatherKind> = {
  drizzle: 'rain',
  drought: 'sun',
  sandstream: 'sand',
  snowwarning: 'hail',
};

/** Abilities that only do something under a weather the team has to set itself. */
const WEATHER_BOUND: Record<string, WeatherKind> = {
  swiftswim: 'rain',
  chlorophyll: 'sun',
  sandrush: 'sand',
  slushrush: 'hail',
  raindish: 'rain',
  icebody: 'hail',
  dryskin: 'rain',
};

/** Move flag an ability boosts (Iron Fist → punches …). */
const FLAG_BOOST: Record<string, string> = {
  ironfist: 'punch',
  strongjaw: 'bite',
  megalauncher: 'pulse',
};

/** Fit tiers: the highest non-empty tier is rolled from. */
const Fit = {
  Harmful: -1,
  /** A modelled ability whose condition the set doesn't meet. */
  Unfit: 0,
  /** Not modelled: inert, but harmless. */
  Inert: 1,
  /** Modelled and always active (immunities, defense, pinch boosts). */
  Useful: 2,
  /** Modelled and a strong match for this set. */
  Strong: 3,
} as const;
type Fit = (typeof Fit)[keyof typeof Fit];

export interface AbilityPickInput {
  /** @pkmn/sim species id ("scizor"). */
  speciesId: string;
  /** The Pokémon's moves (Move objects or @pkmn/sim ids). */
  moves: readonly (Move | string)[];
  /** Level-100 stat line; null = unknown (physical-ness then comes from the moves). */
  stats: StatsTable | null;
  /** Weather kinds someone on the team sets (ability or move). */
  teamWeatherSetters?: ReadonlySet<WeatherKind>;
}

interface MoveFacts {
  damaging: boolean;
  category: string;
  basePower: number;
  flags: Record<string, unknown>;
}

function moveFacts(m: Move | string): MoveFacts {
  const md = MOVE_DEX.moves.get(typeof m === 'string' ? m : m.showdownId);
  const damaging = !!md?.exists && md.category !== 'Status' && md.basePower > 0;
  return {
    damaging,
    category: md?.category ?? 'Status',
    basePower: md?.basePower ?? 0,
    flags: (md?.flags ?? {}) as Record<string, unknown>,
  };
}

function isPhysical(stats: StatsTable | null, moves: MoveFacts[]): boolean {
  if (stats) return stats.atk >= stats.spa;
  const attacks = moves.filter((m) => m.damaging);
  return attacks.filter((m) => m.category === 'Physical').length * 2 >= attacks.length;
}

function fitOf(id: AbilityId, input: AbilityPickInput, moves: MoveFacts[]): Fit {
  if (HARMFUL.has(id)) return Fit.Harmful;
  if (!MODELLED_ABILITIES.has(id)) return Fit.Inert;
  if (ALWAYS_GOOD.has(id)) return Fit.Strong;
  const attacks = moves.filter((m) => m.damaging);
  const weather = WEATHER_BOUND[id];
  if (weather) return input.teamWeatherSetters?.has(weather) ? Fit.Strong : Fit.Unfit;
  const flag = FLAG_BOOST[id];
  if (flag) return attacks.some((m) => m.flags[flag]) ? Fit.Strong : Fit.Unfit;
  switch (id) {
    case 'technician':
      return attacks.some((m) => m.basePower <= 60) ? Fit.Strong : Fit.Unfit;
    case 'hugepower':
    case 'purepower':
      return isPhysical(input.stats, moves) ? Fit.Strong : Fit.Unfit;
    case 'toughclaws':
      return isPhysical(input.stats, moves) && attacks.some((m) => m.flags['contact']) ? Fit.Strong : Fit.Unfit;
    case 'guts':
      return isPhysical(input.stats, moves) ? Fit.Useful : Fit.Unfit;
    default:
      return Fit.Useful;
  }
}

/**
 * The ability for one rolled Pokémon, always one of `speciesAbilities(speciesId)`
 * (undefined for an unknown species). Rolls among the best-fitting tier, slot 1
 * weighted double.
 */
export function pickAbility(input: AbilityPickInput, rng: () => number = Math.random): AbilityId | undefined {
  const slots = speciesAbilities(input.speciesId);
  if (!slots.length) return undefined;
  const moves = input.moves.map(moveFacts);
  const fits = slots.map((id) => fitOf(id, input, moves));
  const best = Math.max(...fits);
  const pool = slots
    .map((id, slot) => ({ id, weight: slot === 0 ? 2 : 1, fit: fits[slot] }))
    .filter((c) => c.fit === best);
  const total = pool.reduce((sum, c) => sum + c.weight, 0);
  let roll = rng() * total;
  for (const c of pool) {
    roll -= c.weight;
    if (roll < 0) return c.id;
  }
  return pool[pool.length - 1].id;
}

/** The weather kinds a (rolled) team sets, by ability on entry or by move (Rain Dance …). */
export function teamWeather(
  team: readonly { ability?: AbilityId; moves: readonly (Move | string)[] }[],
): Set<WeatherKind> {
  const out = new Set<WeatherKind>();
  for (const mon of team) {
    const byAbility = mon.ability ? WEATHER_SETTERS[mon.ability] : undefined;
    if (byAbility) out.add(byAbility);
    for (const m of mon.moves) {
      const w = moveSetsWeather({ showdownId: typeof m === 'string' ? m : m.showdownId });
      if (w) out.add(w);
    }
  }
  return out;
}
