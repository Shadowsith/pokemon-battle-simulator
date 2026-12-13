import { Observable, Subject, firstValueFrom, timeout } from 'rxjs';
import { WireAnswer, WireRequest } from '../battle/engine/events';
import { Message, MgPickMessage, PROTOCOL_VERSION, WelcomeMessage, encodeMessage } from './protocol';
import { DEFAULT_RETRY_MS, WELCOME_TIMEOUT_MS, MultiplayerSession, SessionOptions } from './session';
import { PeerId } from './transport';
import { MgButtonInput, MgFrame, MinigameResult, MinigameStartConfig } from '../minigames/minigame-types';
import { WebHostContext } from './web-host';

export class ClientSession extends MultiplayerSession {
  /** Assigned by the host's welcome message. */
  seat = -1;
  /** The role this device joins with; sent in every hello, also on a reconnect. */
  private joinRole: 'player' | 'spectator' = 'player';
  private spectator_ = false;
  private peerId: PeerId | null = null;
  private welcomeSub = new Subject<WelcomeMessage>();
  private joinResolve: ((w: WelcomeMessage) => void) | null = null;
  private joinReject: ((e: Error) => void) | null = null;
  private reconnecting = false;
  /** A reconnect loop is running or the connection is down (woken by visibilitychange). */
  private dropped = false;
  private wake: (() => void) | null = null;
  /**
   * Sent in every hello, so the host recognizes this device when it reconnects.
   * Web guests keep it in sessionStorage: a reload mid-battle rejoins with the
   * same clientId and gets its seat and battle state back (concept 6.3).
   */
  private readonly clientId = ClientSession.loadClientId();
  readonly joined$: Observable<WelcomeMessage>;
  private readonly tournamentSub = new Subject<unknown>();
  /** Tournament: each state the host sends (unchecked; the caller sanitizes it). */
  readonly tournament$: Observable<unknown> = this.tournamentSub.asObservable();
  private readonly mgFramesSub = new Subject<MgFrame>();
  /** Minigame mode: every simulated step of the host (events plus this guest's view). */
  readonly mgFrames$: Observable<MgFrame> = this.mgFramesSub.asObservable();
  private readonly mgEndSub = new Subject<MinigameResult[]>();
  /** Minigame mode: the round is over; the host's final ranking. */
  readonly mgEnd$: Observable<MinigameResult[]> = this.mgEndSub.asObservable();

  /** True when the host welcomed this device as a spectator (seat -1). */
  get spectator(): boolean {
    return this.spectator_;
  }

