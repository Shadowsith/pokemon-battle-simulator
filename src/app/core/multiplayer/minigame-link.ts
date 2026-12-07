import { EMPTY, Observable, Subscription, filter, map } from 'rxjs';
import { MgFrame, MinigameEvent, MinigameResult, MinigameStartConfig } from '../minigames/minigame-types';
import { MinigameSink } from '../minigames/minigame-sink';
import { PROTOCOL_VERSION } from './protocol';
import { HostSession, MultiplayerSession } from './session';
import { ClientSession } from './client-session';

/**
 * One minigame round over the session (docs/minigames-concept.md, section 7),
 * the minigame counterpart of {@link BattleLink}: the host streams every
 * simulated step to the guest (`mgFrame`: events plus the full view for the
 * guest's slot) and receives its button presses; the guest only renders.
 */
export class MinigameLink {
  readonly host: boolean;
  /** The host's `mgStart` payload: game, seed, lanes. */
  readonly start: MinigameStartConfig;
  /** This device's seat (0 = host) and its lane (slot = seat). */
  readonly seat: number;
  readonly mySlot: number;

  /** Host: a guest's button presses since its last message. */
  readonly inputs$: Observable<{ seat: number; inputs: { button: string; kind: 'down' | 'up' }[] }>;
  /** Guest: every simulated step of the host, buffered from the start. */
  readonly frames$: Observable<MgFrame>;
  /** Guest: the round is over; the host's final ranking. */
  readonly end$: Observable<MinigameResult[]>;
  /** The other device is gone for good (grace period over, or it left). */
  readonly lost$: Observable<void>;

  private readonly subs = new Subscription();

  constructor(
    private readonly session: MultiplayerSession,
    start: MinigameStartConfig,
    seat: number,
  ) {
    this.host = session instanceof HostSession;
    this.start = start;
    this.seat = seat;
    this.mySlot = start.seats.find((s) => s.seat === seat)?.slot ?? seat;
    // Only one role's streams exist; the other side sees an empty stream.
    this.inputs$ = this.host ? (session as HostSession).mgInputs$ : EMPTY;
    this.frames$ = this.host ? EMPTY : (session as ClientSession).mgFrames$;
    this.end$ = this.host ? EMPTY : (session as ClientSession).mgEnd$;
    this.lost$ = session.peerEvents$.pipe(
      filter((e) => e.state === 'lost'),
      map(() => undefined),
    );
  }

  /** Host: send one simulated step to the guests. */
  sendFrame(step: number, events: MinigameEvent[], view: unknown): void {
    (this.session as HostSession).sendMgFrame({ v: PROTOCOL_VERSION, t: 'mgFrame', step, events, view });
  }

  /** Host: the round is over. */
  sendEnd(results: MinigameResult[]): void {
    (this.session as HostSession).sendMgEnd(results);
  }

  /** Guest: this seat's button presses since the last call. */
  sendInput(inputs: readonly { button: string; kind: 'down' | 'up' }[]): void {
    (this.session as ClientSession).sendMgInput(inputs);
  }

  dispose(): void {
    this.subs.unsubscribe();
  }
}

/**
 * Host: the sink half of the fan-out (like the battle engine's
 * `BroadcastPresenter`). Every simulated step becomes one `mgFrame` with the
 * step's events and the full view for the guest's lane, so the guest never
 * simulates and always shows the host's state.
 */
export class BroadcastMinigameSink implements MinigameSink {
  constructor(
    private readonly send: (step: number, events: MinigameEvent[], view: unknown) => void,
    /** The game's view for one lane (bound to the host's game). */
    private readonly viewOf: (slot: number) => unknown,
    private readonly guestSlot: number,
  ) {}

  handle(events: MinigameEvent[], step: number): void {
    this.send(step, events, this.viewOf(this.guestSlot));
  }
}
