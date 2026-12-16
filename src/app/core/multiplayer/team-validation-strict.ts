import { Dex } from '@pkmn/sim';
import type { Species } from '@pkmn/sim';
import type { CupDex, CupIssue, CupRuleset } from '../cups/cup-ruleset';
import { germanAbilityName } from '../models/ability-names.de';
import { speciesAbilities } from '../models/ability.model';
import { moveNameFor } from '../models/game-names';
import { knownItemId } from '../models/item.model';
import { knownNatureId } from '../models/nature.model';
import { SPECIES_NAMES_DE, germanSpeciesName } from '../models/species-names.de';
import { MAX_TEAM_SIZE, MOVES_PER_POKEMON, sanitizeMon, TeamPokemon } from '../models/team.model';
import type { DexSource } from './dex-source';
import type { StrictTeamOptions, TeamProblem, TeamProblemParams, TeamValidation } from './team-validation';

/**
 * Strict team validation for the dedicated server (plan online-server.md,
 * W1-C): a team from the wire is only accepted when a player could have
 * built the same team in the team builder. Unlike the lenient host-side
 * {@link validateTeam}, nothing is silently fixed: an unknown or out-of-scope
 * species, an ability the species cannot have, an over-long name and so on
 * are all rejected with a German reason. Level / EV / IV / stat / HP / PP
 * fields of the input are ignored — the returned team is the sanitized one.
 *
 * Pure TypeScript, no Angular: this also runs inside the server bundle, with
 * the learnset injected as a {@link DexSource}.
 */

const DEX = Dex.forGen(6);

/**
 * The team builder's species scope (scripts/build-team-data.mjs): base
 * formes of the national dex 1-721, nothing from a later generation and
 * nothing non-standard.
 */
function inTeamBuilderScope(species: Species): boolean {
  return species.num >= 1 && species.num <= 721 && species.gen <= 6 && !species.forme && !species.isNonstandard;
}

/** Longest species name the team builder stores (nicknames have no other home there). */
const MAX_MON_NAME = Math.max(...Object.values(SPECIES_NAMES_DE).map((name) => name.length));

/** Anything a team builder name can never contain. */
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

/**
 * German sentences for the cup issues (`CupIssue.key`), with the same
 * `{{name}}` / `{{move}}` placeholders as the `cups.issue.*` keys in
 * `public/assets/i18n/de.json` — the server cannot read the i18n files, so
 * the German texts live here and must be kept in sync with them.
 */
const CUP_ISSUE_TEXT_DE: Record<string, string> = {
  'cups.issue.unknown': '{{name}} ist unbekannt.',
  'cups.issue.notFirstStage': '{{name}} ist keine erste Entwicklungsstufe mit Weiterentwicklung.',
  'cups.issue.notSecondStage': '{{name}} hat nicht genau eine Vorentwicklung.',
  'cups.issue.notNatural': '{{name}}: {{move}} lernt es nicht selbst (nur Level-Up und Entwicklung zählen).',
  'cups.issue.notLegendary': '{{name}} ist nicht legendär.',
  'cups.issue.otherRegion': '{{name}} stammt nicht aus dieser Region.',
  'cups.issue.tooManyLegendaries': '{{name}}: höchstens ein legendäres Pokémon pro Team.',
  'cups.issue.duplicate': '{{name}} ist doppelt im Team.',
  'cups.issue.noSharedType': 'Die Pokémon haben keinen gemeinsamen Typ (Haupt- oder Zweittyp).'
};

/** One cup issue as a German sentence, with the species / move filled in. */
function cupIssueText(issue: CupIssue): string {
  const template = CUP_ISSUE_TEXT_DE[issue.key] ?? 'Verstoß gegen die Cup-Regeln.';
  return template
    .replaceAll('{{name}}', issue.speciesNum !== undefined ? germanSpeciesName(issue.speciesNum) : '')
    .replaceAll('{{move}}', issue.moveId ? moveNameFor(issue.moveId, 'de') : '');
}

/** One problem: the German sentence plus its i18n key (`multiplayer.validation.*`) and raw params. */
function problem(index: number, reason: string, key: string, params?: TeamProblemParams): TeamProblem {
  return { index, reason, key: `multiplayer.validation.${key}`, ...(params ? { params } : {}) };
}

function failure(reason: string, index: number, problems: TeamProblem[] = [], key?: string, params?: TeamProblemParams): TeamValidation {
  const all = problems.length ? problems : [key ? problem(index, reason, key, params) : { index, reason }];
  return { ok: false, reason, problems: all };
}

/**
 * Every problem of one sanitized-able entry, in check order: species scope,
 * nickname, moves, ability, item, nature. Checks that need a valid species
 * are skipped when the species itself is rejected.
 */