  constructor(opts: SessionOptions) {
    super({ ...opts, role: 'client' });
    this.joined$ = this.welcomeSub.asObservable();
    // Safari freezes the tab in the background; on return, reconnect at once
    // instead of waiting out the retry pause (concept 6.3).
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.dropped && !this.reconnecting) {
          void this.reconnect();
        } else if (document.visibilityState === 'visible') {
          this.wake?.();
        }
      });
    }
  }

  private static loadClientId(): string {
    // Only web guests persist it (concept 6.3); native guests and dev tabs
    // stay per-session, so several clients in one tab keep their own ids.
    if (WebHostContext.active) {
      try {
        const stored = sessionStorage.getItem('pbsim.clientId');
        if (stored) return stored;
        const id = `cl-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem('pbsim.clientId', id);
        return id;
      } catch {
        // sessionStorage unavailable: in-memory, like native guests
      }
    }
    return `cl-${Math.random().toString(36).slice(2, 10)}`;
  }

  protected hostPeerId(): PeerId | null {
    return this.peerId;
  }

  /**
   * Connect to the target session and say hello; resolves on welcome, rejects
   * on reject/timeout. `role` 'spectator' joins without a seat (lobby
   * spectators; the host may reject it, e.g. when the mode is not watchable).
   */
  async join(role: 'player' | 'spectator' = 'player'): Promise<WelcomeMessage> {
    const target = this.opts.target;
    if (!target) throw new Error('Kein Ziel-Session angegeben.');
    this.joinRole = role;
    this.peerId = await this.transport.connect(target.sessionId);
    // Subscribe before the hello goes out: transports may deliver synchronously.
    return new Promise<WelcomeMessage>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Keine Antwort vom Host.')), 5000);
      this.joinResolve = (w) => {
        clearTimeout(timer);
        resolve(w);
      };
      this.joinReject = (e) => {
        clearTimeout(timer);
        reject(e);
      };
      this.sendHello();
      this.wireKeepalive();
    });
  }

  private sendHello(): void {
    this.sendMsg(this.peerId!, {
      v: PROTOCOL_VERSION,
      t: 'hello',
      protocol: PROTOCOL_VERSION,
      appVersion: this.opts.appVersion,
      name: this.opts.name,
      avatarId: this.opts.avatarId,
      clientId: this.clientId,
      ...(this.joinRole === 'spectator' ? { role: 'spectator' } : {})
    });
  }

  /** The connection to the host dropped: show it as interrupted and reconnect. */
  protected onConnectionDropped(peer: PeerId): void {
    // A spectator holds no seat (seat -1), but it reconnects just the same.
    if (peer !== this.peerId || (this.seat < 0 && !this.spectator_) || this.reconnecting || this.isLost(peer)) return;
    this.dropped = true;
    this.peerEventsSub.next({ peer, state: 'interrupted' });
    void this.reconnect();
  }

  /**
   * Connect again and say hello until the host welcomes this device back, the
   * grace period runs out (the keepalive then declares the host lost) or the
   * session closes. The host reattaches the seat and resends what was missed.
   */
  private async reconnect(): Promise<void> {
    this.reconnecting = true;
    const retry = this.opts.reconnectRetryMs ?? DEFAULT_RETRY_MS;
    const target = this.opts.target!;
    try {
      while (!this.isClosed && this.withinGrace() && !this.isLost(this.peerId)) {
        try {
          this.peerId = await this.transport.connect(target.sessionId);
          const welcomed = firstValueFrom(this.joined$.pipe(timeout(WELCOME_TIMEOUT_MS)));
          this.sendHello();
          await welcomed;
          this.markConnected(this.peerId);
          this.dropped = false;
          return;
        } catch {
          // host not reachable yet, or no welcome: try again
        }
        await this.sleep(retry);
      }
    } finally {
      this.reconnecting = false;
    }
  }

  /** Waits `ms`, unless `visibilitychange` wakes the loop for an instant retry. */
  private async sleep(ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve();
      }, ms);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }

  protected dispatch(msg: Message, _from: PeerId): void {
    switch (msg.t) {
      case 'welcome':
        this.seat = msg.seat;
        this.spectator_ = msg.spectator === true;
        this.welcomeSub.next(msg);
        this.joinResolve?.(msg);
        break;
      case 'reject':
        this.rejectSub.next(msg.reason);
        this.joinReject?.(new Error(msg.reason));
        if (this.reconnecting) this.declareLost(this.hostPeerId()); // the seat is gone
        break;
      case 'lobby':
        this.lobbySub.next(msg);
        break;
      case 'teamRejected':
        this.teamRejectedSub.next(msg.reason);
        break;
      case 'start':
        this.startSub.next(msg.config);
        break;
      case 'events':
        this.eventsSub.next(msg);
        break;
      case 'request':
        this.requestsSub.next(msg);
        break;
      case 'snapshot':
        this.snapshotSub.next(msg);
        break;
      case 'tournament':
        this.tournamentSub.next(msg.state);
        break;
      case 'mgStart':
        this.mgStartSub.next(msg.config);
        break;
      case 'mgFrame':
        this.mgFramesSub.next({ step: msg.step, events: msg.events, view: msg.view });
        break;
      case 'mgEnd':
        this.mgEndSub.next(msg.results);
        break;
      case 'toLobby':
        this.lobbyReturnSub.next();
        break;
      case 'leave':
        this.declareLost(this.hostPeerId());
        break;
    }
  }

  setTeam(team: unknown): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'setTeam', team });
  }

  setReady(on: boolean): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'ready', on });
  }

  /** Confirm a rematch after the battle ended. */
  setRematch(on: boolean): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'rematch', on });
  }

  /** Ask the host to reopen the lobby after the battle ended (it answers with `toLobby` to every guest). */
  requestLobby(): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'toLobby' });
  }

  sendAnswer(requestId: string, answer: WireAnswer, battle?: string): void {
    this.sendMsg(this.hostPeerId()!, {
      v: PROTOCOL_VERSION,
      t: 'command',
      ...(battle ? { battle } : {}),
      requestId,
      answer
    });
  }

  /** Spectator: ask the host for a fresh snapshot of `battle` (default 'main'). */
  sendResync(battle?: string): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'resync', ...(battle ? { battle } : {}) });
  }

  sendAck(seq: number, battle?: string): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'ack', ...(battle ? { battle } : {}), seq });
  }

  /** Tournament: this seat wants to fight its open match. */
  sendTournamentFight(round: number, index: number): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'tournamentFight', round, index });
  }

  /** Tournament: the outcome of this seat's NPC match. */
  sendTournamentReport(round: number, index: number, won: boolean): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'tournamentReport', round, index, won });
  }

  // --- minigame mode ---------------------------------------------------------

  /** This seat picked its Pokémon in the lobby (cosmetic only). */
  sendMgPick(species: number): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'mgPick', species });
  }

  /** The guest's button presses since its last message (the host stamps slot and step). */
  sendMgInput(inputs: readonly MgButtonInput[]): void {
    this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'mgInput', inputs: [...inputs] });
  }
}
