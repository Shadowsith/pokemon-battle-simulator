/**
 * Plain-data shapes shared by every minigame. Everything here is JSON-safe
 * (no class instances, functions or DOM refs), so inputs, events and views can
 * later be sent over the multiplayer sessions unchanged (docs/minigames-concept.md, 2.2).
 */

/** Fixed simulation rate: every game advances in steps of this length. */
export const STEP_HZ = 60;
export const STEP_MS = 1000 / STEP_HZ;

/** Number of seats (lanes) in every minigame. */
export const SEAT_COUNT = 4;

/** Converts milliseconds to whole fixed steps (rounded). */
export function msToSteps(ms: number): number {
  return Math.round(ms / STEP_MS);
}

/** NPC strength, chosen on the intro screen. */
export type MinigameDifficulty = 'easy' | 'normal' | 'hard';
export const MINIGAME_DIFFICULTIES: readonly MinigameDifficulty[] = ['easy', 'normal', 'hard'];

export function isMinigameDifficulty(v: unknown): v is MinigameDifficulty {
  return v === 'easy' || v === 'normal' || v === 'hard';
}

/** Who drives a seat. Only the session / page care; the rules never look at it. */
export type SeatKind = 'local' | 'npc' | 'remote';

/** One button press or release of one seat, stamped with the step it happened in. */
export interface MinigameInput {
  slot: number;
  button: string;
  kind: 'down' | 'up';
  step: number;
}

/** A thing that happened during a step (drives sounds and short effects in the view). */
export interface MinigameEvent {
  kind: string;
  /** The seat it concerns; absent for global events (round end). */
  slot?: number;
  /** Optional extra data (score delta, lamp level, rock id …). */
  value?: number;
}

/** One seat at the start of a round. */
export interface MinigameSeat {
  slot: number;
  /** National dex number of the seat's Pokémon (cosmetic only). */
  species: number;
  kind: SeatKind;
}

/** Everything a game needs to start a round; JSON-safe so a host can send it to a guest. */
export interface MinigameSetup {
  seed: string;
  seats: MinigameSeat[];
}

/** Fields every game's view carries, next to its own per-game data. */
export interface MinigameViewBase {
  /** The slot the view was made for (the viewer's own lane). */
  viewer: number;
  /** Round time left in ms (counts down from the round length to 0). */
  timeLeftMs: number;
  /** Round length in ms. */
  durationMs: number;
  finished: boolean;
  scores: number[];
}

/** Final placing of one seat. */
export interface MinigameResult {
  slot: number;
  species: number;
  score: number;
  /** 1-based place; tied scores share a place. */
  place: number;
}
