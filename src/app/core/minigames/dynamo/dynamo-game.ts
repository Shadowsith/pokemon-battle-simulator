import { MinigameGame, MinigameStateBase } from '../minigame-game';
import {
  MinigameEvent,
  MinigameInput,
  MinigameSetup,
  MinigameViewBase,
  STEP_MS,
} from '../minigame-types';
import { DYNAMO } from './dynamo-config';

/** Per-seat state of a Dynamo round. */
export interface DynamoSeatState {
  /** 0..maxCharge. */
  charge: number;
  /** Unrounded energy collected so far (the score is its floor). */
  energy: number;
  /** Lit lamps 0..lamps. */
  level: number;
  /** Step of the last counted tap, -Infinity-like start. */
  lastTap: number;
  taps: number;
}

export interface DynamoState extends MinigameStateBase {
  seats: DynamoSeatState[];
}

export interface DynamoSeatView {
  slot: number;
  species: number;
  charge: number;
  level: number;
  score: number;
}

export interface DynamoView extends MinigameViewBase {
  maxCharge: number;
  lamps: number;
  seats: DynamoSeatView[];
}

/**
 * "Dynamo": hammer the button to charge your generator and light the lamp
 * tower. Charge leaks all the time (faster the higher it is), so only steady
 * tapping keeps it up. The score is the energy collected over the round.
 */
export class DynamoGame extends MinigameGame<DynamoState, DynamoView> {
  private readonly minTapSteps = Math.max(1, Math.ceil(DYNAMO.minTapIntervalMs / STEP_MS));

  constructor(setup: MinigameSetup, durationMs: number = DYNAMO.durationMs) {
    super(setup, durationMs);
  }

  protected initialState(): DynamoState {
    return {
      step: 0,
      scores: [0, 0, 0, 0],
      seats: [0, 1, 2, 3].map(() => ({ charge: 0, energy: 0, level: 0, lastTap: -1000, taps: 0 })),
    };
  }

  protected applyInput(input: MinigameInput): void {
    if (input.button !== DYNAMO.button || input.kind !== 'down') return;
    const seat = this.state.seats[input.slot];
    if (this.state.step - seat.lastTap < this.minTapSteps) return;
    seat.lastTap = this.state.step;
    seat.taps++;
    seat.charge = Math.min(DYNAMO.maxCharge, seat.charge + DYNAMO.chargePerTap);
  }

  protected tick(events: MinigameEvent[]): void {
    const dt = STEP_MS / 1000;
    for (const { slot } of this.seats) {
      const seat = this.state.seats[slot];
      const leak = (DYNAMO.leakBase + DYNAMO.leakFactor * seat.charge) * dt;
      seat.charge = Math.max(0, seat.charge - leak);
      seat.energy += (seat.charge / DYNAMO.maxCharge) * DYNAMO.energyPerSecondAtFull * dt;
      this.state.scores[slot] = Math.floor(seat.energy);

      // Lamp k lights at (k - 0.5) tenths of the charge, so the top lamp is reachable despite the leak.
      const level = Math.min(DYNAMO.lamps, Math.round((seat.charge / DYNAMO.maxCharge) * DYNAMO.lamps));
      if (level > seat.level) {
        events.push({ kind: level === DYNAMO.lamps ? 'topLamp' : 'lampUp', slot, value: level });
      }
      seat.level = level;
    }
  }

  protected makeView(base: MinigameViewBase): DynamoView {
    return {
      ...base,
      maxCharge: DYNAMO.maxCharge,
      lamps: DYNAMO.lamps,
      seats: this.seats.map(({ slot, species }) => {
        const s = this.state.seats[slot];
        return { slot, species, charge: s.charge, level: s.level, score: this.state.scores[slot] };
      }),
    };
  }

  /** Counted taps of a seat (for tests and stats). */
  taps(slot: number): number {
    return this.state.seats[slot]?.taps ?? 0;
  }

}
