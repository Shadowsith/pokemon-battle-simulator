import { MinigameGame, MinigameStateBase } from '../minigame-game';
import {
  MinigameEvent,
  MinigameInput,
  MinigameSetup,
  MinigameViewBase,
  STEP_MS,
  msToSteps,
} from '../minigame-types';
import { GRAB } from './grab-config';

/** One lifted cover in one lane: a berry or a decoy underneath. */
export interface GrabReveal {
  id: number;
  lane: number;
  /** Step the cover lifts. */
  open: number;
  /** Step the cover closes again. */
  close: number;
  decoy: boolean;
  /** Already grabbed by a tap. */
  grabbed: boolean;
}

export interface GrabSeatState {
  lastTap: number;
  /** Cannot grab until this step (grabbed a decoy). */
  stunnedUntil: number;
  grabs: number;
  zaps: number;
}

export interface GrabState extends MinigameStateBase {
  reveals: GrabReveal[];
  seats: GrabSeatState[];
  /** Events produced by inputs, delivered with the next step (JSON-safe). */
  pending: MinigameEvent[];
}

export interface GrabRevealView {
  id: number;
  lane: number;
  /** 0 when the cover lifts, 1 when it closes. */
  progress: number;
  /** ms until the cover closes (negative = already closed, for NPCs). */
  msUntilClose: number;
  decoy: boolean;
  grabbed: boolean;
}

export interface GrabSeatView {
  slot: number;
  species: number;
  score: number;
  stunned: boolean;
}

export interface GrabView extends MinigameViewBase {
  decoySpecies: number;
  seats: GrabSeatView[];
  /** Covers currently lifted. */
  reveals: GrabRevealView[];
}

/**
 * "Zugriff": a cover lifts in each lane at random times, showing a berry or a
 * decoy (a Voltorb). Tap while a berry is open to grab it (+1, it flies to the
 * Pokémon); tapping a decoy costs a point and stuns. A tap with no open cover
 * just whiffs. Most points wins.
 */
export class GrabGame extends MinigameGame<GrabState, GrabView> {
  private readonly minTapSteps = Math.max(1, Math.ceil(GRAB.minTapIntervalMs / STEP_MS));

  constructor(setup: MinigameSetup, durationMs: number = GRAB.durationMs) {
    super(setup, durationMs);
  }

  protected initialState(): GrabState {
    return {
      step: 0,
      scores: [0, 0, 0, 0],
      reveals: this.planReveals(),
      seats: [0, 1, 2, 3].map(() => ({ lastTap: -1000, stunnedUntil: 0, grabs: 0, zaps: 0 })),
      pending: [],
    };
  }

  /** Rolls the cover schedule of every lane from the seed. */
  private planReveals(): GrabReveal[] {
    const reveals: GrabReveal[] = [];
    const d = this.durationMs;
    const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
    let id = 0;
    for (const { slot } of this.seats) {
      let t = GRAB.leadInMs;
      while (t < d - GRAB.tailMs) {
        const u = t / d;
        const dur = lerp(GRAB.revealStartMs, GRAB.revealEndMs, u);
        const decoyChance = t >= GRAB.decoyFromMs ? GRAB.decoyChanceLate : GRAB.decoyChance;
        reveals.push({
          id: id++,
          lane: slot,
          open: msToSteps(t),
          close: msToSteps(t + dur),
          decoy: this.rng.chance(decoyChance),
          grabbed: false,
        });
        const gap = this.rng.range(lerp(GRAB.gapStartMs[0], GRAB.gapEndMs[0], u), lerp(GRAB.gapStartMs[1], GRAB.gapEndMs[1], u));
        t += dur + gap;
      }
    }
    return reveals;
  }

  protected applyInput(input: MinigameInput): void {
    if (input.button !== GRAB.button || input.kind !== 'down') return;
    const now = this.state.step;
    const seat = this.state.seats[input.slot];
    if (now - seat.lastTap < this.minTapSteps) return;
    seat.lastTap = now;
    if (now < seat.stunnedUntil) return; // stunned: the tap does nothing

    const reveal = this.state.reveals.find((r) => r.lane === input.slot && !r.grabbed && r.open <= now && now < r.close);
    if (!reveal) {
      this.state.pending.push({ kind: 'whiff', slot: input.slot });
      return;
    }
    reveal.grabbed = true;
    if (reveal.decoy) {
      this.addScore(input.slot, GRAB.scoreDecoy);
      seat.zaps++;
      seat.stunnedUntil = now + msToSteps(GRAB.stunMs);
      this.state.pending.push({ kind: 'zap', slot: input.slot, value: GRAB.scoreDecoy });
    } else {
      this.addScore(input.slot, GRAB.scoreBerry);
      seat.grabs++;
      this.state.pending.push({ kind: 'grab', slot: input.slot, value: GRAB.scoreBerry });
    }
  }

  protected tick(events: MinigameEvent[]): void {
    events.push(...this.state.pending);
    this.state.pending = [];
    const now = this.state.step;
    for (const r of this.state.reveals) {
      if (r.open === now) events.push({ kind: 'lift', slot: r.lane, value: r.id });
    }
  }

  protected makeView(base: MinigameViewBase): GrabView {
    const now = this.state.step;
    return {
      ...base,
      decoySpecies: GRAB.decoySpecies,
      seats: this.seats.map(({ slot, species }) => {
        const s = this.state.seats[slot];
        return {
          slot,
          species,
          score: this.state.scores[slot],
          stunned: now < s.stunnedUntil,
        };
      }),
      reveals: this.state.reveals
        .filter((r) => r.open <= now && now < r.close)
        .map((r) => ({
          id: r.id,
          lane: r.lane,
          progress: (now - r.open) / Math.max(1, r.close - r.open),
          msUntilClose: (r.close - now) * STEP_MS,
          decoy: r.decoy,
          grabbed: r.grabbed,
        })),
    };
  }

  /** Grab / zap counters of a seat (tests, stats). */
  stats(slot: number): { grabs: number; zaps: number } {
    const s = this.state.seats[slot];
    return { grabs: s.grabs, zaps: s.zaps };
  }

  /** The rolled schedule (tests only). */
  revealPlan(): readonly GrabReveal[] {
    return this.state.reveals;
  }
}
