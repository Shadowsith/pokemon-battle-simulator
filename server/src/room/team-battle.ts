/**
 * 2 vs 2 room battle (pvp-2v2): four guests, two per engine side, each on
 * their own position. The controllers come from the shared `TeamSeats` (one
 * `RemoteController` per seat, split by position on both sides) and the party
 * setup from the shared `setTeamParties` — the same pieces the LAN host's
 * battle page uses, so both play by the same rules. A forfeit ends the battle
 * for the forfeiting player's team; a player gone for good is replaced by the
 * AI, and a team without players left is out. Plain class; the `Room` owns
 * the lifecycle.
 */

import type { Side } from '../../../src/app/core/battle/battle-format';
import { BattleEngine } from '../../../src/app/core/battle/engine/battle-engine';
import { BroadcastPresenter } from '../../../src/app/core/battle/engine/broadcast-presenter';
import { BattleState } from '../../../src/app/core/battle/engine/battle-state';
import { viewOf } from '../../../src/app/core/battle/engine/battle-view';
import type { EngineConfig, WireAnswer, WireRequest } from '../../../src/app/core/battle/engine/events';
import { L } from '../../../src/app/core/battle/log-line';
import type { BackgroundBattleDeps } from '../../../src/app/core/multiplayer/background-battle';
import type { HostBattle } from '../../../src/app/core/multiplayer/host-battle';
import { teamName } from '../../../src/app/core/multiplayer/start-config';
import { TeamSeats, setTeamParties } from '../../../src/app/core/multiplayer/team-seats';
import { toBattlePokemon } from '../../../src/app/core/models/battle-pokemon';
import { movesOf } from './coop-battle';
import type { HeadlessBattle } from './headless-battle';

/** One 2 vs 2 battle between the room's four guest seats. */
export class TeamBattle implements HeadlessBattle {
  // Assigned in the constructor before the async `ended` closure first
  // awaits (the same pattern as CoopBattle / BackgroundBattle).
  private readonly state!: BattleState;
  private readonly engine!: BattleEngine;
  private readonly presenter!: BroadcastPresenter;
  private readonly seats: TeamSeats;
  readonly ended: Promise<void>;

  constructor(
    hostBattle: HostBattle,
    readonly config: EngineConfig,
    deps: BackgroundBattleDeps,
    emit: (fromSeq: number, events: Parameters<HostBattle['emitEvents']>[1]) => void,
    sendRequest: (seat: number, request: WireRequest) => void,
    onEnd: () => void,
  ) {
    this.state = new BattleState(deps.calc);
    this.state.reseed(config.seed);
    this.state.format.set(config.format);
    const party = (seat: number) => config.teams[seat] ?? [];
    setTeamParties(
      this.state,
      config,
      'player',
      (seat) => party(seat).map((m) => toBattlePokemon(m, (d) => this.state.hp(d))),
      (seat) => party(seat).map((m) => movesOf(m.moves)),
    );

    this.presenter = new BroadcastPresenter(this.state, (e) => emit(e.seq, [e]));
    hostBattle.snapshotProvider = () => viewOf(this.state);

    this.seats = new TeamSeats({
      config,
      state: this.state,
      calc: deps.calc,
      sendRequest,
      settledSeq: () => this.presenter.settledSeq(),
      onForfeit: (seat) => this.forfeitSeat(seat),
      turnMs: (config.turnSeconds ?? 0) * 1000,
    });
    this.engine = new BattleEngine(
      this.state,
      this.presenter,
      this.seats.controllers,
      deps.calc,
      deps.status,
      deps.statChange,
    );
    this.ended = (async () => {
      // No battle page here: the phase flips to 'fight' and the engine runs headless.
      this.state.phase.set('fight');
      await this.engine.run();
      this.presenter.flush();
    })();
    void this.ended.then(() => onEnd());
  }

  answer(seat: number, requestId: string, answer: WireAnswer): void {
    this.seats.answer(seat, requestId, answer);
  }

  resendPending(seat: number): void {
    this.seats.resendPending(seat);
  }

  /** A seat is gone for good: the AI plays its position; a team without players forfeits. */
  seatLost(seat: number): void {
    const out = this.seats.seatLost(seat);
    if (out) this.endBy(out, L('multiplayer.connectionLost', { npc: teamName(this.config, out) }));
  }

  dispose(): void {
    this.seats.abandonAll();
  }

  /** A player gave up through their answer: their whole team loses. */
  private forfeitSeat(seat: number): void {
    const who = this.seats.seat(seat);
    if (who) this.endBy(who.side, L('battle.log.forfeitBy', { name: who.name }));
  }

  private endBy(side: Side, line: ReturnType<typeof L>): void {
    if (this.state.phase() !== 'fight') return;
    this.engine.forfeit(side);
    this.state.log.set(line);
    this.presenter.flush();
    this.seats.abandonAll();
  }
}
