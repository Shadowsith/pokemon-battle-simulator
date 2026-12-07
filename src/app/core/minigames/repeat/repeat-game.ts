import { MinigameGame, MinigameStateBase } from '../minigame-game';
import {
  MinigameEvent,
  MinigameInput,
  MinigameSetup,
  MinigameViewBase,
  STEP_MS,
  msToSteps,
} from '../minigame-types';
import { REPEAT } from './repeat-config';

export type RepeatPhase = 'show' | 'input';
export type RepeatResolved = 'none' | 'correct' | 'wrong';

export interface RepeatSeatState {
  /** Inputs matched so far in the current round. */
  cursor: number;
  resolved: RepeatResolved;
  /** The seat cannot input (and does not err) while `roundIndex <= stunnedUntil`. */
  stunnedUntil: number;
  lastTap: number;
  mistakes: number;
}

export interface RepeatRoundState {
  roundIndex: number;
  /** Symbol indexes (0..3 = up/right/down/left). */
  seq: number[];
  phase: RepeatPhase;
  /** Step the current phase started. */
  phaseStart: number;
  /** Last cue index emitted during the show phase. */
  lastCue: number;
}

export interface RepeatState extends MinigameStateBase {
  seats: RepeatSeatState[];
  round: RepeatRoundState;
  /** Events produced by inputs, delivered with the next step (JSON-safe). */
  pending: MinigameEvent[];
}

export interface RepeatSeatView {
  slot: number;
  species: number;
  score: number;
  cursor: number;
  stunned: boolean;
  resolved: RepeatResolved;
}

export interface RepeatView extends MinigameViewBase {
  phase: RepeatPhase;
  seq: number[];
  /** Symbol index flashing right now during the show phase, -1 otherwise. */
  flash: number;
  roundIndex: number;
  seats: RepeatSeatView[];
}

/**
 * "Nachmacher": a sequence of direction symbols is flashed once (show phase),
 * then every seat repeats it on its four buttons (input phase). +1 per correct
 * symbol, +2 for completing the sequence. A wrong tap (or running out of time)
 * stuns the seat for the next round. The sequence grows until maxLen, then
 * slides by one symbol. Most points wins.
 */
export class RepeatGame extends MinigameGame<RepeatState, RepeatView> {
  private readonly minTapSteps = Math.max(1, Math.ceil(REPEAT.minTapIntervalMs / STEP_MS));

  constructor(setup: MinigameSetup, durationMs: number = REPEAT.durationMs) {
    super(setup, durationMs);
  }

  /** Symbol index of a button id, -1 when it is not a game button. */
  buttonSymbol(button: string): number {
    return REPEAT.buttons.indexOf(button as (typeof REPEAT.buttons)[number]);
  }

  private showMs(len: number): number {
    return REPEAT.showLeadMs + len * REPEAT.symbolMs;
  }

  private inputMs(len: number): number {
    return REPEAT.inputBaseMs + len * REPEAT.inputPerSymbolMs;
  }

  private nextSeq(prev: number[]): number[] {
    if (prev.length < REPEAT.maxLen) return [...prev, this.rng.int(REPEAT.buttons.length)];
    return [...prev.slice(1), this.rng.int(REPEAT.buttons.length)];
  }

  protected initialState(): RepeatState {
    const seq = Array.from({ length: REPEAT.startLen }, () => this.rng.int(REPEAT.buttons.length));
    return {
      step: 0,
      scores: [0, 0, 0, 0],
      seats: [0, 1, 2, 3].map(() => ({
        cursor: 0,
        resolved: 'none',
        stunnedUntil: -1,
        lastTap: -1000,
        mistakes: 0,
      })),
      round: { roundIndex: 0, seq, phase: 'show', phaseStart: 0, lastCue: -1 },
      pending: [],
    };
  }

