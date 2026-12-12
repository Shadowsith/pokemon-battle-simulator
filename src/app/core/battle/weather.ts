import { MOVE_DEX } from './move-dex';
import type { Move } from '../models/move.model';

/**
 * Weather on the field (Gen 8 rules): what Rain Dance / Sunny Day / Sandstorm /
 * Hail set, how it changes damage, accuracy, end-of-turn chip and healing, and
 * how long it lasts. Pure functions — no Angular, no DOM. Move-set weather is
 * read from @pkmn/sim here; the weather-setting abilities (Drizzle & co.) are
 * applied by the engine via ability-effects.ts (no Desolate Land & co.).
 */

/** The four weathers a move can set. */
export type WeatherKind = 'sun' | 'rain' | 'sand' | 'hail';

/** How many turns weather lasts, counting the turn it was set (Gen 8: 5). */
export const WEATHER_DURATION = 5;

/** The weather `move` sets, or null (reads @pkmn/sim's `weather` field, normalized). */
export function moveSetsWeather(move: Pick<Move, 'showdownId'>): WeatherKind | null {
  const w = MOVE_DEX.moves.get(move.showdownId)?.weather;
  if (!w) return null;
  switch (w.toLowerCase()) {
    case 'raindance':
      return 'rain';
    case 'sunnyday':
      return 'sun';
    case 'sandstorm':
      return 'sand';
    case 'hail':
      return 'hail';
    default:
      return null; // Primordial Sea & co. are ability-only weather — not modelled
  }
}

/** Damage multiplier of a `moveType` move under `weather`: sun boosts Fire / halves Water, rain the reverse (Gen 8: ×1.5 / ×0.5). */
export function weatherDamageMult(weather: WeatherKind | null, moveType: string): number {
  if (weather === 'sun') return moveType === 'Fire' ? 1.5 : moveType === 'Water' ? 0.5 : 1;
  if (weather === 'rain') return moveType === 'Water' ? 1.5 : moveType === 'Fire' ? 0.5 : 1;
  return 1;
}

/** End-of-turn chip of sandstorm / hail: 1/16 of max HP (min 1); sun and rain chip nothing. */
export function weatherChipDamage(weather: WeatherKind | null, maxHp: number): number {
  if (weather !== 'sand' && weather !== 'hail') return 0;
  return Math.max(1, Math.floor(maxHp / 16));
}

/** Whether a Pokémon of `types` is immune to the weather's chip (sand: Rock / Ground / Steel, hail: Ice). */
export function weatherChipImmune(weather: WeatherKind | null, types: string[]): boolean {
  const t = types.map((x) => x.toLowerCase());
  if (weather === 'sand') return t.some((x) => x === 'rock' || x === 'ground' || x === 'steel');
  if (weather === 'hail') return t.includes('ice');
  return false;
}

/** Sandstorm raises a Rock-type's Special Defense ×1.5 (Gen 8). */
export function rockSpdMult(weather: WeatherKind | null, defenderTypes: string[]): number {
  return weather === 'sand' && defenderTypes.some((t) => t.toLowerCase() === 'rock') ? 1.5 : 1;
}

/** Healing fraction of Moonlight / Synthesis / Morning Sun: ½ under clear sky, ⅔ in sun, ¼ in any other weather. */
export function weatherHealFraction(weather: WeatherKind | null): number {
  if (weather === 'sun') return 2 / 3;
  return weather ? 1 / 4 : 1 / 2;
}

/**
 * Accuracy override of `move` under `weather` (Gen 8), as a 0-1 fraction, or
 * null when the weather doesn't change it: Thunder / Hurricane never miss in
 * rain and drop to 50 % in harsh sun; Blizzard never misses in hail.
 */
export function weatherAccuracy(move: Pick<Move, 'showdownId'>, weather: WeatherKind | null): number | null {
  const id = move.showdownId;
  if (weather === 'rain' && (id === 'thunder' || id === 'hurricane')) return 1;
  if (weather === 'hail' && id === 'blizzard') return 1;
  if (weather === 'sun' && (id === 'thunder' || id === 'hurricane')) return 0.5;
  return null;
}
