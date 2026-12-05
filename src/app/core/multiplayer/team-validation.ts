import { Dex } from '@pkmn/sim';
import { knownItemId } from '../models/item.model';
import { knownNatureId } from '../models/nature.model';
import { MAX_TEAM_SIZE, TeamPokemon, sanitizeMon } from '../models/team.model';

/**
 * Host-side validation of a team received over the network
 * (docs/multiplayer-concept.md, section C): the existing sanitizers plus
 * legality checks — known species, known items, ≤ 6 Pokémon, ≤ 4 moves, and
 * every move in the species' learnset. Pure TypeScript, no Angular.
 */

const DEX = Dex.forGen(6);

export type TeamValidation = { ok: true; team: TeamPokemon[] } | { ok: false; reason: string };

/**
 * `legalMoves` resolves a species' learnset (DexDataService.legalMoves on the
 * host). Reasons are German, ready to show in the lobby.
 */
export async function validateTeam(
  raw: unknown,
  legalMoves?: (speciesId: string) => Promise<string[]> | string[]
): Promise<TeamValidation> {
  if (!Array.isArray(raw)) return { ok: false, reason: 'Kein Team empfangen.' };
  if (raw.length < 1) return { ok: false, reason: 'Das Team braucht mindestens 1 Pokémon.' };
  if (raw.length > MAX_TEAM_SIZE) return { ok: false, reason: `Maximal ${MAX_TEAM_SIZE} Pokémon pro Team.` };

  const team: TeamPokemon[] = [];
  for (const entry of raw) {
    const mon = sanitizeMon(entry);
    if (!mon) return { ok: false, reason: 'Ein Pokémon im Team ist ungültig.' };
    if (!DEX.species.get(mon.speciesId)?.exists) {
      return { ok: false, reason: `${mon.speciesId} ist kein bekanntes Pokémon.` };
    }
    const rawItem = (entry as Record<string, unknown>)['item'];
    if (rawItem != null && !knownItemId(rawItem)) {
      return { ok: false, reason: `Unbekanntes Item bei ${mon.name}.` };
    }
    const rawNature = (entry as Record<string, unknown>)['nature'];
    if (rawNature != null && !knownNatureId(rawNature)) {
      return { ok: false, reason: `Unbekanntes Wesen bei ${mon.name}.` };
    }
    if (!mon.moves.length) return { ok: false, reason: `${mon.name} hat keine Attacken.` };
    const legal = legalMoves ? await legalMoves(mon.speciesId) : null;
    for (const moveId of mon.moves) {
      if (!DEX.moves.get(moveId)?.exists) return { ok: false, reason: `Unbekannte Attacke: ${moveId}.` };
      if (legal && !legal.includes(moveId)) {
        return { ok: false, reason: `${moveId} ist nicht im Lernset von ${mon.name}.` };
      }
    }
    team.push(mon);
  }
  return { ok: true, team };
}
