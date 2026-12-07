import { MinigameGame, MinigameStateBase } from '../minigame-game';
import {
  MinigameEvent,
  MinigameInput,
  MinigameSetup,
  MinigameViewBase,
  STEP_MS,
  msToSteps,
} from '../minigame-types';
import { CUT } from './cut-config';

/** One sliding log in one lane. */
export interface CutLog {
  id: number;
  lane: number;
  /** Step the log enters the lane. */
  spawn: number;
  /** Step its mark crosses the centre line. */
  target: number;
  /** Step the log has fully left the lane. */
  exit: number;
  /** True when the log enters from the left. */
  fromLeft: boolean;
  /** Already cut by a tap. */
  cut: boolean;
}

export interface CutSeatState {
  lastTap: number;
  perfects: number;
  cuts: number;
  misses: number;
}

export interface CutState extends MinigameStateBase {
  logs: CutLog[];
  seats: CutSeatState[];
  /** Events produced by inputs, delivered with the next step (JSON-safe). */
  pending: MinigameEvent[];
}

export interface CutLogView {
  id: number;
  lane: number;
  /** 0 when the log enters, 1 when it has left. */
  progress: number;
  /** Signed ms until the mark crosses the line (negative = already past). */
  timeToMarkMs: number;
  fromLeft: boolean;
  cut: boolean;
}

export interface CutSeatView {
  slot: number;
  species: number;
  score: number;
}

export interface CutView extends MinigameViewBase {
  /** Centre line position in % of the lane width. */
  linePct: number;
  seats: CutSeatView[];
  /** Logs currently visible in a lane. */
  logs: CutLogView[];
}

/**
 * "Kerbenschnitt": a log slides past the centre line of each lane with a mark
 * on it. Tap when the mark crosses the line: perfect (±90 ms) scores +2 with
 * a sparkle, good (±220 ms) scores +1, a worse tap inside the whiff window is
 * a miss (0), a tap with no mark near just whiffs. Most points wins.
 */
export class CutGame extends MinigameGame<CutState, CutView> {
  private readonly minTapSteps = Math.max(1, Math.ceil(CUT.minTapIntervalMs / STEP_MS));

  constructor(setup: MinigameSetup, durationMs: number = CUT.durationMs) {
    super(setup, durationMs);
  }

  protected initialState(): CutState {
    return {
      step: 0,
      scores: [0, 0, 0, 0],
      logs: this.planLogs(),
      seats: [0, 1, 2, 3].map(() => ({ lastTap: -1000, perfects: 0, cuts: 0, misses: 0 })),
      pending: [],
    };
  }

  /** Rolls the log schedule of every lane from the seed. */
  private planLogs(): CutLog[] {
    const logs: CutLog[] = [];
    const d = this.durationMs;
    const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
    let id = 0;
    for (const { slot } of this.seats) {
      let t = CUT.leadInMs + CUT.slideMs / 2;
      while (t < d - CUT.tailMs) {
        const u = t / d;
        const half = msToSteps(CUT.slideMs / 2);
        logs.push({
          id: id++,
          lane: slot,
          spawn: msToSteps(t) - half,
          target: msToSteps(t),
          exit: msToSteps(t) + half,
          fromLeft: this.rng.chance(0.5),
          cut: false,
        });
        const gap = this.rng.range(lerp(CUT.gapStartMs[0], CUT.gapEndMs[0], u), lerp(CUT.gapStartMs[1], CUT.gapEndMs[1], u));
        t += gap;
      }
    }
    return logs;
  }

  protected applyInput(input: MinigameInput): void {
    if (input.button !== CUT.button || input.kind !== 'down') return;
    const now = this.state.step;
    const seat = this.state.seats[input.slot];
    if (now - seat.lastTap < this.minTapSteps) return;
    seat.lastTap = now;

    // The nearest uncut log of this lane within the whiff window.
    let best: CutLog | null = null;
    let bestDist = Infinity;
    for (const log of this.state.logs) {
      if (log.lane !== input.slot || log.cut) continue;
      const dist = Math.abs(now - log.target);
      if (dist * STEP_MS <= CUT.whiffMs && dist < bestDist) {
        best = log;
        bestDist = dist;
      }
    }
    if (!best) {
      this.state.pending.push({ kind: 'whiff', slot: input.slot });
      return;
    }
    best.cut = true;
    const distMs = bestDist * STEP_MS;
    if (distMs <= CUT.perfectMs) {
      this.addScore(input.slot, CUT.scorePerfect);
      seat.perfects++;
      this.state.pending.push({ kind: 'perfect', slot: input.slot, value: CUT.scorePerfect });
    } else if (distMs <= CUT.goodMs) {
      this.addScore(input.slot, CUT.scoreGood);
      seat.cuts++;
      this.state.pending.push({ kind: 'cut', slot: input.slot, value: CUT.scoreGood });
    } else {
      seat.misses++;
      this.state.pending.push({ kind: 'miss', slot: input.slot });
    }
  }

  protected tick(events: MinigameEvent[]): void {
    events.push(...this.state.pending);
    this.state.pending = [];
    const now = this.state.step;
    for (const log of this.state.logs) {
      if (log.spawn === now) events.push({ kind: 'logSpawn', slot: log.lane, value: log.id });
    }
  }

  protected makeView(base: MinigameViewBase): CutView {
    const now = this.state.step;
    return {
      ...base,
      linePct: 50,
      seats: this.seats.map(({ slot, species }) => ({
        slot,
        species,
        score: this.state.scores[slot],
      })),
      logs: this.state.logs
        .filter((l) => l.spawn <= now && l.exit > now)
        .map((l) => ({
          id: l.id,
          lane: l.lane,
          progress: (now - l.spawn) / Math.max(1, l.exit - l.spawn),
          timeToMarkMs: (l.target - now) * STEP_MS,
          fromLeft: l.fromLeft,
          cut: l.cut,
        })),
    };
  }

  /** Perfect / cut / miss counters of a seat (tests, stats). */
  stats(slot: number): { perfects: number; cuts: number; misses: number } {
    const s = this.state.seats[slot];
    return { perfects: s.perfects, cuts: s.cuts, misses: s.misses };
  }

  /** The rolled schedule (tests only). */
  logPlan(): readonly CutLog[] {
    return this.state.logs;
  }
}
