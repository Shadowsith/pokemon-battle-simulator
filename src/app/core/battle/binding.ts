/**
 * Partial trapping moves (Bind, Wrap, Fire Spin, Clamp, Whirlpool, Sand Tomb,
 * Magma Storm, Infestation): the target can't leave the field and loses 1/8 of
 * its max HP at the end of each turn for 4-5 turns. The user's Grip Claw makes
 * the hold last 7 turns, its Binding Band raises the tick to 1/6 (Gen 6).
 * Shed Shell is not modelled.
 */
const BIND_MOVES = new Set(['bind', 'wrap', 'firespin', 'clamp', 'whirlpool', 'sandtomb', 'magmastorm', 'infestation']);

export function isBindMove(showdownId: string): boolean {
  return BIND_MOVES.has(showdownId);
}

/** Damaging end-of-turn ticks: 4 or 5 (`roll` is 0..1), always 7 with a Grip Claw. */
export function bindTurns(roll: number, gripClaw = false): number {
  if (gripClaw) return 7;
  return roll < 0.5 ? 4 : 5;
}

/** HP lost per tick: 1/8, 1/6 when the trapper holds a Binding Band. */
export function bindDamage(maxHp: number, bindingBand = false): number {
  return Math.max(1, Math.floor(maxHp / (bindingBand ? 6 : 8)));
}
