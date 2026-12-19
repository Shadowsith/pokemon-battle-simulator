import { Dex } from '@pkmn/sim';
import type { BattlePokemon } from '../models/pokemon.model';
import type { WeatherKind } from './weather';

/**
 * Moves whose type or type matchup is decided in battle rather than by the
 * dex entry (Gen 6 data, Gen 8 rules): Hidden Power (Dark with all IVs at
 * 31), Weather Ball takes the weather's type
 * and doubles its power, Judgment / Techno Blast take the type of the held
 * Plate / Drive, Freeze-Dry is super effective on Water, Flying Press adds
 * Flying's matchup to Fighting's. Pure rules - no Angular, no DOM.
 */

const WEATHER_BALL_TYPES: Record<WeatherKind, string> = {
  sun: 'Fire',
  rain: 'Water',
  sand: 'Rock',
  hail: 'Ice',
};

/** Weather Ball's base power: 100 in any weather, 50 under a clear sky. */
export function weatherBallPower(weather: WeatherKind | null): number {
  return weather ? 100 : 50;
}

/**
 * The type `moveId` takes when `user` uses it in `weather`, or null when the
 * dex type stands: Weather Ball by the weather, Judgment by the user's Plate
 * (`onPlate`), Techno Blast by its Drive (`onDrive`).
 */
export function battleMoveType(
  moveId: string,
  user: Pick<BattlePokemon, 'item'>,
  weather: WeatherKind | null,
): string | null {
  // Every Pokémon here has 31 IVs in every stat, which makes Hidden Power Dark.
  if (moveId === 'hiddenpower') return 'Dark';
  if (moveId === 'weatherball') return weather ? WEATHER_BALL_TYPES[weather] : null;
  if ((moveId === 'judgment' || moveId === 'technoblast') && user.item) {
    const item = Dex.items.get(user.item) as unknown as { exists: boolean; onPlate?: string; onDrive?: string };
    if (!item.exists) return null;
    return (moveId === 'judgment' ? item.onPlate : item.onDrive) ?? null;
  }
  return null;
}

/**
 * The type-effectiveness exponent of `moveId` (typed `moveType`) against a
 * Pokémon of `defTypes` (capitalised): +1 per super-effective step, −1 per
 * resisted step. Freeze-Dry hits Water super effectively (its −1 turns into
 * +1); Flying Press adds Flying's matchup to Fighting's (@pkmn/sim's
 * `onEffectiveness`).
 */
export function effectivenessExponent(moveId: string, moveType: string, defTypes: string[]): number {
  let mod = Dex.getEffectiveness(moveType, defTypes);
  if (moveId === 'freezedry' && defTypes.includes('Water')) mod += 2;
  if (moveId === 'flyingpress') mod += Dex.getEffectiveness('Flying', defTypes);
  return mod;
}

/** Capitalised type names ("fire" → "Fire"), the form @pkmn/sim's type chart expects. */
export function dexTypes(types: string[]): string[] {
  return types.map((t) => (t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : t));
}
