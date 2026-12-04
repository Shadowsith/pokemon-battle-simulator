import { MinigameGame, MinigameStateBase } from '../minigame-game';
import { MinigameEvent, MinigameInput, MinigameSetup, MinigameViewBase, STEP_MS, msToSteps } from '../minigame-types';
import { HARDEN } from './harden-config';

/** One falling rock (or decoy pebble shower) in one lane. */
export interface HardenRock {
  id: number;
  lane: number;
  /** Step its shadow appears. */
  spawn: number;
  /** Step it lands. */
  impact: number;
  decoy: boolean;
}

export interface HardenSeatState {
  /** Härtner active. */
  hard: boolean;
  /** Step Härtner was last switched on. */
  hardSince: number;
  gauge: number;
  /** Forced soft until this step (gauge ran empty). */
  exhaustedUntil: number;
  /** Cannot brace until this step (was hit). */
  stunnedUntil: number;
  blocks: number;
  perfects: number;
  hits: number;
}

export interface HardenState extends MinigameStateBase {
  rocks: HardenRock[];
  seats: HardenSeatState[];
}

export interface HardenRockView {
  id: number;
  lane: number;
  /** 0 when the shadow appears, 1 at impact. */
  progress: number;
  impactInMs: number;
  decoy: boolean;
}

export interface HardenSeatView {
  slot: number;
  species: number;
  hard: boolean;
  gauge: number;
  exhausted: boolean;
  stunned: boolean;
  score: number;
}

export interface HardenView extends MinigameViewBase {
  maxGauge: number;
  seats: HardenSeatView[];
  /** Rocks whose shadow is visible now. */
  rocks: HardenRockView[];
}

/**
 * "Steinschlag": rocks tumble into the four lanes; a growing shadow warns
 * before each lands. Holding Härtner makes the Pokémon hard so the rock
 * bounces off, but the Härte-Leiste drains while holding and an empty gauge
 * forces a pause. A rock on a soft Pokémon costs a point and stuns it.
 */
export class HardenGame extends MinigameGame<HardenState, HardenView> {
  constructor(setup: MinigameSetup, durationMs: number = HARDEN.durationMs) {
    super(setup, durationMs);
  }

  protected initialState(): HardenState {
    return {
      step: 0,
      scores: [0, 0, 0, 0],
      rocks: this.planRocks(),
      seats: [0, 1, 2, 3].map(() => ({
        hard: false,
        hardSince: -1000,
        gauge: HARDEN.maxGauge,
        exhaustedUntil: 0,
        stunnedUntil: 0,
        blocks: 0,
        perfects: 0,
        hits: 0,
      })),
    };
  }

  /** Rolls the whole rock schedule for the round from the seed. */
  private planRocks(): HardenRock[] {
    const rocks: HardenRock[] = [];
    const d = this.durationMs;
    const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
    let t = HARDEN.leadInMs + HARDEN.warnStartMs;
    let id = 0;
    while (t < d - HARDEN.tailMs) {
      const u = t / d;
      const warn = lerp(HARDEN.warnStartMs, HARDEN.warnEndMs, u);
      let lanes = [this.rng.int(4)];
      if (d - t <= HARDEN.allLanesFromEndMs && this.rng.chance(HARDEN.allLanesChance)) lanes = [0, 1, 2, 3];
      else if (t >= HARDEN.doubleFromMs && this.rng.chance(HARDEN.doubleChance)) lanes = this.rng.shuffle([0, 1, 2, 3]).slice(0, 2);
      for (const lane of lanes) {
        const decoy = t >= HARDEN.decoyFromMs && this.rng.chance(HARDEN.decoyChance);
        rocks.push({ id: id++, lane, spawn: msToSteps(t - warn), impact: msToSteps(t), decoy });
      }
      const gap = this.rng.range(lerp(HARDEN.gapStartMs[0], HARDEN.gapEndMs[0], u), lerp(HARDEN.gapStartMs[1], HARDEN.gapEndMs[1], u));
      t += gap;
    }
    return rocks;
  }

  protected applyInput(input: MinigameInput): void {
    if (input.button !== HARDEN.button) return;
    const seat = this.state.seats[input.slot];
    const now = this.state.step;
    if (input.kind === 'up') {
      seat.hard = false;
      return;
    }
    if (seat.hard || now < seat.exhaustedUntil || now < seat.stunnedUntil || seat.gauge <= 0) return;
    seat.hard = true;
    seat.hardSince = now;
  }

  protected tick(events: MinigameEvent[]): void {
    const now = this.state.step;
    const dt = STEP_MS / 1000;
    for (const { slot } of this.seats) {
      const seat = this.state.seats[slot];
      if (seat.hard) {
        seat.gauge = Math.max(0, seat.gauge - HARDEN.drainPerSecond * dt);
        if (seat.gauge <= 0) {
          seat.hard = false;
          seat.exhaustedUntil = now + msToSteps(HARDEN.exhaustedMs);
          events.push({ kind: 'exhausted', slot });
        }
      } else {
        seat.gauge = Math.min(HARDEN.maxGauge, seat.gauge + HARDEN.refillPerSecond * dt);
      }
    }

    const perfectSteps = msToSteps(HARDEN.perfectMs);
    for (const rock of this.state.rocks) {
      if (rock.spawn === now) events.push({ kind: 'rockSpawn', slot: rock.lane, value: rock.id });
      if (rock.impact !== now) continue;
      const slot = rock.lane;
      if (!this.seats.some((s) => s.slot === slot)) continue;
      const seat = this.state.seats[slot];
      if (rock.decoy) {
        events.push({ kind: 'decoy', slot, value: rock.id });
      } else if (seat.hard) {
        const perfect = now - seat.hardSince <= perfectSteps;
        const delta = perfect ? HARDEN.scorePerfect : HARDEN.scoreBlock;
        this.addScore(slot, delta);
        seat.blocks++;
        if (perfect) seat.perfects++;
        events.push({ kind: perfect ? 'perfect' : 'block', slot, value: delta });
      } else {
        this.addScore(slot, HARDEN.scoreHit);
        seat.hits++;
        seat.stunnedUntil = now + msToSteps(HARDEN.stunMs);
        events.push({ kind: 'hit', slot, value: HARDEN.scoreHit });
      }
    }
  }

  protected makeView(base: MinigameViewBase): HardenView {
    const now = this.state.step;
    return {
      ...base,
      maxGauge: HARDEN.maxGauge,
      seats: this.seats.map(({ slot, species }) => {
        const s = this.state.seats[slot];
        return {
          slot,
          species,
          hard: s.hard,
          gauge: s.gauge,
          exhausted: now < s.exhaustedUntil,
          stunned: now < s.stunnedUntil,
          score: this.state.scores[slot],
        };
      }),
      rocks: this.state.rocks
        .filter((r) => r.spawn <= now && r.impact > now)
        .map((r) => ({
          id: r.id,
          lane: r.lane,
          progress: (now - r.spawn) / Math.max(1, r.impact - r.spawn),
          impactInMs: (r.impact - now) * STEP_MS,
          decoy: r.decoy,
        })),
    };
  }

  /** Block / perfect / hit counters of a seat (tests, stats). */
  stats(slot: number): { blocks: number; perfects: number; hits: number } {
    const s = this.state.seats[slot];
    return { blocks: s.blocks, perfects: s.perfects, hits: s.hits };
  }

  /** The rolled schedule (tests only). */
  rockPlan(): readonly HardenRock[] {
    return this.state.rocks;
  }
}
