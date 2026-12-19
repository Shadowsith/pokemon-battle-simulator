import { MOVE_DEX } from './move-dex';
import type { Move } from '../models/move.model';
import type { BattlePokemon } from '../models/pokemon.model';

/**
 * Per-side field conditions (Gen 8 rules): entry hazards laid by Spikes,
 * Toxic Spikes and Stealth Rock, and the two screens Reflect and Light
 * Screen with their remaining turns. Pure functions - no Angular, no DOM;
 * the battle state keeps one {@link SideConditions} record per side and the
 * engine applies the changes.
 */

/** One side's hazards and screens; plain and serialisable for the wire. */
export interface SideConditions {
  /** Layers of Spikes (0-3): a switch-in loses 1/8, 1/6, 1/4 of max HP. */
  spikes: number;
  /** Layers of Toxic Spikes (0-2): a switch-in is poisoned / badly poisoned. */
  toxicSpikes: number;
  /** Stealth Rock is up (it stacks no layers). */
  stealthRock: boolean;
  /** Sticky Web is up (Gen 6): a grounded switch-in loses one Speed stage. Missing on old wire views. */
  stickyWeb?: boolean;
  /** Turns left of Reflect (0 = none). */
  reflect: number;
  /** Turns left of Light Screen (0 = none). */
  lightScreen: number;
}

export const SPIKES_LAYERS = 3;
export const TOXIC_SPIKES_LAYERS = 2;
/** How many turns a screen lasts, counting the turn it was set (Gen 8: 5). */
export const SCREEN_TURNS = 5;
/** Doubles screen damage reduction (Gen 8, 4096-based like the reference). */
export const SCREEN_DOUBLES = 2732 / 4096;
/** Singles screen damage reduction. */
export const SCREEN_SINGLES = 0.5;

/** The hazard a move lays on the foe's side, or null. */
export type HazardKind = 'spikes' | 'toxicspikes' | 'stealthrock' | 'stickyweb';

const HAZARD_MOVES: Record<string, HazardKind> = {
  spikes: 'spikes',
  toxicspikes: 'toxicspikes',
  stealthrock: 'stealthrock',
  stickyweb: 'stickyweb',
};

/** The screen a move sets up on its own side, or null. */
export type ScreenKind = 'reflect' | 'lightscreen';

const SCREEN_MOVES: Record<string, ScreenKind> = {
  reflect: 'reflect',
  lightscreen: 'lightscreen',
};

export function freshSideConditions(): SideConditions {
  return { spikes: 0, toxicSpikes: 0, stealthRock: false, stickyWeb: false, reflect: 0, lightScreen: 0 };
}

/** The hazard `move` lays on the foe's side, or null. */
export function moveSetsHazard(move: Pick<Move, 'showdownId'>): HazardKind | null {
  return HAZARD_MOVES[move.showdownId] ?? null;
}

/** The screen `move` sets up on its own side, or null. */
export function moveSetsScreen(move: Pick<Move, 'showdownId'>): ScreenKind | null {
  return SCREEN_MOVES[move.showdownId] ?? null;
}

/**
 * One more layer of `hazard` on `conditions`; null when the hazard is
 * already at its cap (the move fails then).
 */
export function addHazardLayer(
  conditions: SideConditions,
  hazard: HazardKind,
): SideConditions | null {
  if (hazard === 'spikes' && conditions.spikes >= SPIKES_LAYERS) return null;
  if (hazard === 'toxicspikes' && conditions.toxicSpikes >= TOXIC_SPIKES_LAYERS) return null;
  if (hazard === 'stealthrock' && conditions.stealthRock) return null;
  if (hazard === 'stickyweb') return conditions.stickyWeb ? null : { ...conditions, stickyWeb: true };
  if (hazard === 'spikes') return { ...conditions, spikes: conditions.spikes + 1 };
  if (hazard === 'toxicspikes') return { ...conditions, toxicSpikes: conditions.toxicSpikes + 1 };
  return { ...conditions, stealthRock: true };
}

/** A screen with `turns` turns left; null when the same screen is already up. */
export function startScreen(
  conditions: SideConditions,
  screen: ScreenKind,
  turns: number = SCREEN_TURNS,
): SideConditions | null {
  if (screenTurns(conditions, screen) > 0) return null;
  return screen === 'reflect' ? { ...conditions, reflect: turns } : { ...conditions, lightScreen: turns };
}

/** Turns a screen has left on this side (0 = none). */
export function screenTurns(conditions: SideConditions, screen: ScreenKind): number {
  return screen === 'reflect' ? conditions.reflect : conditions.lightScreen;
}

/**
 * Whether the Pokémon touches the ground: not Flying-type, no Air Balloon,
 * no Levitate. Hazards other than Stealth Rock only affect grounded Pokémon.
 */
export function isGrounded(mon: Pick<BattlePokemon, 'types' | 'item' | 'ability'>): boolean {
  const types = mon.types.map((t) => t.toLowerCase());
  if (types.includes('flying')) return false;
  if (mon.item === 'airballoon') return false;
  if (mon.ability === 'levitate') return false;
  return true;
}

