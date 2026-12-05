import { MOVE_LIBRARY, Move } from '../../core/models/move.model';
import { germanSpeciesName } from '../../core/models/species-names.de';
import { BattlePokemon, freshBoosts, freshStatus } from '../../core/models/pokemon.model';
import { TeamPokemon, isBattleReady } from '../../core/models/team.model';
import { toBattlePokemon } from '../../core/models/battle-pokemon';

type HpStat = (dexId: number) => number;
/** Localizes a species display name; defaults to the canonical German name. */
type NameFor = (num: number, fallback?: string) => string;
/** Localizes a move display name by canonical showdown id; defaults to the German name. */
type MoveNameFor = (showdownId: string, fallback?: string) => string;

const germanName: NameFor = (num, fallback) => germanSpeciesName(num, fallback);
const germanMoveName: MoveNameFor = (id, fallback) =>
  MOVE_LIBRARY.find((m) => m.showdownId === id)?.name ?? fallback ?? id;

/** Used when the player hasn't built a team yet (also the move-animation test bed). */
const PROTOTYPE_TEAM: Pick<BattlePokemon, 'dexId' | 'types'>[] = [
  { dexId: 197, types: ['dark'] },
  { dexId: 149, types: ['dragon', 'flying'] },
  { dexId: 31, types: ['poison', 'ground'] }
];

/** @pkmn/sim move ids resolved against MOVE_LIBRARY; unknown ids are dropped. */
export function movesByIds(ids: string[], moveNameFor: MoveNameFor = germanMoveName): Move[] {
  return ids
    .map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id))
    .filter((m): m is Move => m !== undefined)
    .map((m) => ({ ...m, name: moveNameFor(m.showdownId, m.name) }));
}

/** The player's built team at full health, or the prototype trio when none is battle-ready. */
export function derivePlayerTeam(
  built: TeamPokemon[],
  hp: HpStat,
  nameFor: NameFor = germanName
): BattlePokemon[] {
  if (isBattleReady(built)) return built.map((p) => toBattlePokemon(p, hp, nameFor));
  return PROTOTYPE_TEAM.map((p) => {
    const maxHp = hp(p.dexId);
    return {
      dexId: p.dexId,
      name: nameFor(p.dexId),
      types: p.types,
      maxHp,
      currentHp: maxHp,
      status: freshStatus(),
      boosts: freshBoosts()
    };
  });
}

/** A single fallback Pokémon so the field is always valid before the roll lands. */
export function makeGlurak(hp: HpStat, nameFor: NameFor = germanName): BattlePokemon {
  const maxHp = hp(6);
  return {
    dexId: 6,
    name: nameFor(6),
    maxHp,
    currentHp: maxHp,
    types: ['fire', 'flying'],
    status: freshStatus(),
    boosts: freshBoosts()
  };
}

export function fallbackOpponentMoves(moveNameFor: MoveNameFor = germanMoveName): Move[] {
  return movesByIds(['flamethrower', 'airslash', 'dragonclaw', 'heatwave', 'slash'], moveNameFor);
}

/** Preview bag shown in every battle until items are wired into the engine. */
export const PREVIEW_BAG: Record<string, number> = {
  potion: 5,
  superpotion: 3,
  hyperpotion: 2,
  maxpotion: 1,
  fullrestore: 1,
  moomoomilk: 2,
  antidote: 2,
  burnheal: 1,
  paralyzeheal: 2,
  awakening: 1,
  fullheal: 2,
  revive: 2,
  maxrevive: 1,
  ether: 2,
  maxelixir: 1,
  xattack: 1,
  xspeed: 1,
  xspdef: 1,
};
