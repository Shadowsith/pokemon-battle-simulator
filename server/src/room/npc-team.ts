/**
 * Minimal server-side NPC team roller for coop rooms (plan online-server.md,
 * D5 / W2-B). The app's `NpcTeamService` is Angular-bound (`inject`), so it
 * cannot run on the server; this roller stays inside the server package and
 * produces the same wire shape (`NpcTrainer`): a random species from the
 * learnset table's scope with up to four damaging learnable moves, types from
 * the Gen 6 dex, a random curated trainer avatar, no item and no nature.
 * Randomness comes from `node:crypto` (never `Math.random`: the roll decides
 * a battle).
 */

import { randomInt as nodeRandomInt } from 'node:crypto';
import { Dex } from '@pkmn/sim';
import { MOVE_DEX } from '../../../src/app/core/battle/move-dex';
import type { NpcTrainer } from '../../../src/app/core/battle/engine/events';
import { germanSpeciesName } from '../../../src/app/core/models/species-names.de';
import { MOVE_LIBRARY } from '../../../src/app/core/models/move.model';
import { MOVES_PER_POKEMON } from '../../../src/app/core/models/team.model';

/** Gen 6 species names + types (the app's data scope). */
const SPECIES_DEX = Dex.forGen(6);

/** Trainer sprites the server may roll (curated avatar ids, trainer.model.ts). */
const AVATAR_POOL = [
  'red', 'blue', 'green', 'ethan', 'lyra', 'brendan', 'may', 'lucas',
  'dawn', 'hilbert', 'hilda', 'nate', 'rosa', 'calem', 'serena',
] as const;

/** What {@link rollNpcTrainer} needs: the learnset table and the randomness. */
export interface NpcRollInput {
  /** Learnset per species id — only species with a table entry are rolled. */
  readonly table: Readonly<Record<string, readonly string[]>>;
  /** Unbiased `[0, n)`; defaults to `node:crypto`. */
  randomInt?: (n: number) => number;
}

/** Every learnable move of `speciesId` that exists in MOVE_LIBRARY and damages. */
function damagingMoves(table: NpcRollInput['table'], speciesId: string): string[] {
  const learnset = table[speciesId] ?? [];
  return learnset.filter((moveId) => {
    const move = MOVE_LIBRARY.find((m) => m.showdownId === moveId);
    return !!move && (MOVE_DEX.moves.get(moveId)?.basePower ?? 0) > 0;
  });
}

/** Species pool: everything the table knows that can field at least one damaging move. */
function speciesPool(table: NpcRollInput['table']): string[] {
  return Object.keys(table).filter((id) => damagingMoves(table, id).length > 0);
}

/** One random party member for the NPC (species, types, damaging learnable moves). */
function rollMon(
  table: NpcRollInput['table'],
  speciesIds: readonly string[],
  randomInt: (n: number) => number,
): { speciesNum: number; name: string; types: string[]; moves: string[]; item: null } {
  const speciesId = speciesIds[randomInt(speciesIds.length)];
  const species = SPECIES_DEX.species.get(speciesId);
  const moves = damagingMoves(table, speciesId);
  const picked: string[] = [];
  while (picked.length < MOVES_PER_POKEMON && moves.length > 0) {
    picked.push(moves.splice(randomInt(moves.length), 1)[0]);
  }
  return {
    speciesNum: species.num,
    name: germanSpeciesName(species.num, speciesId),
    types: [...species.types],
    moves: picked,
    item: null,
  };
}

/** A fresh NPC trainer with a party of `size` (a coop room: both players together). */
export function rollNpcTrainer(size: number, input: NpcRollInput): NpcTrainer {
  const randomInt = input.randomInt ?? nodeRandomInt;
  const pool = speciesPool(input.table);
  if (!pool.length) throw new Error('Keine NPC-species verfügbar.');
  const team = Array.from({ length: size }, () => rollMon(input.table, pool, randomInt));
  return {
    avatarId: AVATAR_POOL[randomInt(AVATAR_POOL.length)],
    team,
  };
}
