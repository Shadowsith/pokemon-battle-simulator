import type { BattlePokemon, MajorStatus } from '../../models/pokemon.model';
import type { WeatherKind } from '../weather';

/**
 * Abilities that keep a status condition off their holder (Gen 8 values,
 * @pkmn/sim `onSetStatus` / `onTryAddVolatile`): pure checks the status
 * service and the move resolver ask before a status lands. Mold Breaker &
 * co. are applied by the caller (it passes `null` as the ability).
 */

type StatusLike = MajorStatus | 'confusion';

/** Major statuses each ability keeps off its holder. */
const STATUS_IMMUNITY: Record<string, readonly StatusLike[]> = {
  insomnia: ['slp'],
  vitalspirit: ['slp'],
  sweetveil: ['slp'],
  limber: ['par'],
  immunity: ['psn', 'tox'],
  waterveil: ['brn'],
  magmaarmor: ['frz'],
  owntempo: ['confusion'],
};

/**
 * Whether `ability` keeps `status` off `mon`: the immunities above, Leaf Guard
 * in sun (every major status), Flower Veil on a Grass type. `allyAbility` is
 * the partner's (doubles): Sweet Veil keeps the whole side awake, Flower Veil
 * guards Grass-type partners.
 */
export function abilityBlocksStatus(
  ability: string | null,
  status: StatusLike,
  mon: Pick<BattlePokemon, 'types'>,
  weather: WeatherKind | null,
  allyAbility: string | null = null,
): boolean {
  const grass = mon.types.some((t) => t.toLowerCase() === 'grass');
  for (const id of [ability, allyAbility]) {
    if (!id) continue;
    const own = id === ability;
    if (own && STATUS_IMMUNITY[id]?.includes(status)) return true;
    if (!own && id === 'sweetveil' && status === 'slp') return true;
    if (id === 'flowerveil' && grass && status !== 'confusion') return true;
  }
  if (ability === 'leafguard' && weather === 'sun' && status !== 'confusion') return true;
  return false;
}

/** Volatile move effects Aroma Veil keeps off its side (Gen 8). */
export const AROMA_VEIL_MOVES = new Set(['attract', 'disable', 'encore', 'healblock', 'taunt', 'torment']);

/** Oblivious keeps Attract and Taunt off its holder (Gen 7+). */
export const OBLIVIOUS_MOVES = new Set(['attract', 'captivate', 'taunt']);

/** Abilities that keep Intimidate off their holder (Gen 8). */
export const INTIMIDATE_IMMUNE = new Set(['innerfocus', 'oblivious', 'owntempo', 'scrappy']);

/** Contact-status abilities: the status an attacker making contact catches 30 % of the time. */
export const CONTACT_STATUS: Record<string, MajorStatus> = {
  static: 'par',
  flamebody: 'brn',
  poisonpoint: 'psn',
};

/** Effect Spore: 30 % - sleep (11/100), paralysis (10/100) or poison (9/100) on a contact attacker. */
export function effectSporeStatus(roll: number): MajorStatus | null {
  const r = Math.floor(roll * 100);
  if (r < 11) return 'slp';
  if (r < 21) return 'par';
  if (r < 30) return 'psn';
  return null;
}

/** Synchronize passes these statuses back to the Pokémon that inflicted them. */
export const SYNCHRONIZED = new Set<MajorStatus>(['brn', 'par', 'psn', 'tox']);
