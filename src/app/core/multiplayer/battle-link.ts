import { EMPTY, Observable, ReplaySubject, Subscription, filter, map } from 'rxjs';
import { BattleEvent, EngineConfig, SeatAssignment, WireAnswer, WireRequest } from '../battle/engine/events';
import { Side } from '../battle/battle-format';
import { SnapshotMessage } from './protocol';
import { HostSession, MultiplayerSession, battleIdOf } from './session';
import { ClientSession } from './client-session';
import { PeerId } from './transport';

/** Spectator options of a {@link BattleLink}: the device watches, it never plays. */
export interface BattleLinkOptions {
  /** True: this device joined as a spectator (seat -1, no requests, a read-only UI). */
  spectator?: boolean;
}

/**
 * One started multiplayer battle as the battle page sees it: the start
 * config, which seat this device holds, and the battle-phase traffic. In a
 * tournament several battles run in parallel, so every stream is filtered by
 * the battle id ("round:index"; 'main' outside tournaments). The guest's
 * incoming events and requests are buffered from the start, so none are lost
 * while the battle page is still loading. A spectator holds no seat: it
 * watches `watchSide` (the host seat's side by default), never answers, and
 * can ask the host for a fresh snapshot via {@link resync}.
 */
export class BattleLink {
  readonly host: boolean;
  /** This battle's id on the wire. */
  readonly battleId: string;
  /** True when this device watches the battle instead of playing it. */
  readonly spectator: boolean;
  /** Spectator: the side this device watches; switching sides moves `me` / `other` with it. */
  watchSide: Side;

  /** Guest: the host's events of this battle, buffered. */
  readonly events$: Observable<BattleEvent>;
  /** Guest: the host's questions about this battle, buffered. */
  readonly requests$: Observable<WireRequest>;
  /** Host: the guest's answers to this battle's questions. */
  readonly answers$: Observable<{ requestId: string; answer: WireAnswer }>;
  /**
   * The other device stopped answering (after the grace period) or left. On
   * the host it only fires for peers whose seat belongs to this battle — a
   * spectator (or, in a tournament, another match's player) dropping out
   * must not end it.
   */
  readonly lost$: Observable<void>;
  /**
   * Guest: the host's latest snapshot of this battle (the newest one is
   * buffered, so a battle page that is still loading does not miss the
   * snapshot a mid-battle spectator or a reconnect gets).
   */
  readonly snapshots$: Observable<SnapshotMessage>;
  /** Host: a disconnected guest of this battle reattached. */
  readonly reattach$: Observable<PeerId>;
  /** Host: each guest answer with the seat it came from (2 vs 2: three guests answer). */
  readonly seatAnswers$: Observable<{ seat: number; requestId: string; answer: WireAnswer }>;
  /** Host: the seat of this battle whose device is gone for good. */
  readonly lostSeat$: Observable<number>;

  private readonly events = new ReplaySubject<BattleEvent>();
  private readonly requests = new ReplaySubject<WireRequest>();
  private readonly snapshots = new ReplaySubject<SnapshotMessage>(1);
  private readonly subs = new Subscription();

  constructor(
    private readonly session: MultiplayerSession,
    readonly config: EngineConfig,
    readonly seat: number,
    battleId?: string,
    opts: BattleLinkOptions = {},
  ) {
    this.host = session instanceof HostSession;
    this.spectator = opts.spectator === true;
    // A spectator watches from the host seat's side by default and may switch during the battle.
    this.watchSide = this.config.seats.find((s) => s.seat === 0)?.side ?? 'player';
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
      filter((e) => {
        // On the host only this battle's own seats count; the guest's only peer is the host.
        if (session instanceof HostSession) return this.config.seats.some((s) => session.seatOfPeer(e.peer) === s.seat);
        return true;
      }),
      map(() => undefined),
    );
    this.seatAnswers$ =
      session instanceof HostSession
        ? session.seatCommands$.pipe(
            filter(({ msg }) => mine(msg.battle)),
            map(({ seat, msg }) => ({ seat, requestId: msg.requestId, answer: msg.answer })),
          )
        : EMPTY;
    this.lostSeat$ =
      session instanceof HostSession
        ? session.peerEvents$.pipe(
            filter((e) => e.state === 'lost'),
            map((e) => session.seatOfPeer(e.peer)),
            filter((seat): seat is number => seat !== null && this.config.seats.some((s) => s.seat === seat)),
          )
        : EMPTY;
    this.snapshots$ = this.snapshots.asObservable();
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
    this.subs.add(
      session.snapshot$.subscribe((m) => {
        if (mine(m.battle)) this.snapshots.next(m);
      }),
    );
  }

  /** This device's seat (a spectator: the trainer on the watched side). */
  get me(): SeatAssignment {
    if (this.spectator) return this.config.seats.find((s) => s.side === this.watchSide) ?? this.config.seats[0];
    return this.config.seats.find((s) => s.seat === this.seat)!;
  }

  /** The other trainer (1 vs 1; a spectator: the trainer facing the watched side). */
  get other(): SeatAssignment {
    if (this.spectator) {
      const facing = this.config.seats.find((s) => s.side !== this.watchSide);
      if (facing) return facing;
      return this.config.seats.find((s) => s.seat !== this.me.seat) ?? this.me;
    }
    return this.config.seats.find((s) => s.seat !== this.seat)!;
  }

  /** Multi battles: the trainer next to this device's seat on the same side, if any. */
  get partner(): SeatAssignment | undefined {
    const me = this.me;
    return this.config.seats.find((s) => s.side === me.side && s.seat !== me.seat);
  }

  /** The trainers on the other side (2 vs 2: both foes), in position order. */
  get foes(): SeatAssignment[] {
    const side = this.me.side;
    return this.config.seats.filter((s) => s.side !== side).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
  }

  /** Every other player of this battle (whom this device may wait for). */
  get others(): SeatAssignment[] {
    return this.config.seats.filter((s) => s.seat !== this.me.seat && !s.npc);
  }

  /** Host: the seat a guest's peer holds, or null. */
  seatOf(peer: PeerId): number | null {
    return this.session instanceof HostSession ? this.session.seatOfPeer(peer) : null;
  }

  /** Host: ask the device in `seat` to decide something (2 vs 2: one of three guests). */
  sendRequestTo(seat: number, request: WireRequest): void {
    if (this.spectator) throw new Error('Ein Zuschauer kann keine Anfragen senden.');
    (this.session as HostSession).sendRequest(seat, request, this.battleId);
  }

  /** Host: send one event to this battle's guests. */
  sendEvent(event: BattleEvent): void {
    if (this.spectator) throw new Error('Ein Zuschauer kann keine Kampfereignisse senden.');
    (this.session as HostSession).sendEvents(event.seq, [event], this.battleId);
  }

  /** Host: ask the other seat's device to decide something. */
  sendRequest(request: WireRequest): void {
    if (this.spectator) throw new Error('Ein Zuschauer kann keine Anfragen senden.');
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
    if (this.spectator) throw new Error('Ein Zuschauer kann nicht antworten.');
    (this.session as ClientSession).sendAnswer(requestId, answer, this.battleId);
  }

  /** Spectator: ask the host for a fresh snapshot of this battle (e.g. after switching sides). */
  resync(): void {
    if (!(this.session instanceof ClientSession)) throw new Error('Nur ein Zuschauer kann einen Resync anfordern.');
    this.session.sendResync(this.battleId);
  }

  dispose(): void {
    this.subs.unsubscribe();
    this.events.complete();
    this.requests.complete();
    this.snapshots.complete();
  }
}
