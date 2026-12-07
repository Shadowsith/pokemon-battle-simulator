import { EMPTY, Observable, ReplaySubject, Subscription, filter, map } from 'rxjs';
import { BattleEvent, EngineConfig, SeatAssignment, WireAnswer, WireRequest } from '../battle/engine/events';
import { SnapshotMessage } from './protocol';
import { HostSession, MultiplayerSession, battleIdOf } from './session';
import { ClientSession } from './client-session';
import { PeerId } from './transport';

/**
 * One started multiplayer battle as the battle page sees it: the start
 * config, which seat this device holds, and the battle-phase traffic. In a
 * tournament several battles run in parallel, so every stream is filtered by
 * the battle id ("round:index"; 'main' outside tournaments). The guest's
 * incoming events and requests are buffered from the start, so none are lost
 * while the battle page is still loading.
 */
export class BattleLink {
  readonly host: boolean;
  /** This battle's id on the wire. */
  readonly battleId: string;

  /** Guest: the host's events of this battle, buffered. */
  readonly events$: Observable<BattleEvent>;
  /** Guest: the host's questions about this battle, buffered. */
  readonly requests$: Observable<WireRequest>;
  /** Host: the guest's answers to this battle's questions. */
  readonly answers$: Observable<{ requestId: string; answer: WireAnswer }>;
  /** The other device stopped answering (after the grace period) or left. */
  readonly lost$: Observable<void>;
  /** Guest: a snapshot from the host after a reconnect. */
  readonly snapshots$: Observable<SnapshotMessage>;
  /** Host: a disconnected guest of this battle reattached. */
  readonly reattach$: Observable<PeerId>;

  private readonly events = new ReplaySubject<BattleEvent>();
  private readonly requests = new ReplaySubject<WireRequest>();
  private readonly subs = new Subscription();

  constructor(
    private readonly session: MultiplayerSession,
    readonly config: EngineConfig,
    readonly seat: number,
    battleId?: string,
  ) {
    this.host = session instanceof HostSession;
    this.battleId = battleId ?? battleIdOf(config);
    const mine = (battle: string | undefined) => (battle ?? 'main') === this.battleId;
    this.events$ = this.events.asObservable();
    this.requests$ = this.requests.asObservable();
    this.answers$ = session.commands$.pipe(
      filter((m) => mine(m.battle)),
      map((m) => ({ requestId: m.requestId, answer: m.answer })),
    );
    this.lost$ = session.peerEvents$.pipe(
      filter((e) => e.state === 'lost'),
      map(() => undefined),
    );
    this.snapshots$ = session.snapshot$.pipe(filter((m) => mine(m.battle)));
    this.reattach$ = session instanceof HostSession ? session.battleReattach$(this.battleId) : EMPTY;
    this.subs.add(
      session.events$.subscribe((m) => {
        if (mine(m.battle)) m.events.forEach((e) => this.events.next(e));
      }),
    );
    this.subs.add(
      session.requests$.subscribe((m) => {
        if (mine(m.battle)) this.requests.next(m.request);
      }),
    );
  }

  /** This device's seat. */
  get me(): SeatAssignment {
    return this.config.seats.find((s) => s.seat === this.seat)!;
  }

  /** The other trainer (1 vs 1). */
  get other(): SeatAssignment {
    return this.config.seats.find((s) => s.seat !== this.seat)!;
  }

  /** Host: send one event to this battle's guests. */
  sendEvent(event: BattleEvent): void {
    (this.session as HostSession).sendEvents(event.seq, [event], this.battleId);
  }

  /** Host: ask the other seat's device to decide something. */
  sendRequest(request: WireRequest): void {
    (this.session as HostSession).sendRequest(this.other.seat, request, this.battleId);
  }

  /** Host: provide the full battle view for a reconnecting guest's snapshot. */
  setSnapshotProvider(provider: (seq: number) => unknown): void {
    if (this.session instanceof HostSession) {
      const battle = this.session.battle(this.battleId);
      if (battle) battle.snapshotProvider = provider;
      else this.session.snapshotProvider = provider; // 'main' before the battle object exists
    }
  }

  /** Guest: answer the host's request. */
  answer(requestId: string, answer: WireAnswer): void {
    (this.session as ClientSession).sendAnswer(requestId, answer, this.battleId);
  }

  dispose(): void {
    this.subs.unsubscribe();
    this.events.complete();
    this.requests.complete();
  }
}
