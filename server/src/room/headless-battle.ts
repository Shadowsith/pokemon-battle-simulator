/**
 * The headless battles a room runs (plan online-server.md, D5): PvP 1v1 is the
 * shared `BackgroundBattle` — a match between two guest seats — wrapped as a
 * {@link HeadlessBattle}; coop lives in `coop-battle.ts`. Rooms never touch
 * the engine directly.
 */

import type { BattleEvent, WireAnswer, WireRequest } from '../../../src/app/core/battle/engine/events';
import { BackgroundBattle, type BackgroundBattleDeps } from '../../../src/app/core/multiplayer/background-battle';
import type { HostBattle } from '../../../src/app/core/multiplayer/host-battle';

/** What a room needs from its running battle (the room owns the lifecycle). */
export interface HeadlessBattle {
  /** Resolves when the engine decided (a winner or a forfeit); rejects on an engine error. */
  readonly ended: Promise<void>;
  /** A seat's answer to its open request. */
  answer(seat: number, requestId: string, answer: WireAnswer): void;
  /** The seat's device reattached: ask the open question again. */
  resendPending(seat: number): void;
  /** The seat is gone for good: it loses its side (PvP) or the NPC takes over (coop). */
  seatLost(seat: number): void;
  /** Stop the battle (room closed): the engine's fallback settles open questions. */
  dispose(): void;
}

/** One PvP battle between two guest seats — the shared headless runner. */
export class PvpBattle implements HeadlessBattle {
  private readonly battle: BackgroundBattle;
  readonly ended: Promise<void>;

  constructor(
    hostBattle: HostBattle,
    /** The seats on the engine's player / opponent side. */
    playerSeat: number,
    opponentSeat: number,
    deps: BackgroundBattleDeps,
    emit: (fromSeq: number, events: BattleEvent[]) => void,
    sendRequest: (seat: number, request: WireRequest) => void,
    onEnd: (winnerSeat: number) => void,
  ) {
    this.battle = new BackgroundBattle(hostBattle, playerSeat, opponentSeat, deps, emit, sendRequest, onEnd);
    this.ended = this.battle.ended.then(() => undefined);
  }

  answer(seat: number, requestId: string, answer: WireAnswer): void {
    this.battle.answer(seat, requestId, answer);
  }

  resendPending(seat: number): void {
    this.battle.resendPending(seat);
  }

  seatLost(seat: number): void {
    this.battle.forfeitSeat(seat);
  }

  dispose(): void {
    this.battle.dispose();
  }
}
