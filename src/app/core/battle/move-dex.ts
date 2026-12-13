import { Dex } from '@pkmn/sim';

/**
 * The one move data source for battle rules (decision D4 in
 * `.omc/plans/battle-logic-open-items.md`): every move lookup that feeds the
 * engine reads Gen 8 values from here, so power, accuracy, PP, priority,
 * targets and flags no longer depend on which code path asks. Moves Gen 8
 * dropped (`isNonstandard: 'Past'`, e.g. Pursuit, Hidden Power) keep their
 * last known data, which `forGen(8)` still serves. Species, items, abilities
 * and natures stay on the Gen 6 dex (the app's data scope).
 */
export const MOVE_DEX = Dex.forGen(8);