  protected applyInput(input: MinigameInput): void {
    const sym = this.buttonSymbol(input.button);
    if (sym < 0 || input.kind !== 'down') return;
    const now = this.state.step;
    const round = this.state.round;
    if (round.phase !== 'input') return;
    const seat = this.state.seats[input.slot];
    if (seat.resolved !== 'none' || round.roundIndex <= seat.stunnedUntil) return;
    if (now - seat.lastTap < this.minTapSteps) return;
    seat.lastTap = now;

    if (round.seq[seat.cursor] === sym) {
      seat.cursor++;
      this.addScore(input.slot, REPEAT.scoreSymbol);
      this.state.pending.push({ kind: 'good', slot: input.slot, value: REPEAT.scoreSymbol });
      if (seat.cursor >= round.seq.length) {
        seat.resolved = 'correct';
        this.addScore(input.slot, REPEAT.scoreComplete);
        this.state.pending.push({ kind: 'complete', slot: input.slot, value: REPEAT.scoreComplete });
      }
    } else {
      seat.resolved = 'wrong';
      seat.stunnedUntil = round.roundIndex + 1;
      seat.mistakes++;
      this.state.pending.push({ kind: 'wrong', slot: input.slot });
    }
  }

  protected tick(events: MinigameEvent[]): void {
    events.push(...this.state.pending);
    this.state.pending = [];
    const now = this.state.step;
    const round = this.state.round;
    const elapsedMs = (now - round.phaseStart) * STEP_MS;

    if (round.phase === 'show') {
      const idx = Math.floor((elapsedMs - REPEAT.showLeadMs) / REPEAT.symbolMs);
      if (idx !== round.lastCue && idx >= 0 && idx < round.seq.length) {
        round.lastCue = idx;
        events.push({ kind: 'cue', value: round.seq[idx] });
      }
      if (elapsedMs >= this.showMs(round.seq.length)) {
        round.phase = 'input';
        round.phaseStart = now;
        for (const seat of this.state.seats) {
          seat.cursor = 0;
          seat.resolved = 'none';
        }
        events.push({ kind: 'inputStart', value: round.seq.length });
      }
      return;
    }

    if (elapsedMs >= this.inputMs(round.seq.length)) {
      for (const { slot } of this.seats) {
        const seat = this.state.seats[slot];
        if (round.roundIndex <= seat.stunnedUntil) continue; // stunned: no score, no new stun
        if (seat.resolved === 'none') {
          seat.resolved = 'wrong';
          seat.stunnedUntil = round.roundIndex + 1;
          seat.mistakes++;
          events.push({ kind: 'wrong', slot });
        }
      }
      round.roundIndex++;
      round.seq = this.nextSeq(round.seq);
      round.phase = 'show';
      round.phaseStart = now;
      round.lastCue = -1;
      events.push({ kind: 'roundStart', value: round.seq.length });
    }
  }

  protected makeView(base: MinigameViewBase): RepeatView {
    const now = this.state.step;
    const round = this.state.round;
    const elapsedMs = (now - round.phaseStart) * STEP_MS;
    const flash =
      round.phase === 'show'
        ? Math.min(round.seq.length - 1, Math.floor((elapsedMs - REPEAT.showLeadMs) / REPEAT.symbolMs))
        : -1;
    return {
      ...base,
      phase: round.phase,
      seq: [...round.seq],
      flash: flash >= 0 && round.phase === 'show' ? flash : -1,
      roundIndex: round.roundIndex,
      seats: this.seats.map(({ slot, species }) => {
        const s = this.state.seats[slot];
        return {
          slot,
          species,
          score: this.state.scores[slot],
          cursor: s.cursor,
          stunned: round.roundIndex <= s.stunnedUntil,
          resolved: s.resolved,
        };
      }),
    };
  }

  /** Mistake counter of a seat (tests, stats). */
  stats(slot: number): { mistakes: number } {
    return { mistakes: this.state.seats[slot].mistakes };
  }
}
