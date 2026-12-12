import { germanSpeciesName } from './species-names.de';
import { knownItemId } from './item.model';
import { DEFAULT_NATURE, NatureId, knownNatureId } from './nature.model';
import { AbilityId, defaultAbility, knownAbilityId } from './ability.model';

export const MAX_TEAM_SIZE = 6;
export const MOVES_PER_POKEMON = 4;

/** One Pokémon on the player's built team. `moves` holds @pkmn/sim move ids. */
export interface TeamPokemon {
  speciesNum: number;
  speciesId: string;
  name: string;
  types: string[];
  moves: string[];
  /** Held item id (item.model.ts), or null / missing for none. */
  item?: string | null;
  /** Nature id (nature.model.ts). The team builder always stores one; missing (other modes, old data) = the neutral default. */
  nature?: NatureId;
  /** Ability id (ability.model.ts). The team builder always stores one; missing (other modes, old data) = the species' slot-1 default. */
  ability?: AbilityId;
}

/** A named, saved team. The player can keep several and pick one as active. */
export interface SavedTeam {
  id: string;
  name: string;
  pokemon: TeamPokemon[];
  /** A rolled default team that has not been edited yet; any edit clears it (the Pokémon stay). */
  random?: true;
}

export interface SpeciesInfo {
  num: number;
  id: string;
  name: string;
  types: string[];
  /** True for final-stage species only (no further evolution). Used by the NPC team roll. */
  fullyEvolved?: boolean;
  /** True for Legendary / Mythical / Sub-Legendary species. The NPC roll can be told to skip these. */
  legendary?: boolean;
  /** 1 + number of pre-evolutions (Pichu 1, Pikachu 2, Raichu 3). Cup rules. */
  evoStage?: number;
  /** Dex numbers of the direct (Gen 1-6) evolutions. Cup rules. */
  evos?: number[];
}

export interface MoveInfo {
  name: string;
  type: string;
  category: 'phys' | 'spec' | 'status';
  bp: number;
  pp: number;
}

/** The mon with an explicit nature and ability filled in (neutral nature, slot-1 ability) where missing or invalid. */
export function withDefaults(p: TeamPokemon): TeamPokemon {
  const ability = knownAbilityId(p.ability, p.speciesId) ?? defaultAbility(p.speciesId);
  return {
    ...p,
    nature: knownNatureId(p.nature) ?? DEFAULT_NATURE,
    ...(ability ? { ability } : {})
  };
}

/** A team can be taken into battle once at least one Pokémon knows a move. */
export function isBattleReady(team: TeamPokemon[]): boolean {
  return team.some((p) => p.moves.length > 0);
}

/** Coerce an untrusted stored/imported Pokémon entry into a TeamPokemon, or null if unusable. */
export function sanitizeMon(p: unknown): TeamPokemon | null {
  if (!p || typeof p !== 'object') return null;
  const m = p as Record<string, unknown>;
  if (typeof m['speciesId'] !== 'string' || typeof m['speciesNum'] !== 'number') return null;
  const num = m['speciesNum'] as number;
  const speciesId = m['speciesId'] as string;
  const nature = knownNatureId(m['nature']);
  const ability = knownAbilityId(m['ability'], speciesId);
  return {
    speciesNum: num,
    speciesId,
    name: germanSpeciesName(
      num,
      typeof m['name'] === 'string' ? (m['name'] as string) : speciesId
    ),
    types: Array.isArray(m['types']) ? (m['types'] as string[]) : [],
    moves: Array.isArray(m['moves'])
      ? (m['moves'] as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .slice(0, MOVES_PER_POKEMON)
      : [],
    item: knownItemId(m['item']),
    ...(nature ? { nature } : {}),
    ...(ability ? { ability } : {})
  };
}

/** A team without its local id: the shape that travels in export files. */
export type ImportedTeam = Omit<SavedTeam, 'id' | 'random'>;

/** Coerce an untrusted team's name + Pokémon (id is ignored). */
export function sanitizeTeamBody(t: unknown): ImportedTeam | null {
  if (!t || typeof t !== 'object') return null;
  const s = t as Record<string, unknown>;
  return {
    name: typeof s['name'] === 'string' && s['name'].trim() ? (s['name'] as string).trim() : 'Team',
    pokemon: Array.isArray(s['pokemon'])
      ? (s['pokemon'] as unknown[])
          .map(sanitizeMon)
          .filter((p): p is TeamPokemon => !!p)
          .slice(0, MAX_TEAM_SIZE)
      : []
  };
}

/** Coerce an untrusted stored team; requires a string id. */
export function sanitizeTeam(t: unknown): SavedTeam | null {
  if (!t || typeof t !== 'object') return null;
  const id = (t as Record<string, unknown>)['id'];
  if (typeof id !== 'string') return null;
  const body = sanitizeTeamBody(t);
  const random = (t as Record<string, unknown>)['random'] === true;
  return body && { id, ...body, ...(random ? { random: true as const } : {}) };
}
