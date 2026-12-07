import { MinigameGame, MinigameStateBase } from '../minigame-game';
import {
  MinigameEvent,
  MinigameInput,
  MinigameSetup,
  MinigameViewBase,
  SEAT_COUNT,
  STEP_MS,
  msToSteps,
} from '../minigame-types';
import { STAMPEDE } from './stampede-config';

/** One marching Pokémon of the shared parade behind all four lanes. */
export interface StampedeMember {
  id: number;
  species: number;
  /** Step it enters the band. */
  spawn: number;
  /** Step it has fully left the band. */
  exit: number;
}

export interface StampedeSeatState {
  lastTap: number;
  taps: number;
}

export interface StampedeState extends MinigameStateBase {
  members: StampedeMember[];
  targetSpecies: number;
  /** How often the target species really marches along (hidden until the reveal). */
  actual: number;
  seats: StampedeSeatState[];
  /** Set on the last step: the raw tap counts were replaced by the rating. */
  rated: boolean;
  /** Events produced by inputs, delivered with the next step (JSON-safe). */
  pending: MinigameEvent[];
}

export interface StampedeMemberView {
  id: number;
  species: number;
  /** 0 when entering, 1 when leaving the band. */
  progress: number;
}

export interface StampedeSeatView {
  slot: number;
  species: number;
  /** While playing: the seat's tap count; after the reveal: the rating. */
  score: number;
}

export interface StampedeView extends MinigameViewBase {
  /** Dex number of the species to count (the screen shows its name and sprite). */
  targetSpecies: number;
  /** The target species' real count, once the round revealed it. */
  actual: number | null;
  seats: StampedeSeatView[];
  /** Parade members currently visible in the band (the same parade for every lane). */
  members: StampedeMemberView[];
}

/**
 * "Zählparade": a parade of Pokémon marches along a band behind the four
 * lanes. The players' sprites stay put; each seat has a tap counter for the
 * announced target species. At the end the raw counts are rated: closeness
 * first (`countBase - |taps - actual|`), an exact count adds the bonus, so
 * the closest count wins and two exact counters tie for the first place.
 */
export class StampedeGame extends MinigameGame<StampedeState, StampedeView> {
  private readonly minTapSteps = Math.max(1, Math.ceil(STAMPEDE.minTapIntervalMs / STEP_MS));

  constructor(setup: MinigameSetup, durationMs: number = STAMPEDE.durationMs) {
    super(setup, durationMs);
  }

  protected initialState(): StampedeState {
    const members = this.planParade();
    const targetSpecies = this.chooseTarget(members);
    const actual = members.filter((m) => m.species === targetSpecies).length;
    return {
      step: 0,
      scores: [0, 0, 0, 0],
      members,
      targetSpecies,
      actual,
      seats: [0, 1, 2, 3].map(() => ({ lastTap: -1000, taps: 0 })),
      rated: false,
      pending: [],
    };
  }

  /** Rolls the shared parade (members and their pace) from the seed. */
  private planParade(): StampedeMember[] {
    const members: StampedeMember[] = [];
    const d = this.durationMs;
    const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
    let t = STAMPEDE.leadInMs;
    let id = 0;
    while (t < d - STAMPEDE.tailMs) {
      const u = t / d;
      members.push({
        id: id++,
        species: this.rng.pick(STAMPEDE.speciesPool),
        spawn: msToSteps(t),
        exit: msToSteps(t) + msToSteps(STAMPEDE.crossMs),
      });
      const gap = this.rng.range(lerp(STAMPEDE.gapStartMs[0], STAMPEDE.gapEndMs[0], u), lerp(STAMPEDE.gapStartMs[1], STAMPEDE.gapEndMs[1], u));
      t += gap;
    }
    return members;
  }

  /**
   * The species to count: the one whose parade share is closest to the
   * configured target share (clamped), so the parade always has a handful
   * of targets in it.
   */
  private chooseTarget(members: StampedeMember[]): number {
    const counts = new Map<number, number>();
    for (const m of members) counts.set(m.species, (counts.get(m.species) ?? 0) + 1);
    const want = Math.min(STAMPEDE.maxTarget, Math.max(STAMPEDE.minTarget, Math.round(members.length * STAMPEDE.targetShare)));
    let best: number = this.rng.pick(STAMPEDE.speciesPool);
    let bestDist = Infinity;
    for (const [species, count] of counts) {
      const dist = Math.abs(count - want);
      if (dist < bestDist) {
        best = species;
        bestDist = dist;
      }
    }
    return best;
  }

  protected applyInput(input: MinigameInput): void {
    if (input.button !== STAMPEDE.button || input.kind !== 'down') return;
    const now = this.state.step;
    const seat = this.state.seats[input.slot];
    if (now - seat.lastTap < this.minTapSteps) return;
    seat.lastTap = now;
    seat.taps++;
    this.addScore(input.slot, 1);
    this.state.pending.push({ kind: 'tap', slot: input.slot, value: seat.taps });
  }

  protected tick(events: MinigameEvent[]): void {
    events.push(...this.state.pending);
    this.state.pending = [];
    const now = this.state.step;
    for (const m of this.state.members) {
      if (m.spawn === now) events.push({ kind: 'paradeSpawn', value: m.id });
    }
    // Last step: the raw tap counts become the rating and the real count is revealed.
    if (!this.state.rated && now >= this.totalSteps - 1) {
      this.state.rated = true;
      for (let slot = 0; slot < SEAT_COUNT; slot++) {
        this.state.scores[slot] = this.rate(this.state.scores[slot] ?? 0);
      }
      events.push({ kind: 'reveal', value: this.state.actual });
    }
  }

  /** Closeness points; an exact count adds the bonus (concept: "exact = bonus"). */
  private rate(taps: number): number {
    const diff = Math.abs(taps - this.state.actual);
    const base = Math.max(0, STAMPEDE.countBase - diff);
    return diff === 0 ? base + STAMPEDE.exactBonus : base;
  }

  protected makeView(base: MinigameViewBase): StampedeView {
    const now = this.state.step;
    return {
      ...base,
      targetSpecies: this.state.targetSpecies,
      actual: this.state.rated ? this.state.actual : null,
      seats: this.seats.map(({ slot, species }) => ({
        slot,
        species,
        score: this.state.scores[slot],
      })),
      members: this.state.members
        .filter((m) => m.spawn <= now && m.exit > now)
        .map((m) => ({
          id: m.id,
          species: m.species,
          progress: (now - m.spawn) / Math.max(1, m.exit - m.spawn),
        })),
    };
  }

  /** The tap counts during the round (tests, stats). */
  stats(slot: number): { taps: number } {
    return { taps: this.state.seats[slot].taps };
  }

  /** The rolled parade and the hidden answer (tests only). */
  paradePlan(): readonly StampedeMember[] {
    return this.state.members;
  }

  get target(): number {
    return this.state.targetSpecies;
  }

  get realCount(): number {
    return this.state.actual;
  }
}
