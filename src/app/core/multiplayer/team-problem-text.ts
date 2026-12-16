import type { Language, Translator } from '../models/language.model';
import { abilityNameFor, moveNameFor, speciesNameFor } from '../models/game-names';
import type { TeamProblem } from './team-validation';

/**
 * One validation problem in the viewer's language: its key translated with
 * the move / ability / species names of that language. A problem without a
 * key (lenient validation) keeps its German sentence.
 */
export function teamProblemText(problem: TeamProblem, lang: Language, t: Translator): string {
  if (!problem.key) return problem.reason;
  const p = problem.params ?? {};
  const species = p.speciesNum !== undefined ? speciesNameFor(p.speciesNum, lang) : undefined;
  const name = species ?? p.name ?? '';
  const params: Record<string, unknown> = {
    name,
    // `multiplayer.validation.unknownSpecies` names the Pokémon `{{id}}`.
    id: name,
    move: p.moveId ? moveNameFor(p.moveId, lang, p.moveId) : '',
    ability: p.abilityId ? abilityNameFor(p.abilityId, lang, p.abilityId) : '',
    ...(p.max !== undefined ? { max: p.max } : {}),
  };
  const text = t(problem.key, params);
  // An unknown key comes back as itself: fall back to the German sentence.
  return text === problem.key ? problem.reason : text;
}
