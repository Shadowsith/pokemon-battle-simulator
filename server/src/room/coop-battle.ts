/**
 * Coop room battle (plan online-server.md, D5): both guests on the engine's
 * player side through a `SplitController` (one `RemoteController` per seat),
 * the server-rolled NPC on the other side through the shared `NpcController`.
 * The party setup mirrors the app's coop setup (battle-setup.service.ts,
 * `setCoopParties`): both seats' parties concatenated, ownership by position,
 * PP only on the player side. Plain class; the `Room` owns the lifecycle.
 */

import type { SlotPos } from '../../../src/app/core/battle/battle-format';
import { BattleEngine } from '../../../src/app/core/battle/engine/battle-engine';
import { BroadcastPresenter } from '../../../src/app/core/battle/engine/broadcast-presenter';
import { BattleState } from '../../../src/app/core/battle/engine/battle-state';
import { viewOf } from '../../../src/app/core/battle/engine/battle-view';
import { NpcController } from '../../../src/app/core/battle/engine/npc-controller';
import { RemoteController } from '../../../src/app/core/battle/engine/remote-controller';
import { SplitController } from '../../../src/app/core/battle/engine/split-controller';
import type {
  EngineConfig,
  NpcTrainer,
  WireAnswer,
  WireRequest,
} from '../../../src/app/core/battle/engine/events';
import type { BackgroundBattleDeps } from '../../../src/app/core/multiplayer/background-battle';
import type { HostBattle } from '../../../src/app/core/multiplayer/host-battle';
import { toBattlePokemon } from '../../../src/app/core/models/battle-pokemon';
import { MOVE_LIBRARY, type Move } from '../../../src/app/core/models/move.model';
import type { HeadlessBattle } from './headless-battle';

/** @pkmn/sim move ids resolved against MOVE_LIBRARY; unknown ids are dropped. */
export function movesOf(ids: string[]): Move[] {
  const moves = ids
    .map((id) => MOVE_LIBRARY.find((m) => m.showdownId === id))
    .filter((m): m is Move => !!m);
  if (!moves.length) {
    const tackle = MOVE_LIBRARY.find((m) => m.showdownId === 'tackle');
    if (tackle) moves.push(tackle);
  }
  return moves;
}

/** One coop battle: the seats on the player side against the NPC trainer. */
export class CoopBattle implements HeadlessBattle {
  // Assigned in the constructor before the async `ended` closure first
  // awaits; the `!` only tells TS the closure runs after that assignment
  // (the same pattern as the shared BackgroundBattle).
  private readonly state!: BattleState;
  private readonly engine!: BattleEngine;
  private readonly presenter!: BroadcastPresenter;
  private readonly split: SplitController;
  private readonly remotes = new Map<number, RemoteController>();
  private readonly deps: BackgroundBattleDeps;
  readonly ended: Promise<void>;

  constructor(
    hostBattle: HostBattle,
    readonly config: EngineConfig,
    /** The NPC the room rolled for this battle (the engine config carries it too). */
    npc: NpcTrainer,
    deps: BackgroundBattleDeps,
    emit: (fromSeq: number, events: Parameters<HostBattle['emitEvents']>[1]) => void,
    sendRequest: (seat: number, request: WireRequest) => void,
    onEnd: () => void,
  ) {
    this.deps = deps;
    const playerSeats = [...config.seats].filter((s) => s.side === 'player').sort((a, b) => a.seat - b.seat);
    this.state = new BattleState(deps.calc);
    this.state.reseed(config.seed);
    this.state.format.set(config.format);
    this.state.ppSides = { player: true, opponent: false };
    const mons = (seat: number) =>
      (config.teams[seat] ?? []).map((m) => toBattlePokemon(m, (d) => this.state.hp(d)));
    const sets = (seat: number) => (config.teams[seat] ?? []).map((m) => movesOf(m.moves));
    this.state.playerTeam.set(playerSeats.flatMap((a) => mons(a.seat)));
    this.state.playerMovesets.set(playerSeats.flatMap((a) => sets(a.seat)));
    this.state.owners = {
      player: playerSeats.flatMap((a) => mons(a.seat).map(() => a.pos ?? 0)),
      opponent: null,
    };
    this.state.activePlayer.set(
      this.state.initialActive(this.state.playerTeam().length, this.state.owners.player),
    );
    this.state.opponentTeam.set(npc.team.map((m) => toBattlePokemon(m, (d) => this.state.hp(d))));
    this.state.opponentMovesets.set(npc.team.map((m) => movesOf(m.moves)));
    this.state.activeOpponent.set(this.state.initialActive(this.state.opponentTeam().length));
    this.state.npcAvatarId.set(npc.avatarId);
    this.state.npcNameOverride.set(npc.name ?? null);

    this.presenter = new BroadcastPresenter(this.state, (e) => emit(e.seq, [e]));
    hostBattle.snapshotProvider = () => viewOf(this.state);

    const turnMs = (config.turnSeconds ?? 0) * 1000;
    for (const seat of playerSeats) {
      this.remotes.set(
        seat.seat,
        new RemoteController(
          'player',
          (r) => sendRequest(seat.seat, r),
          () => this.presenter.settledSeq(),
          () => this.forfeitPlayers(),
          turnMs,
        ),
      );
    }
    // SplitController indexes controllers by battle position (byPos[pos]).
    const byPos = ([0, 1] as const).map((pos) =>
      this.remotes.get(playerSeats.find((a) => (a.pos ?? 0) === pos)!.seat)!,
    );
    this.split = new SplitController(byPos);
    const npcController = new NpcController(this.state, deps.calc, 'opponent', () => Promise.resolve(), false);
    this.engine = new BattleEngine(
      this.state,
      this.presenter,
      { player: this.split, opponent: npcController },
      deps.calc,
      deps.status,
      deps.statChange,
    );
    this.ended = (async () => {
      // No battle page here, as in BackgroundBattle: the phase flips to
      // 'fight' and the engine runs headless.
      this.state.phase.set('fight');
      await this.engine.run();
      this.presenter.flush();
    })();
    void this.ended.then(() => onEnd());
  }

  answer(seat: number, requestId: string, answer: WireAnswer): void {
    this.remotes.get(seat)?.receive(requestId, answer);
  }

  resendPending(seat: number): void {
    this.remotes.get(seat)?.resendPending();
  }

  /** A player seat is gone for good: the fallback NPC takes over its position. */
  seatLost(seat: number): void {
    const assignment = this.config.seats.find((s) => s.seat === seat);
    if (!assignment) return;
    this.remotes.get(seat)?.abandon();
    this.split.replace(
      (assignment.pos ?? 0) as SlotPos,
      new NpcController(this.state, this.deps.calc, 'player', () => Promise.resolve(), false),
    );
  }

  dispose(): void {
    for (const remote of this.remotes.values()) remote.abandon();
  }

  /** The players gave up (a forfeit answer): the engine records the loss. */
  private forfeitPlayers(): void {
    if (this.state.phase() !== 'fight') return;
    this.engine.forfeit('player');
    this.presenter.flush();
    for (const remote of this.remotes.values()) remote.abandon();
  }
}