/** One hazard that hurts `mon` as it switches in. */
export interface HazardHit {
  kind: 'stealthrock' | 'spikes';
  damage: number;
}

/**
 * The damage `mon` takes from the hazards on its own side as it enters:
 * Spikes 1/8, 1/6, 1/4 of max HP by layer count and Stealth Rock 1/8 ×
 * Rock effectiveness only touch grounded Pokémon; Stealth Rock hits
 * everything. At least 1 HP.
 */
export function entryHazardDamage(conditions: SideConditions, mon: BattlePokemon): HazardHit[] {
  const hits: HazardHit[] = [];
  const grounded = isGrounded(mon);
  if (grounded && conditions.spikes > 0) {
    const fraction = conditions.spikes === 1 ? 8 : conditions.spikes === 2 ? 6 : 4;
    hits.push({ kind: 'spikes', damage: Math.max(1, Math.floor(mon.maxHp / fraction)) });
  }
  if (conditions.stealthRock) {
    const eff = Math.pow(2, MOVE_DEX.getEffectiveness('Rock', mon.types));
    hits.push({ kind: 'stealthrock', damage: Math.max(1, Math.floor((mon.maxHp * eff) / 8)) });
  }
  return hits;
}

/** Whether Sticky Web on `mon`'s own side slows it as it enters: only a grounded Pokémon (Gen 6). */
export function stickyWebOnEntry(conditions: SideConditions, mon: BattlePokemon): boolean {
  return !!conditions.stickyWeb && isGrounded(mon);
}

/**
 * What Toxic Spikes on `mon`'s own side do to it as it enters: nothing when
 * it isn't grounded, `absorb` when a grounded Poison-type soaks the layers
 * up, otherwise poison (1 layer) or bad poison (2 layers). Steel-types are
 * immune.
 */
export function toxicSpikesOnEntry(
  conditions: SideConditions,
  mon: BattlePokemon,
): { absorb: boolean; status: 'psn' | 'tox' | null } {
  if (!conditions.toxicSpikes || !isGrounded(mon)) return { absorb: false, status: null };
  const types = mon.types.map((t) => t.toLowerCase());
  if (types.includes('poison')) return { absorb: true, status: null };
  if (types.includes('steel')) return { absorb: false, status: null };
  return { absorb: false, status: conditions.toxicSpikes >= 2 ? 'tox' : 'psn' };
}

/**
 * The damage multiplier of the screen standing on the defender's side:
 * 1/2 in singles and 2732/4096 in doubles (Gen 8), 1 against a critical hit
 * or without the screen for the move's category.
 */
export function screenDamageMult(
  conditions: SideConditions,
  move: Pick<Move, 'showdownId'>,
  doubles: boolean,
  crit: boolean,
): number {
  if (crit) return 1;
  const category = MOVE_DEX.moves.get(move.showdownId)?.category;
  const screen: ScreenKind | null =
    category === 'Physical' ? 'reflect' : category === 'Special' ? 'lightscreen' : null;
  if (!screen || screenTurns(conditions, screen) <= 0) return 1;
  return doubles ? SCREEN_DOUBLES : SCREEN_SINGLES;
}

/** The side's conditions without any hazards (Rapid Spin's clear). */
export function clearHazards(conditions: SideConditions): SideConditions {
  return conditions.spikes || conditions.toxicSpikes || conditions.stealthRock || conditions.stickyWeb
    ? { ...conditions, spikes: 0, toxicSpikes: 0, stealthRock: false, stickyWeb: false }
    : conditions;
}

/** Both sides' hazards gone, the `target` side's screens gone (Defog's clear). */
export function defogClear(userSide: SideConditions, targetSide: SideConditions): {
  user: SideConditions;
  target: SideConditions;
} {
  const userCleared = clearHazards(userSide);
  const targetCleared = clearHazards(targetSide);
  return {
    user: userCleared,
    target: targetCleared.reflect || targetCleared.lightScreen
      ? { ...targetCleared, reflect: 0, lightScreen: 0 }
      : targetCleared,
  };
}

/**
 * Count both sides' screens one round down at the end of the turn; returns
 * the screens that just ended, and the next conditions per side (a new
 * object only when something changed).
 */
export function tickScreens(
  player: SideConditions,
  opponent: SideConditions,
): {
  player: SideConditions;
  opponent: SideConditions;
  ended: { side: 'player' | 'opponent'; screen: ScreenKind }[];
} {
  const tick = (side: 'player' | 'opponent', conds: SideConditions) => {
    const next = { ...conds };
    const ended: { side: 'player' | 'opponent'; screen: ScreenKind }[] = [];
    if (next.reflect > 0 && --next.reflect === 0) ended.push({ side, screen: 'reflect' });
    if (next.lightScreen > 0 && --next.lightScreen === 0) ended.push({ side, screen: 'lightscreen' });
    return { next, ended };
  };
  const p = tick('player', player);
  const o = tick('opponent', opponent);
  return { player: p.next, opponent: o.next, ended: [...p.ended, ...o.ended] };
}
