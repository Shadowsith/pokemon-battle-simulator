/**
 * Moves whose base power depends on the battle (target weight, speeds, HP).
 * @pkmn/sim lists them with `basePower: 0` and computes the power in a
 * callback, so the damage calculator needs its own formulas (Gen 6 tables).
 */

/** What the formulas read from the two combatants. */
export interface PowerContext {
  userWeightKg: number;
  targetWeightKg: number;
  userSpeed: number;
  targetSpeed: number;
  userHp: number;
  userMaxHp: number;
  targetHp: number;
  targetMaxHp: number;
  /** Sum of the target's positive stat stages (Punishment). */
  targetPositiveBoosts: number;
}

/** Placeholder power for AI / "is this a damaging move" checks when no battle context exists. */
export const NOMINAL_VARIABLE_POWER = 60;

type PowerFn = (c: PowerContext) => number;

/** Low Kick / Grass Knot: by the target's weight. */
const byTargetWeight: PowerFn = ({ targetWeightKg: w }) =>
  w < 10 ? 20 : w < 25 ? 40 : w < 50 ? 60 : w < 100 ? 80 : w < 200 ? 100 : 120;

/** Heavy Slam / Heat Crash: by how much heavier the user is than the target. */
const byWeightRatio: PowerFn = ({ userWeightKg, targetWeightKg }) => {
  const r = userWeightKg / Math.max(0.1, targetWeightKg);
  return r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
};

/** Flail / Reversal: the lower the user's HP, the stronger. */
const byLowUserHp: PowerFn = ({ userHp, userMaxHp }) => {
  const p = Math.floor((userHp * 48) / Math.max(1, userMaxHp));
  return p <= 1 ? 200 : p <= 4 ? 150 : p <= 9 ? 100 : p <= 16 ? 80 : p <= 32 ? 40 : 20;
};

/** Eruption / Water Spout: scales with the user's remaining HP. */
const byUserHp: PowerFn = ({ userHp, userMaxHp }) => Math.max(1, Math.floor((150 * userHp) / Math.max(1, userMaxHp)));

/** Wring Out / Crush Grip: scales with the target's remaining HP. */
const byTargetHp: PowerFn = ({ targetHp, targetMaxHp }) =>
  Math.max(1, Math.floor(1 + (120 * targetHp) / Math.max(1, targetMaxHp)));

const POWER_FNS: Readonly<Record<string, PowerFn>> = {
  grassknot: byTargetWeight,
  lowkick: byTargetWeight,
  heavyslam: byWeightRatio,
  heatcrash: byWeightRatio,
  flail: byLowUserHp,
  reversal: byLowUserHp,
  eruption: byUserHp,
  waterspout: byUserHp,
  wringout: byTargetHp,
  crushgrip: byTargetHp,
  // Spit Up: 100 per Stockpile layer; the resolver passes the real power.
  spitup: () => 100,
  // Happiness is not modelled: every Pokémon counts as fully friendly (255).
  return: () => 102,
  frustration: () => 1,
  punishment: ({ targetPositiveBoosts }) => Math.min(200, 60 + 20 * targetPositiveBoosts),
  // Nominal values: the resolver passes the real power (rolled / per item / per hit).
  magnitude: () => 70,
  present: () => 40,
  trumpcard: () => 40,
  beatup: () => 10,
  naturalgift: () => 80,
  fling: () => 30,
  // Gyro Ball: faster targets make it stronger (max 150).
  gyroball: ({ userSpeed, targetSpeed }) =>
    Math.min(150, Math.floor((25 * Math.max(1, targetSpeed)) / Math.max(1, userSpeed)) + 1),
  // Electro Ball: stronger the faster the user is than the target.
  electroball: ({ userSpeed, targetSpeed }) => {
    const r = userSpeed / Math.max(1, targetSpeed);
    return r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
  },
};

/** Is `showdownId` a move whose power is computed from the battle? */
export function hasVariablePower(showdownId: string): boolean {
  return showdownId in POWER_FNS;
}

/** The move's base power in this situation, or null for a fixed-power move. */
export function variablePower(showdownId: string, ctx: PowerContext): number | null {
  return POWER_FNS[showdownId]?.(ctx) ?? null;
}

