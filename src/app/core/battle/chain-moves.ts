/**
 * Moves that grow stronger with every consecutive use: Rollout and Ice Ball
 * (30 base power, doubling each hit, locked in for 5 hits) and Fury Cutter
 * (40, doubling up to 160). A miss, a failed move or any other move ends the
 * chain. Defense Curl's extra doubling is not modelled.
 */
export const ROLLOUT_HITS = 5;

const LOCKED = new Set(['rollout', 'iceball']);
const GROWING = new Set(['rollout', 'iceball', 'furycutter']);

export function isChainMove(showdownId: string): boolean {
  return GROWING.has(showdownId);
}

const RAMPAGE = new Set(['outrage', 'thrash', 'petaldance']);

/** Outrage / Thrash / Petal Dance: 2-3 forced turns, then the user is confused. */
export function isRampageMove(showdownId: string): boolean {
  return RAMPAGE.has(showdownId);
}

/** Uproar: 90 power, 2-5 turns, no sleep while it lasts, no confusion afterwards. */
export function isUproar(showdownId: string): boolean {
  return showdownId === 'uproar';
}

/** Turns of a rampage (2-3) or an Uproar (2-5); `roll` is 0..1. */
export function rampageTurns(roll: number, showdownId = 'outrage'): number {
  return isUproar(showdownId) ? 2 + Math.min(3, Math.floor(roll * 4)) : roll < 0.5 ? 2 : 3;
}

/** Rollout / Ice Ball lock their user into the move until the chain ends. */
export function locksUser(showdownId: string): boolean {
  return LOCKED.has(showdownId);
}

/** Base-power multiplier after `previousHits` consecutive hits. */
export function chainPowerMult(showdownId: string, previousHits: number): number {
  const doublings = showdownId === 'furycutter' ? Math.min(previousHits, 2) : previousHits;
  return 2 ** doublings;
}