function monProblems(entry: unknown, index: number, dex: DexSource): { mon: TeamPokemon | null; problems: TeamProblem[] } {
  const mon = sanitizeMon(entry);
  if (!mon) {
    return { mon: null, problems: [problem(index, 'Ein Pokémon im Team ist ungültig.', 'invalidMon')] };
  }
  const problems: TeamProblem[] = [];
  const raw = entry as Record<string, unknown>;

  const species = DEX.species.get(mon.speciesId);
  if (!species.exists) {
    problems.push(problem(index, `${mon.name} ist kein bekanntes Pokémon.`, 'unknownSpecies', { name: mon.name }));
    return { mon: null, problems };
  }
  if (!inTeamBuilderScope(species)) {
    problems.push(problem(index, `${mon.name} ist im Team-Bau nicht verfügbar.`, 'notInBuilder', { name: mon.name }));
    return { mon: null, problems };
  }
  if (species.num !== mon.speciesNum) {
    problems.push(problem(index, `${mon.name}: Pokédex-Nummer und Art passen nicht zusammen.`, 'numberMismatch', { name: mon.name }));
    return { mon: null, problems };
  }

  const rawName = raw['name'];
  if (typeof rawName === 'string') {
    if (rawName.length > MAX_MON_NAME) {
      problems.push(problem(index, `${mon.name}: Der Name ist zu lang.`, 'nameTooLong', { name: mon.name }));
    }
    if (CONTROL_CHARS.test(rawName)) {
      problems.push(problem(index, `${mon.name}: Der Name enthält unzulässige Zeichen.`, 'nameChars', { name: mon.name }));
    }
  }

  const rawMoves = raw['moves'];
  if (!Array.isArray(rawMoves) || rawMoves.length === 0) {
    problems.push(problem(index, `${mon.name} hat keine Attacken.`, 'noMoves', { name: mon.name }));
  } else if (rawMoves.length > MOVES_PER_POKEMON) {
    problems.push(problem(index, `${mon.name} hat mehr als ${MOVES_PER_POKEMON} Attacken.`, 'tooManyMoves', { name: mon.name, max: MOVES_PER_POKEMON }));
  } else {
    const learnset = new Set(dex.learnset(mon.speciesId));
    const seen = new Set<string>();
    for (const move of rawMoves) {
      if (typeof move !== 'string') {
        problems.push(problem(index, `${mon.name} hat eine ungültige Attacke.`, 'invalidMove', { name: mon.name }));
        continue;
      }
      if (!DEX.moves.get(move)?.exists) {
        problems.push(problem(index, `Unbekannte Attacke: ${move}.`, 'unknownMove', { moveId: move }));
        continue;
      }
      if (seen.has(move)) {
        problems.push(problem(index, `${mon.name} hat ${moveNameFor(move, 'de')} doppelt.`, 'duplicateMove', { name: mon.name, moveId: move }));
        continue;
      }
      seen.add(move);
      if (!learnset.has(move)) {
        problems.push(problem(index, `${mon.name} kann ${moveNameFor(move, 'de')} nicht erlernen.`, 'notLearnable', { name: mon.name, moveId: move }));
      }
    }
  }

  const rawAbility = raw['ability'];
  if (rawAbility != null && (typeof rawAbility !== 'string' || !speciesAbilities(mon.speciesId).includes(rawAbility))) {
    const label = typeof rawAbility === 'string' ? germanAbilityName(rawAbility) : String(rawAbility);
    problems.push(
      problem(index, `${mon.name} kann die Fähigkeit ${label} nicht haben.`, 'badAbility', {
        name: mon.name,
        abilityId: String(rawAbility),
      }),
    );
  }

  const rawItem = raw['item'];
  if (rawItem != null && knownItemId(rawItem) === null) {
    problems.push(problem(index, `Unbekanntes Item bei ${mon.name}.`, 'unknownItem', { name: mon.name }));
  }

  const rawNature = raw['nature'];
  if (rawNature != null && !knownNatureId(rawNature)) {
    problems.push(problem(index, `Unbekanntes Wesen bei ${mon.name}.`, 'unknownNature', { name: mon.name }));
  }

  return { mon: problems.length ? null : mon, problems };
}

/** Strict `validateTeam` (see team-validation.ts for the options). */
export function validateTeamStrict(raw: unknown, opts: StrictTeamOptions): TeamValidation {
  if (!Array.isArray(raw)) return failure('Kein Team empfangen.', -1, [], 'noTeam');
  if (raw.length < 1) return failure('Das Team braucht mindestens 1 Pokémon.', -1, [], 'minOne');
  const maxSize = opts.maxSize ?? MAX_TEAM_SIZE;
  if (raw.length > maxSize) return failure(`Maximal ${maxSize} Pokémon pro Team.`, -1, [], 'maxTeam', { max: maxSize });

  const problems: TeamProblem[] = [];
  const team: TeamPokemon[] = [];
  raw.forEach((entry, index) => {
    const { mon, problems: monIssues } = monProblems(entry, index, opts.dex);
    problems.push(...monIssues);
    if (mon) team.push(mon);
  });
  if (problems.length) return failure(problems[0].reason, -1, problems);

  if (opts.cup) {
    const cupProblems = opts.cup.teamIssues(team, opts.cupDex).map((issue) => ({
      index: -1,
      reason: cupIssueText(issue),
      key: issue.key,
      params: {
        ...(issue.speciesNum !== undefined ? { speciesNum: issue.speciesNum } : {}),
        ...(issue.moveId ? { moveId: issue.moveId } : {}),
      },
    }));
    if (cupProblems.length) return failure(cupProblems[0].reason, -1, cupProblems);
  }

  return { ok: true, team };
}