// --- fixed-damage moves -------------------------------------------------

type DamageFn = (c: PowerContext, roll: number) => number;

/** Damage that ignores attack / defense and every modifier (type immunity still applies). */
const FIXED_DAMAGE: Readonly<Record<string, DamageFn>> = {
  seismictoss: () => 100, // the user's level
  nightshade: () => 100,
  sonicboom: () => 20,
  dragonrage: () => 40,
  superfang: ({ targetHp }) => Math.max(1, Math.floor(targetHp / 2)),
  // Psywave: 50-150 % of the user's level (roll 0..1 spans that range).
  psywave: (_c, roll) => Math.max(1, Math.floor((100 * (50 + Math.floor(roll * 101))) / 100)),
  // Endeavor: brings the target down to the user's HP (nothing if it is already lower).
  // Final Gambit: the user's current HP (it faints afterwards via the selfdestruct data).
  finalgambit: ({ userHp }) => userHp,
  // Bide: the resolver passes the real damage (2x what was stored).
  bide: () => 0,
  endeavor: ({ userHp, targetHp }) => Math.max(0, targetHp - userHp),
  // One-hit KO moves (their accuracy is in the move data).
  fissure: ({ targetHp }) => targetHp,
  guillotine: ({ targetHp }) => targetHp,
  horndrill: ({ targetHp }) => targetHp,
  sheercold: ({ targetHp }) => targetHp,
};

// --- reactive moves ------------------------------------------------------

/** Counter / Mirror Coat / Metal Burst: return a multiple of the damage the user just took. */
const REACTIVE: Readonly<Record<string, { category: 'Physical' | 'Special' | null; mult: number }>> = {
  counter: { category: 'Physical', mult: 2 },
  mirrorcoat: { category: 'Special', mult: 2 },
  metalburst: { category: null, mult: 1.5 },
};

export function isReactiveDamage(showdownId: string): boolean {
  return showdownId in REACTIVE;
}

/** Damage `showdownId` sends back for a hit of `taken` damage in `category`, or null when it can't answer that hit. */
export function reactiveDamage(showdownId: string, category: 'Physical' | 'Special', taken: number): number | null {
  const r = REACTIVE[showdownId];
  if (!r || taken <= 0 || (r.category && r.category !== category)) return null;
  return Math.max(1, Math.floor(taken * r.mult));
}

export function hasFixedDamage(showdownId: string): boolean {
  return showdownId in FIXED_DAMAGE;
}

/** The move's fixed damage, or null for a move that uses the damage formula. `roll` is 0..1. */
export function fixedDamage(showdownId: string, ctx: PowerContext, roll: number): number | null {
  return FIXED_DAMAGE[showdownId]?.(ctx, roll) ?? null;
}

// --- moves with a rolled, per-hit or per-resource power ------------------

/** Magnitude 4-10 (power 10 … 150): 5 / 10 / 20 / 30 / 20 / 10 / 5 %. `roll` is 0..1. */
export function magnitudeRoll(roll: number): { level: number; power: number } {
  const table: [number, number, number][] = [
    [0.05, 4, 10],
    [0.15, 5, 30],
    [0.35, 6, 50],
    [0.65, 7, 70],
    [0.85, 8, 90],
    [0.95, 9, 110],
    [1.01, 10, 150],
  ];
  const [, level, power] = table.find(([upTo]) => roll < upTo)!;
  return { level, power };
}

/** Present: 40 % power 40, 30 % power 80, 10 % power 120, 20 % heals the target by ¼ (power null). */
export function presentRoll(roll: number): number | null {
  return roll < 0.4 ? 40 : roll < 0.7 ? 80 : roll < 0.8 ? 120 : null;
}

/** Trump Card: the fewer PP left (after this use), the stronger. */
export function trumpCardPower(ppLeft: number): number {
  return ppLeft >= 4 ? 40 : ppLeft === 3 ? 50 : ppLeft === 2 ? 60 : ppLeft === 1 ? 80 : 200;
}

/** Beat Up (Gen 5+): one hit per healthy party member, power 5 + base Attack / 10. */
export function beatUpPower(baseAttack: number): number {
  return 5 + Math.floor(baseAttack / 10);
}
