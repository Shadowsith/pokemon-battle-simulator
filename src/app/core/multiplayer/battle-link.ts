import { EMPTY, Observable, ReplaySubject, Subscription, filter, map } from 'rxjs';
import { BattleEvent, EngineConfig, SeatAssignment, WireAnswer, WireRequest } from '../battle/engine/events';
import { SnapshotMessage } from './protocol';
import { ClientSession, HostSession, MultiplayerSession } from './session';
import { PeerId } from './transport';

/**
 * One started multiplayer battle as the battle page sees it: the start
 * config, which seat this device holds, and the battle-phase traffic. The
 * guest's incoming events and requests are buffered from the start, so none
 * are lost while the battle page is still loading.
 */
export class BattleLink {
  readonly host: boolean;

  /** Guest: the host's events, buffered. */
  readonly events$: Observable<BattleEvent>;
  /** Guest: the host's questions, buffered. */
  readonly requests$: Observable<WireRequest>;
  /** Host: the guest's answers. */
  readonly answers$: Observable<{ requestId: string; answer: WireAnswer }>;
  /** The other device stopped answering (after the grace period) or left. */
  readonly lost$: Observable<void>;
  /** Guest: a snapshot from the host after a reconnect. */
  readonly snapshots$: Observable<SnapshotMessage>;
  /** Host: a disconnected guest reattached mid-battle. */
  readonly reattach$: Observable<PeerId>;

  private readonly events = new ReplaySubject<BattleEvent>();
  private readonly requests = new ReplaySubject<WireRequest>();
  private readonly subs = new Subscription();

  constructor(
    private readonly session: MultiplayerSession,
    readonly config: EngineConfig,
    readonly seat: number,
  ) {
    this.host = session instanceof HostSession;
    this.events$ = this.events.asObservable();
    this.requests$ = this.requests.asObservable();
    this.answers$ = session.commands$.pipe(map((m) => ({ requestId: m.requestId, answer: m.answer })));
    this.lost$ = session.peerEvents$.pipe(
      filter((e) => e.state === 'lost'),
      map(() => undefined),
    );
    this.snapshots$ = session.snapshot$;
    this.reattach$ = session instanceof HostSession ? session.reattach$ : EMPTY;
    this.subs.add(session.events$.subscribe((m) => m.events.forEach((e) => this.events.next(e))));
    this.subs.add(session.requests$.subscribe((r) => this.requests.next(r)));
  }

  /** This device's seat. */
  get me(): SeatAssignment {
    return this.config.seats.find((s) => s.seat === this.seat)!;
  }

  /** The other trainer (1 vs 1). */
  get other(): SeatAssignment {
    return this.config.seats.find((s) => s.seat !== this.seat)!;
  }

  /** Host: send one event to every guest. */
  sendEvent(event: BattleEvent): void {
    (this.session as HostSession).sendEvents(event.seq, [event]);
  }

  /** Host: ask the other seat's device to decide something. */
  sendRequest(request: WireRequest): void {
    (this.session as HostSession).sendRequest(this.other.seat, request);
  }

  /** Host: provide the full battle view for a reconnecting guest's snapshot. */
  setSnapshotProvider(provider: (seq: number) => unknown): void {
    if (this.session instanceof HostSession) this.session.snapshotProvider = provider;
  }

  /** Guest: answer the host's request. */
  answer(requestId: string, answer: WireAnswer): void {
    (this.session as ClientSession).sendAnswer(requestId, answer);
  }

  dispose(): void {
    this.subs.unsubscribe();
    this.events.complete();
    this.requests.complete();
  }
}
