/**
 * Moves whose fixed base power is multiplied when a condition holds
 * (@pkmn/sim's `onBasePower`): Acrobatics, Payback, Avalanche, Revenge, Hex,
 * Venoshock, Assurance, Smelling Salts, Wake-Up Slap and Stored Power.
 */

/** What the conditions look at. */
export interface ConditionFacts {
  userHasItem: boolean;
  /** A Pokémon of the user's side fainted during the previous turn (Retaliate). */
  allyFaintedLastTurn: boolean;
  /** The target has already acted this turn. */
  targetMoved: boolean;
  /** The target hit the user earlier this turn. */
  userHitByTarget: boolean;
  /** The target took damage earlier this turn. */
  targetDamagedThisTurn: boolean;
  targetStatus: string | null;
  /** Sum of the user's positive stat stages. */
  userPositiveBoosts: number;
}

const WHEN: Readonly<Record<string, (f: ConditionFacts) => number>> = {
  acrobatics: (f) => (f.userHasItem ? 1 : 2),
  retaliate: (f) => (f.allyFaintedLastTurn ? 2 : 1),
  payback: (f) => (f.targetMoved ? 2 : 1),
  avalanche: (f) => (f.userHitByTarget ? 2 : 1),
  revenge: (f) => (f.userHitByTarget ? 2 : 1),
  hex: (f) => (f.targetStatus ? 2 : 1),
  venoshock: (f) => (f.targetStatus === 'psn' || f.targetStatus === 'tox' ? 2 : 1),
  assurance: (f) => (f.targetDamagedThisTurn ? 2 : 1),
  smellingsalts: (f) => (f.targetStatus === 'par' ? 2 : 1),
  wakeupslap: (f) => (f.targetStatus === 'slp' ? 2 : 1),
  // 20 + 20 per stage: a multiple of the data's base power 20.
  storedpower: (f) => 1 + f.userPositiveBoosts,
};

/** The base-power multiplier of `showdownId` in this situation (1 for other moves). */
export function conditionalPowerMult(showdownId: string, facts: ConditionFacts): number {
  return WHEN[showdownId]?.(facts) ?? 1;
}

/** Status a move cures from its target on a hit (Smelling Salts → paralysis, Wake-Up Slap → sleep). */
export function curedByHit(showdownId: string): 'par' | 'slp' | null {
  return showdownId === 'smellingsalts' ? 'par' : showdownId === 'wakeupslap' ? 'slp' : null;
}
