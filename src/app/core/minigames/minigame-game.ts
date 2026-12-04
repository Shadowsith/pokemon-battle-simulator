import { MinigameRng } from './minigame-rng';
import {
  MinigameEvent,
  MinigameInput,
  MinigameResult,
  MinigameSeat,
  MinigameSetup,
  MinigameViewBase,
  STEP_MS,
  msToSteps,
} from './minigame-types';
import { rankSeats } from './results';

/** The state fields every game shares; each game extends it with its own JSON-safe data. */
export interface MinigameStateBase {
  /** Steps simulated so far. */
  step: number;
  scores: number[];
}

/** A serialised game: its state plus the RNG position. */
export interface MinigameSnapshot<S extends MinigameStateBase = MinigameStateBase> {
  state: S;
  rng: number;
}

/**
 * Base class of one minigame round. Holds the seats, the seeded RNG, the step
 * counter and the scores; a subclass adds its rules in `applyInput()` and
 * `tick()`, and its view in `makeView()`.
 *
 * The round knows nothing about who drives a seat (local player, NPC or a
 * remote guest): it only receives `MinigameInput`s. All its state lives in one
 * plain `state` object, so `snapshot()` / `restore()` are generic.
 */
export abstract class MinigameGame<S extends MinigameStateBase, V extends MinigameViewBase> {
  readonly seats: readonly MinigameSeat[];
  readonly durationMs: number;
  protected readonly rng: MinigameRng;
  protected state: S;

  constructor(setup: MinigameSetup, durationMs: number) {
    this.seats = setup.seats.map((s) => ({ ...s }));
    this.durationMs = durationMs;
    this.rng = new MinigameRng(setup.seed);
    this.state = this.initialState();
  }

  /** Builds the round's start state (may use `this.rng`, `this.seats`). */
  protected abstract initialState(): S;

  /** Applies one input in the current step (already checked: valid slot, round running). */
  protected abstract applyInput(input: MinigameInput): void;

  /** Advances the rules by one fixed step; pushes what happened into `events`. */
  protected abstract tick(events: MinigameEvent[]): void;

  /** The game-specific view for one viewer. */
  protected abstract makeView(base: MinigameViewBase): V;

  /** Number of steps in a round. */
  get totalSteps(): number {
    return msToSteps(this.durationMs);
  }

  get stepIndex(): number {
    return this.state.step;
  }

  get finished(): boolean {
    return this.state.step >= this.totalSteps;
  }

  /** Feeds one button press / release. Inputs for unknown slots or after the end are ignored. */
  input(input: MinigameInput): void {
    if (this.finished) return;
    if (!this.seats.some((s) => s.slot === input.slot)) return;
    this.applyInput(input);
  }

  /** Simulates one step and returns its events (a final `end` event on the last step). */
  step(): MinigameEvent[] {
    if (this.finished) return [];
    const events: MinigameEvent[] = [];
    this.tick(events);
    this.state.step++;
    if (this.finished) events.push({ kind: 'end' });
    return events;
  }

  /** Read-only snapshot for the screen (and the NPC brains) of `viewer`. */
  view(viewer: number): V {
    const elapsed = this.state.step * STEP_MS;
    return this.makeView({
      viewer,
      timeLeftMs: Math.max(0, this.durationMs - elapsed),
      durationMs: this.durationMs,
      finished: this.finished,
      scores: [...this.state.scores],
    });
  }

  results(): MinigameResult[] {
    return rankSeats(this.seats, this.state.scores);
  }

  snapshot(): MinigameSnapshot<S> {
    return { state: structuredClone(this.state), rng: this.rng.save() };
  }

  restore(snap: MinigameSnapshot<S>): void {
    this.state = structuredClone(snap.state);
    this.rng.restore(snap.rng);
  }

  /** Adds `delta` to a seat's score, never below 0. */
  protected addScore(slot: number, delta: number): void {
    this.state.scores[slot] = Math.max(0, (this.state.scores[slot] ?? 0) + delta);
  }
}
