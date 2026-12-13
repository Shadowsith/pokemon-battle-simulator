import { Observable, Subject } from 'rxjs';
import { BattleEvent, EngineConfig, ViewPatch, WireRequest } from '../battle/engine/events';
import { ViewerSide, filterEventFor, filterViewFor } from '../battle/engine/reveal-filter';
import { EventsMessage, HostMessage, PROTOCOL_VERSION, RequestMessage, SnapshotMessage } from './protocol';
import { PeerId } from './transport';

/**
 * One device a battle sends to: its transport peer and the engine side its
 * seat plays (`spectator` when it has none). Every event, snapshot and
 * catch-up this battle sends is filtered for this viewer first
 * (reveal-filter.ts): the other side's unrevealed items, abilities and
 * moves never reach it.
 */
export interface BattleViewer {
  peer: PeerId;
  side: ViewerSide;
}

/**
 * One battle the host runs (docs/tournament-concept.md, part C): the event log
 * and its sequence, per-peer acks for a reconnecting guest's catch-up, the
 * snapshot provider, and the reattach signal that resends the open question.
 * Outside tournaments there is exactly one battle ('main'); a tournament starts
 * one per PvP match ("round:index"), so several battles run in parallel and
 * every battle-phase message carries the battle id. Plain class — the
 * {@link HostSession} owns the map and wires the transport.
 */
export class HostBattle {
  /** Emits when one of this battle's seats reattached mid-battle. */
  readonly reattach$: Observable<PeerId>;
  private readonly reattachSub = new Subject<PeerId>();
  /** Set by the host's battle flow: the full BattleView for a reconnecting guest. */
  snapshotProvider: ((seq: number) => unknown) | null = null;
  /** Every event sent so far, for the catch-up of a reconnecting guest. */
  private readonly eventLog: BattleEvent[] = [];
  private readonly lastAck = new Map<PeerId, number>();

  constructor(
    readonly id: string,
    /** The seats that play this battle. */
    readonly seats: readonly number[],
    public config: EngineConfig,
    /** Send one message to one peer. */
    private readonly send: (peer: PeerId, msg: HostMessage) => void,
  ) {
    this.reattach$ = this.reattachSub.asObservable();
  }

  /** The sequence number of the last event sent. */
  get seq(): number {
    return this.eventLog.at(-1)?.seq ?? 0;
  }

  /**
   * Append `events` to the log (unfiltered, for every later catch-up) and
   * send each viewer its own filtered copy.
   */
  emitEvents(fromSeq: number, events: BattleEvent[], viewers: readonly BattleViewer[]): void {
    this.eventLog.push(...events);
    for (const { peer, side } of viewers) {
      const msg: EventsMessage = {
        v: PROTOCOL_VERSION,
        t: 'events',
        battle: this.id,
        fromSeq,
        events: events.map((e) => filterEventFor(side, e)),
      };
      this.send(peer, msg);
    }
  }

  /** Ask one seat's device to decide something. */
  sendRequest(peer: PeerId, request: WireRequest): void {
    const msg: RequestMessage = { v: PROTOCOL_VERSION, t: 'request', battle: this.id, request };
    this.send(peer, msg);
  }

  sendSnapshot(viewer: BattleViewer, view: unknown): void {
    const filtered =
      typeof view === 'object' && view !== null ? filterViewFor(viewer.side, view as ViewPatch) : view;
    const msg: SnapshotMessage = { v: PROTOCOL_VERSION, t: 'snapshot', battle: this.id, seq: this.seq, view: filtered };
    this.send(viewer.peer, msg);
  }

  /**
   * A spectator joins mid-battle: only the snapshot at the current `seq`, no
   * event replay (unlike {@link catchUp}, there is no ack to catch up from).
   * The snapshot is filtered for the spectator: revealed information only for
   * both sides (reveal-filter.ts). The events after it arrive live.
   */
  watch(viewer: BattleViewer): void {
    if (this.snapshotProvider) this.sendSnapshot(viewer, this.snapshotProvider(this.seq));
  }

  /** Record a guest's ack, so its catch-up only resends what it missed. */
  noteAck(peer: PeerId, seq: number): void {
    this.lastAck.set(peer, seq);
  }

  /** The guest reattached on a new connection: keep its last ack under the new peer id. */
  moveAck(oldPeer: PeerId, newPeer: PeerId): void {
    const ack = this.lastAck.get(oldPeer);
    this.lastAck.delete(oldPeer);
    if (ack !== undefined) this.lastAck.set(newPeer, ack);
  }

  /**
   * A reconnecting guest gets the full view, the events it missed — both
   * filtered for its side — and (via reattach$) the open request again.
   */
  catchUp(viewer: BattleViewer): void {
    if (this.snapshotProvider) this.sendSnapshot(viewer, this.snapshotProvider(this.seq));
    const fromSeq = (this.lastAck.get(viewer.peer) ?? 0) + 1;
    const events = this.eventLog.filter((e) => e.seq >= fromSeq);
    if (events.length) {
      const msg: EventsMessage = {
        v: PROTOCOL_VERSION,
        t: 'events',
        battle: this.id,
        fromSeq,
        events: events.map((e) => filterEventFor(viewer.side, e)),
      };
      this.send(viewer.peer, msg);
    }
    this.reattachSub.next(viewer.peer);
  }
}
