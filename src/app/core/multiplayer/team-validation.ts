import { Dex } from '@pkmn/sim';
import type { CupDex, CupRuleset } from '../cups/cup-ruleset';
import { knownItemId } from '../models/item.model';
import { knownNatureId } from '../models/nature.model';
import { MAX_TEAM_SIZE, TeamPokemon, sanitizeMon } from '../models/team.model';
import type { DexSource } from './dex-source';
import { validateTeamStrict } from './team-validation-strict';

/**
 * Host-side validation of a team received over the network
 * (docs/multiplayer-concept.md, section C). Pure TypeScript, no Angular.
 *
 * Two modes share one entry point:
 * - the lenient local-host mode (`validateTeam(raw, legalMoves?)`), which
 *   sanitizes what it can and rejects the rest, behaviour unchanged, and
 * - the strict server mode (`validateTeam(raw, { strict: true, … })`,
 *   plan online-server.md W1-C) in team-validation-strict.ts, which rejects
 *   everything a team builder could not have produced.
 */

const DEX = Dex.forGen(6);

/**
 * One rejection reason. `index` is the team slot the problem belongs to
 * (0-based), or -1 for team-level problems (size, cup rules).
 */
export interface TeamProblem {
  index: number;
  /** The German sentence (server logs, protocol reasons). */
  reason: string;
  /**
   * Strict mode: the i18n key of the same sentence, so the app can show it
   * in the viewer's language (`teamProblemText`). Its params hold raw ids —
   * `moveId`, `abilityId`, `speciesNum` — that the app names per language.
   */
  key?: string;
  params?: TeamProblemParams;
}

/** Raw params of a {@link TeamProblem} key (resolved per language by `teamProblemText`). */
export interface TeamProblemParams {
  /** The Pokémon's name as it stands in the team. */
  name?: string;
  speciesNum?: number;
  moveId?: string;
  abilityId?: string;
  max?: number;
}

export type TeamValidation =
  | { ok: true; team: TeamPokemon[] }
  | { ok: false; reason: string; problems: TeamProblem[] };

/**
 * Strict mode options: `dex` supplies the learnsets (the app adapts
 * `DexDataService`, the server builds a `DexSource` from
 * `learnsets-gen6.json`), `maxSize` overrides the 6-Pokémon default, and
 * `cup` + `cupDex` let a room pin a cup ruleset (`CupRuleset.teamIssues`
 * needs the static `CupDex` data, so the two travel together).
 */
export type StrictTeamOptions = {
  strict: true;
  dex: DexSource;
  maxSize?: number;
} & ({ cup?: undefined; cupDex?: undefined } | { cup: CupRuleset; cupDex: CupDex });

/**
 * `legalMoves` resolves a species' learnset (DexDataService.legalMoves on
 * the host). Reasons are German, ready to show in the lobby; a failure lists
 * the first problem as `reason` and all problems (strict mode) or the single
 * one (lenient mode) as `problems`.
 */
export async function validateTeam(
  raw: unknown,
  options?: ((speciesId: string) => Promise<string[]> | string[]) | StrictTeamOptions
): Promise<TeamValidation> {
  if (options && typeof options === 'object') return validateTeamStrict(raw, options);
  const legalMoves = options;
  if (!Array.isArray(raw)) return { ok: false, reason: 'Kein Team empfangen.', problems: [{ index: -1, reason: 'Kein Team empfangen.' }] };
  if (raw.length < 1) {
    const reason = 'Das Team braucht mindestens 1 Pokémon.';
    return { ok: false, reason, problems: [{ index: -1, reason }] };
  }
  if (raw.length > MAX_TEAM_SIZE) {
    const reason = `Maximal ${MAX_TEAM_SIZE} Pokémon pro Team.`;
    return { ok: false, reason, problems: [{ index: -1, reason }] };
  }

  const team: TeamPokemon[] = [];
  for (const [index, entry] of raw.entries()) {
    const mon = sanitizeMon(entry);
    if (!mon) return reject(index, 'Ein Pokémon im Team ist ungültig.');
    if (!DEX.species.get(mon.speciesId)?.exists) {
      return reject(index, `${mon.speciesId} ist kein bekanntes Pokémon.`);
    }
    const rawItem = (entry as Record<string, unknown>)['item'];
    if (rawItem != null && !knownItemId(rawItem)) {
      return reject(index, `Unbekanntes Item bei ${mon.name}.`);
    }
    const rawNature = (entry as Record<string, unknown>)['nature'];
    if (rawNature != null && !knownNatureId(rawNature)) {
      return reject(index, `Unbekanntes Wesen bei ${mon.name}.`);
    }
    if (!mon.moves.length) return reject(index, `${mon.name} hat keine Attacken.`);
    const legal = legalMoves ? await legalMoves(mon.speciesId) : null;
    for (const moveId of mon.moves) {
      if (!DEX.moves.get(moveId)?.exists) return reject(index, `Unbekannte Attacke: ${moveId}.`);
      if (legal && !legal.includes(moveId)) {
        return reject(index, `${moveId} ist nicht im Lernset von ${mon.name}.`);
      }
    }
    team.push(mon);
  }
  return { ok: true, team };
}

/** A single-problem failure (the lenient mode reports one problem at a time). */
function reject(index: number, reason: string): TeamValidation {
  return { ok: false, reason, problems: [{ index, reason }] };
}
