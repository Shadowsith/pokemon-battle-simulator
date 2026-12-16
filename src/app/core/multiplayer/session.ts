import { EMPTY, Observable, Subject, Subscription, firstValueFrom, timeout } from 'rxjs';
import { BattleFormat, Side } from '../battle/battle-format';
import { MinigameDifficulty } from '../minigames/minigame-types';
import {
  BattleEvent,
  CoopRunChoice,
  EngineConfig,
  MultiplayerMode,
  TEAM_BATTLE_SEATS,
  WireAnswer,
  WireRequest,
  isTeamMode
} from '../battle/engine/events';
import { TeamPokemon } from '../models/team.model';
import type { TournamentConfig } from '../models/tournament.model';
import {
  AckMessage,
  ClientMessage,
  CommandMessage,
  EventsMessage,
  HostMessage,
  LobbyMessage,
  Message,
  MgFrameMessage,
  PROTOCOL_VERSION,
  ReadyMessage,
  RematchMessage,
  RejectMessage,
  RequestMessage,
  SetTeamMessage,
  SnapshotMessage,
  StartMessage,
  TeamRejectedMessage,
  TournamentFightMessage,
  TournamentReportMessage,
  WelcomeMessage,
  decodeMessage,
  encodeMessage
} from './protocol';
import { StartExtras } from './coop-run';
import { HostBattle, BattleViewer } from './host-battle';
import { SpectatorRoster } from './spectator-roster';
import { matchKey } from './tournament-run';
import { MultiplayerTransport, PeerEvent, PeerId, SessionInfo } from './transport';
import { validateTeam } from './team-validation';
import { isValidNickname } from './web-host';
import { trainerLabel } from '../models/trainer.model';
import { MgFrame, MgButtonInput, MinigameResult, MinigameStartConfig } from '../minigames/minigame-types';
import { assignmentFor, battleIdOf, buildStartConfig } from './start-config';
import { MinigameHostLink } from './session-minigames';
import { buildLobbyMessage, lobbyForViewer } from './session-lobby';
import { SpectatorHostLink, battleViewers, viewerOfSeat } from './session-spectators';
import { startConfigForSeat } from '../battle/engine/reveal-filter';

export { assignmentFor, battleIdOf };

/**
 * Session / lobby layer (docs/multiplayer-concept.md, section C), plain
 * TypeScript over a {@link MultiplayerTransport}: handshake, seats, lobby
 * state, team validation on the host, start, and the battle-phase relay
 * (events / requests / commands / acks) the BattleEngine plugs into.
 *
 * {@link HostSession} runs on one device and owns the battle; a
 * {@link ClientSession} joins, sends its team and renders what the host sends.
 */

export type SessionRole = 'host' | 'client';

/**
 * How the session sees the other side. A dropped connection is only
 * `interrupted`: the guest reconnects within the grace period. `lost` is
 * final (grace period over, or the other side left).
 */
export interface SessionPeerEvent {
  peer: PeerId;
  state: 'connected' | 'interrupted' | 'lost';
}
export type SessionPhase = 'idle' | 'lobby' | 'battle' | 'closed';

export interface SessionOptions {
  transport: MultiplayerTransport;
  role: SessionRole;
  name: string;
  avatarId: string;
  appVersion: string;
  /** Host: what to advertise. Client: the session to join. */
  sessionId?: string;
  target?: SessionInfo;
  mode?: MultiplayerMode;
  format?: BattleFormat;
  maxSeats?: number;
  /** Host: learnset check for incoming teams (DexDataService.legalMoves). */
  legalMoves?: (speciesId: string) => Promise<string[]>;
  /** Keepalive: ping every `pingIntervalMs`, peer lost after `graceMs` silence. */
  pingIntervalMs?: number;
  graceMs?: number;
  /** Guest: pause between reconnect attempts after a dropped connection. */
  reconnectRetryMs?: number;
  /** Host: optional turn timer in seconds (0/absent = off). */
  turnSeconds?: number;
  /** Host, coop run: the challenge and region, shown in the lobby. */
  run?: CoopRunChoice;
  /** Host, tournament: the settings, shown in the lobby. */
  tournament?: TournamentConfig;
  /** Host, minigame mode: the game and the NPC difficulty, chosen in the lobby. */
  minigame?: { game: string; difficulty: MinigameDifficulty };
}

/** A tournament message from a seat, forwarded by the host. */
export interface SeatTournamentMessage {
  seat: number;
  msg: TournamentFightMessage | TournamentReportMessage;
}

export interface SeatState {
  seat: number;
  peer: PeerId | null;
  name: string;
  avatarId: string;
  team: TeamPokemon[] | null;
  ready: boolean;
  connected: boolean;
  /** The guest device's id from its hello, for reattaching after a reconnect. */
  clientId?: string;
  /** Minigame mode: the species this seat picked in the lobby. */
  species?: number;
}

const DEFAULT_PING_MS = 2000;
const DEFAULT_GRACE_MS = 30000;
/**
 * Browser guests (peer ids `wN`) hold their seat longer: Safari freezes the
 * tab in the background and drops the socket, and the guest is back within
 * seconds of returning (docs/local-webserver-concept.md, 6.3).
 */
export const WEB_GRACE_MS = 120000;
/** Guest: pause between two reconnect attempts. */
export const DEFAULT_RETRY_MS = 2000;
/** Guest: how long a reconnect attempt waits for the host's welcome. */
export const WELCOME_TIMEOUT_MS = 5000;

export abstract class MultiplayerSession {
  readonly role: SessionRole;
  protected readonly transport: MultiplayerTransport;
  protected readonly opts: SessionOptions;

  readonly lobby$: Observable<LobbyMessage>;
  readonly start$: Observable<EngineConfig>;
  readonly events$: Observable<EventsMessage>;
  /** The full request message, so a battle page can filter parallel battles by `battle`. */
  readonly requests$: Observable<RequestMessage>;
  readonly snapshot$: Observable<SnapshotMessage>;
  readonly commands$: Observable<CommandMessage>;
  readonly acks$: Observable<AckMessage>;
  readonly reject$: Observable<string>;
  readonly teamRejected$: Observable<string>;
  readonly peerEvents$: Observable<SessionPeerEvent>;
  /** Minigame mode: a round starts (host: its own starts; guest: the host's). */
  readonly mgStart$: Observable<MinigameStartConfig>;
  /** The battle is over and the lobby is open again (host: its own reopen; guest: the host's `toLobby`). */
  readonly lobbyReturn$: Observable<void>;

  protected readonly lobbySub = new Subject<LobbyMessage>();
  protected readonly startSub = new Subject<EngineConfig>();
  protected readonly eventsSub = new Subject<EventsMessage>();
  protected readonly requestsSub = new Subject<RequestMessage>();
  protected readonly snapshotSub = new Subject<SnapshotMessage>();
  protected readonly commandsSub = new Subject<CommandMessage>();
  protected readonly acksSub = new Subject<AckMessage>();
  protected readonly rejectSub = new Subject<string>();
  protected readonly teamRejectedSub = new Subject<string>();
  protected readonly peerEventsSub = new Subject<SessionPeerEvent>();
  protected readonly mgStartSub = new Subject<MinigameStartConfig>();
  protected readonly lobbyReturnSub = new Subject<void>();

  private readonly subs = new Subscription();
  private lastSeen = Date.now();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingSeq = 0;
  private lostEmitted = new Set<PeerId>();
  private closed = false;

  constructor(opts: SessionOptions) {
    this.opts = opts;
    this.role = opts.role;
    this.transport = opts.transport;
    this.lobby$ = this.lobbySub.asObservable();
    this.start$ = this.startSub.asObservable();
    this.events$ = this.eventsSub.asObservable();
    this.requests$ = this.requestsSub.asObservable();
    this.snapshot$ = this.snapshotSub.asObservable();
    this.commands$ = this.commandsSub.asObservable();
    this.acks$ = this.acksSub.asObservable();
    this.reject$ = this.rejectSub.asObservable();
    this.teamRejected$ = this.teamRejectedSub.asObservable();
    this.peerEvents$ = this.peerEventsSub.asObservable();
    this.mgStart$ = this.mgStartSub.asObservable();
    this.lobbyReturn$ = this.lobbyReturnSub.asObservable();

    this.subs.add(
      this.transport.messages().subscribe(({ peer, msg }) => this.onBytes(peer, msg))
    );
    this.subs.add(this.transport.peerEvents().subscribe((ev) => this.onPeerEvent(ev)));
  }

  protected wireKeepalive(): void {
    const every = this.opts.pingIntervalMs ?? DEFAULT_PING_MS;
    const grace = this.opts.graceMs ?? DEFAULT_GRACE_MS;
    this.pingTimer = setInterval(() => {
      const now = Date.now();
      if (this.role === 'host') {
        this.broadcastMsg({ v: PROTOCOL_VERSION, t: 'ping', seq: ++this.pingSeq });
        for (const [peer, lastPong] of this.lastPongSeen()) {
          if (now - lastPong > this.graceFor(peer)) this.declareLost(peer);
        }
      } else if (now - this.lastSeen > grace) {
        this.declareLost(this.hostPeerId());
      }
    }, every);
  }

  /** Host: last pong per peer. Overridden by HostSession; base keeps a global view. */
  protected lastPongSeen(): Map<PeerId, number> {
    return new Map();
  }

  /** The grace period for one peer: web guests (`wN`) wait longer (concept 6.3). */
  protected graceFor(peer: PeerId): number {
    const grace = this.opts.graceMs ?? DEFAULT_GRACE_MS;
    return peer.startsWith('w') ? Math.max(grace, WEB_GRACE_MS) : grace;
  }

  /** The peer id that stands for "the other side" on this transport. */
  protected abstract hostPeerId(): PeerId | null;

  /** Called when a peer crossed the grace period (host overrides to update seats). */
  protected onPeerLost(_peer: PeerId): void {
    /* subclasses react */
  }

  protected declareLost(peer: PeerId | null): void {
    if (!peer || this.lostEmitted.has(peer)) return;
    this.lostEmitted.add(peer);
    this.peerEventsSub.next({ peer, state: 'lost' });
    this.onPeerLost(peer);
  }

  /** The other side answers again (host: after its hello; guest: after the welcome). */
  protected markConnected(peer: PeerId): void {
    this.lostEmitted.delete(peer);
    this.peerEventsSub.next({ peer, state: 'connected' });
  }

  /** Was `peer` already declared lost for good? */
  protected isLost(peer: PeerId | null): boolean {
    return !!peer && this.lostEmitted.has(peer);
  }

  protected get isClosed(): boolean {
    return this.closed;
  }

  /** Has the other side been heard from within the grace period? */
  protected withinGrace(): boolean {
    return Date.now() - this.lastSeen <= (this.opts.graceMs ?? DEFAULT_GRACE_MS);
  }

  /**
   * The transport's connections are only a means: a new one counts once the
   * handshake passed (`markConnected`), and a dropped one only interrupts
   * until the grace period runs out or the guest is back.
   */
  protected onPeerEvent(ev: PeerEvent): void {
    if (ev.state === 'lost' && !this.closed) this.onConnectionDropped(ev.peer);
  }

  protected abstract onConnectionDropped(peer: PeerId): void;

  private onBytes(peer: PeerId, bytes: Uint8Array): void {
    const now = Date.now();
    this.lastSeen = now;
    const msg = decodeMessage(bytes);
    if (!msg) return;
    if (msg.t === 'pong') {
      this.notePong(peer, now);
      return;
    }
    if (msg.t === 'ping') {
      if (this.role === 'client') this.sendMsg(this.hostPeerId()!, { v: PROTOCOL_VERSION, t: 'pong' });
      return;
    }
    this.dispatch(msg, peer);
  }

  /** Host records each peer's pong for the grace-period watchdog. */
  protected notePong(_peer: PeerId, _now: number): void {
    /* HostSession overrides */
  }

  protected abstract dispatch(msg: Message, from: PeerId): void;

  protected sendMsg(peer: PeerId, msg: Message): void {
    this.transport.send(peer, encodeMessage(msg));
  }

  protected broadcastMsg(msg: Message): void {
    this.transport.send('all', encodeMessage(msg));
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    // The keepalive stops first: a farewell over an already closed transport
    // may throw, and must not leave the interval running (a leaked session
    // kept pinging and kept a Node process alive).
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.subs.unsubscribe();
    // Tell the other side we are leaving, so it does not wait out the grace period.
    try {
      this.broadcastMsg({ v: PROTOCOL_VERSION, t: 'leave' });
    } catch {
      // the transport is gone already; nobody is left to tell
    }
    await this.transport.close();
    for (const s of [
      this.lobbySub,
      this.startSub,
      this.eventsSub,
      this.requestsSub,
      this.snapshotSub,
      this.commandsSub,
      this.acksSub,
      this.rejectSub,
      this.teamRejectedSub,
      this.peerEventsSub
    ]) {
      s.complete();
    }
  }
}

export class HostSession extends MultiplayerSession {
  readonly sessionId: string;
  readonly mode: MultiplayerMode;
  readonly format: BattleFormat;
  readonly maxSeats: number;
  readonly turnSeconds: number;
  /** Emits when a disconnected seat reattached mid-'main'-battle, so the host can resend the open request. */
  readonly reattach$: Observable<PeerId>;
  /**
   * What the next start brings once every seat confirmed (a coop run: the next
   * trainer); null from it = nothing follows. Unset: a rematch with the same extras.
   */
  nextStart: (() => StartExtras | null) | null = null;
  private readonly seats = new Map<number, SeatState>();
  private readonly lastPong = new Map<PeerId, number>();
  private readonly rematchVotes = new Set<number>();
  /** Every battle this host runs ('main' outside tournaments, one "round:index" per tournament PvP match). */
  private readonly battles = new Map<string, HostBattle>();
  private readonly reattachSub = new Subject<PeerId>();
  private started = false;
  /** The current battle's NPC / field / run leg (kept for a rematch). */
  private extras: StartExtras = {};
  /** Tournament: the latest state, resent to a guest that (re)joins. */
  private tournamentState: unknown = null;
  private readonly tournamentSub = new Subject<SeatTournamentMessage>();
  /** Tournament messages from the guests' seats. */
  readonly tournament$: Observable<SeatTournamentMessage> = this.tournamentSub.asObservable();
  private readonly seatCommandsSub = new Subject<{ seat: number; msg: CommandMessage }>();
  /** A guest's answer, with the seat it came from (routed to the battle it belongs to). */
  readonly seatCommands$: Observable<{ seat: number; msg: CommandMessage }> = this.seatCommandsSub.asObservable();
  private readonly mgInputsSub = new Subject<{ seat: number; inputs: MgButtonInput[] }>();
  /** Host, minigame mode: a guest's button presses, with the seat they came from. */
  readonly mgInputs$: Observable<{ seat: number; inputs: MgButtonInput[] }> = this.mgInputsSub.asObservable();
  /** Spectator roster + hello / mid-battle join, split into session-spectators.ts. */
  private readonly spectatorLink: SpectatorHostLink;
  /** Minigame-mode handling (round start, frames, guest inputs), split into session-minigames.ts. */
  private readonly minigames: MinigameHostLink;

  /** The spectators watching this session (peers without a seat). */
  private get spectators(): SpectatorRoster {
    return this.spectatorLink.roster;
  }

  constructor(opts: SessionOptions) {
    super({ ...opts, role: 'host' });
    this.sessionId = opts.sessionId ?? `sess-${Math.random().toString(36).slice(2, 10)}`;
    this.mode = opts.mode ?? 'pvp-1v1';
    this.format = opts.format ?? 'singles';
    this.maxSeats = opts.maxSeats ?? 2;
    this.turnSeconds = opts.turnSeconds ?? 0;
    this.reattach$ = this.reattachSub.asObservable();
    this.seats.set(0, {
      seat: 0,
      peer: null,
      name: opts.name,
      avatarId: opts.avatarId,
      team: null,
      ready: false,
      connected: true
    });
    this.spectatorLink = new SpectatorHostLink({
      sessionId: () => this.sessionId,
      mode: () => this.mode,
      isStarted: () => this.started,
      battle: (id) => this.battles.get(id),
      seatOfPeer: (peer) => this.seatOfPeer(peer),
      send: (peer, msg) => this.sendMsg(peer, msg),
      notePong: (peer) => this.lastPong.set(peer, Date.now()),
      markConnected: (peer) => this.markConnected(peer),
      broadcastLobby: () => this.broadcastLobby()
    });
    this.minigames = new MinigameHostLink(
      {
        minigame: opts.minigame,
        isStarted: () => this.started,
        markStarted: () => {
          this.started = true;
        },
        seats: () => this.seatList,
        seatOfPeer: (peer) => this.seatOfPeer(peer),
        send: (peer, msg) => this.sendMsg(peer, msg),
        broadcast: (msg) => this.broadcastMsg(msg),
        broadcastLobby: () => this.broadcastLobby()
      },
      this.mgStartSub,
      this.mgInputsSub
    );
  }

  get info(): SessionInfo {
    return {
      sessionId: this.sessionId,
      transport: 'lan',
      hostName: this.opts.name,
      mode: this.mode,
      format: this.format,
      maxSeats: this.maxSeats,
      advertisedAt: Date.now(),
      spectatable: this.spectatable,
      spectators: this.spectators.count,
      ...(this.opts.minigame ? { game: this.opts.minigame.game } : {})
    };
  }

  /** Spectators may join the PvP and coop modes (tournaments and minigames stay seat-only). */
  get spectatable(): boolean {
    return this.mode === 'pvp-1v1' || this.mode === 'pvp-2v2' || this.mode === 'coop' || this.mode === 'coop-run';
  }

  get seatList(): SeatState[] {
    return [...this.seats.values()].sort((a, b) => a.seat - b.seat);
  }

  /** Advertise the session and start listening. */
  async open(): Promise<SessionInfo> {
    await this.transport.advertise(this.info);
    this.wireKeepalive();
    return this.info;
  }

  protected hostPeerId(): PeerId | null {
    return null; // the host has no single "other side"
  }

  protected override lastPongSeen(): Map<PeerId, number> {
    return this.lastPong;
  }

  protected override notePong(peer: PeerId, now: number): void {
    this.lastPong.set(peer, now);
  }

  protected dispatch(msg: Message, from: PeerId): void {
    switch (msg.t) {
      case 'hello':
        void this.onHello(msg, from);
        break;
      case 'setTeam':
        void this.onSetTeam(msg, from);
        break;
      case 'ready':
        this.onReady(msg, from);
        break;
      case 'rematch':
        this.onRematch(msg, from);
        break;
      case 'toLobby':
        if (this.seatByPeer(from)) this.returnToLobby();
        break;
      case 'tournamentFight':
      case 'tournamentReport': {
        const seat = this.seatByPeer(from);
        if (seat) this.tournamentSub.next({ seat: seat.seat, msg });
        break;
      }
      case 'command': {
        // Only a seat's answer counts: a spectator peer (or a stale one) changes nothing.
        const seat = this.seatByPeer(from);
        if (seat) {
          this.commandsSub.next(msg);
          this.seatCommandsSub.next({ seat: seat.seat, msg });
        }
        break;
      }
      case 'resync': {
        // A spectator asks for a fresh snapshot (e.g. after switching sides).
        const battle = this.battleFor(msg.battle ?? 'main');
        if (this.spectators.has(from) && battle?.snapshotProvider) {
          battle.sendSnapshot(this.viewerOf(from, battle), battle.snapshotProvider(battle.seq));
        }
        break;
      }
      case 'mgPick':
        this.minigames.onPick(from, msg.species);
        break;
      case 'mgInput':
        this.minigames.onInput(from, msg.inputs);
        break;
      case 'ack':
        this.battles.get(msg.battle ?? 'main')?.noteAck(from, msg.seq);
        this.acksSub.next(msg);
        break;
      case 'leave':
        this.declareLost(from);
        break;
    }
  }

  private onHello(msg: Extract<ClientMessage, { t: 'hello' }>, from: PeerId): void {
    const reject = (reason: string) => this.sendMsg(from, { v: PROTOCOL_VERSION, t: 'reject', reason });
    // Browser guests (web server peers, ids "wN") may choose a nickname
    // (docs/local-webserver-concept.md, 5.4); the host does not trust the page.
    // No name falls back to the trainer sprite's label; anything else must be
    // a valid nickname or exactly that label.
    if (from.startsWith('w')) {
      const fallback = trainerLabel(msg.avatarId);
      if (msg.name.trim() === '') msg = { ...msg, name: fallback };
      else if (!isValidNickname(msg.name) && msg.name !== fallback) {
        reject('Bitte einen gültigen Nickname eingeben.');
        return;
      }
    }
    if (msg.protocol !== PROTOCOL_VERSION || msg.appVersion !== this.opts.appVersion) {
      reject('Bitte alle Apps aktualisieren.');
      return;
    }
    // A spectator joins without a seat: no team, no ready toggle, it never decides anything.
    if (msg.role === 'spectator') {
      this.spectatorLink.onHello(msg, from);
      return;
    }
    // Reattach the seat of the same device (its clientId; the host may not have noticed the drop
    // yet) or a disconnected seat with the same trainer, else take a free seat.
    const reattached =
      (msg.clientId ? this.seatList.find((s) => s.clientId === msg.clientId) : undefined) ??
      this.seatList.find((s) => s.seat > 0 && !s.connected && s.name === msg.name && s.avatarId === msg.avatarId);
    if (reattached?.peer && reattached.peer !== from) this.movePeer(reattached.peer, from);
    let seat = reattached;
    if (!seat) {
      if (this.started) {
        reject('Die Session hat bereits begonnen.');
        return;
      }
      const free = this.maxSeats - this.seats.size;
      if (free <= 0) {
        reject('Session ist voll.');
        return;
      }
      seat = {
        seat: this.freeSeatNumber(),
        peer: from,
        name: msg.name,
        avatarId: msg.avatarId,
        team: null,
        ready: false,
        connected: true
      };
      this.seats.set(seat.seat, seat);
    }
    seat.peer = from;
    seat.name = msg.name;
    seat.avatarId = msg.avatarId;
    seat.clientId = msg.clientId;
    seat.connected = true;
    this.lastPong.set(from, Date.now());
    this.sendMsg(from, { v: PROTOCOL_VERSION, t: 'welcome', sessionId: this.sessionId, seat: seat.seat });
    this.markConnected(from);
    this.broadcastLobby();
    if (this.tournamentState !== null) this.sendMsg(from, { v: PROTOCOL_VERSION, t: 'tournament', state: this.tournamentState });
    if (this.started && reattached) this.sendCatchUp(from);
  }

  /** The lowest unused seat number (a released seat leaves a hole that the next guest fills). */
  private freeSeatNumber(): number {
    let seat = 1;
    while (this.seats.has(seat)) seat++;
    return seat;
  }

  /**
   * Frees a guest seat before the battle started (the online room: a guest
   * left the waiting room for good). The seat number becomes free again;
   * a started session keeps its seats (drops are handled by the battle).
   */
  releaseSeat(seatNo: number): boolean {
    const seat = this.seats.get(seatNo);
    if (seatNo === 0 || !seat || this.started) return false;
    if (seat.peer) this.lastPong.delete(seat.peer);
    this.seats.delete(seatNo);
    this.rematchVotes.delete(seatNo);
    this.broadcastLobby();
    return true;
  }

  /**
   * Stores a team the caller already validated (the online room validates
   * strictly first) synchronously, unreadies the seat and broadcasts the
   * lobby, so a `ready` that follows in the same burst is never undone by a
   * still running asynchronous validation.
   */
  assignTeam(seatNo: number, team: TeamPokemon[]): boolean {
    const seat = this.seats.get(seatNo);
    if (!seat) return false;
    seat.team = team;
    seat.ready = false;
    this.broadcastLobby();
    return true;
  }

  /** A reattached guest's old connection: forget its watchdog entry, keep its last ack for the catch-up. */
  private movePeer(old: PeerId, next: PeerId): void {
    this.lastPong.delete(old);
    for (const b of this.battles.values()) b.moveAck(old, next);
  }

  /** A reconnecting guest gets, for every battle its seat plays, the view, the missed events and the open request again. */
  private sendCatchUp(peer: PeerId): void {
    const seat = this.seatByPeer(peer)?.seat;
    for (const battle of this.battles.values()) {
      if (seat === undefined || battle.seats.includes(seat)) battle.catchUp(this.viewerOf(peer, battle));
    }
  }

  /** The viewer a peer is in one battle: its peer id and the side its seat plays. */
  private viewerOf(peer: PeerId, battle: HostBattle): BattleViewer {
    return viewerOfSeat(peer, battle, this.seatOfPeer(peer));
  }

  /** Every viewer of one battle: its seats' devices plus the 'main' battle's spectators. */
  private viewersOf(battle: HostBattle): BattleViewer[] {
    return battleViewers(battle, this.seats, this.spectators.peers());
  }



  private async onSetTeam(msg: SetTeamMessage, from: PeerId): Promise<void> {
    const seat = this.seatByPeer(from);
    if (!seat) return;
    const res = await validateTeam(msg.team, this.opts.legalMoves);
    if (!res.ok) {
      this.sendMsg(from, { v: PROTOCOL_VERSION, t: 'teamRejected', reason: res.reason });
      this.teamRejectedSub.next(res.reason);
      return;
    }
    seat.team = res.team;
    seat.ready = false;
    this.broadcastLobby();
  }

  private onReady(msg: ReadyMessage, from: PeerId): void {
    const seat = this.seatByPeer(from);
    if (!seat) return;
    seat.ready = msg.on;
    this.broadcastLobby();
  }

  /** A seat wants a rematch; once every seat confirmed, the host starts a fresh battle. */
  private onRematch(msg: RematchMessage, from: PeerId): void {
    const seat = this.seatByPeer(from);
    if (!seat) return;
    this.voteRematch(seat.seat, msg.on);
  }

  /** The host's own seat confirms a rematch. */
  setLocalRematch(on: boolean): void {
    this.voteRematch(0, on);
  }

  private voteRematch(seat: number, on: boolean): void {
    if (!this.started) return;
    if (on) this.rematchVotes.add(seat);
    else this.rematchVotes.delete(seat);
    if (!this.seatList.every((s) => this.rematchVotes.has(s.seat))) return;
    if (this.mode === 'minigame') {
      // A minigame rematch is a fresh round (new seed, same lobby picks).
      this.rematchVotes.clear();
      this.minigames.emitStart();
      return;
    }
    if (!this.nextStart) {
      this.restart();
      return;
    }
    const next = this.nextStart();
    if (next) this.restart(next);
    else this.rematchVotes.clear(); // nothing follows (a finished coop run)
  }

  /**
   * Back to the lobby after a battle (any seat may ask): no battle runs any
   * more, every seat is unready, and the guests are told to leave their result
   * screens. Teams stay; a seat may change it before readying up again.
   * Not in a tournament, whose bracket lives on in the hub.
   */
  returnToLobby(): void {
    if (!this.started || this.mode === 'tournament') return;
    this.started = false;
    this.rematchVotes.clear();
    this.extras = {};
    for (const seat of this.seats.values()) seat.ready = false;
    this.broadcastMsg({ v: PROTOCOL_VERSION, t: 'toLobby' });
    this.lobbyReturnSub.next();
    this.broadcastLobby();
  }

  protected override onPeerLost(peer: PeerId): void {
    const seat = this.seatByPeer(peer);
    if (seat?.connected) {
      seat.connected = false;
      this.broadcastLobby();
      return;
    }
    // A spectator is gone for good the moment it is lost: no seat is held for it.
    if (this.spectators.remove(peer)) this.broadcastLobby();
  }

  /** A guest's connection dropped: its seat waits for a reconnect, the watchdog ends it after the grace period. */
  protected onConnectionDropped(peer: PeerId): void {
    const seat = this.seatByPeer(peer);
    if (!seat) {
      // A spectator's connection dropped: it is removed right away (there is no seat to hold for it).
      if (this.spectators.remove(peer)) this.broadcastLobby();
      return;
    }
    if (!seat.connected) return; // a stale connection of a guest that already reattached
    seat.connected = false;
    this.broadcastLobby();
    this.peerEventsSub.next({ peer, state: 'interrupted' });
  }

  private seatByPeer(peer: PeerId): SeatState | undefined {
    return this.seatList.find((s) => s.peer === peer);
  }

  /** The seat a transport peer belongs to, or null (the host's own seat has no peer). */
  seatOfPeer(peer: PeerId): number | null {
    return this.seatByPeer(peer)?.seat ?? null;
  }

  private lobbyMessage(): LobbyMessage {
    return buildLobbyMessage(
      {
        mode: this.mode,
        format: this.format,
        run: this.opts.run,
        tournament: this.opts.tournament,
        minigame: this.opts.minigame
      },
      this.seatList,
      this.spectators.list()
    );
  }

  private broadcastLobby(): void {
    const msg = this.lobbyMessage();
    // Per viewer: a seat sees its own items, a spectator none — the foe's
    // held items must not leak through the lobby to another peer.
    for (const seat of this.seatList) {
      if (seat.peer) this.sendMsg(seat.peer, lobbyForViewer(msg, seat.seat));
    }
    for (const peer of this.spectators.peers()) {
      this.sendMsg(peer, lobbyForViewer(msg, null));
    }
    this.lobbySub.next(msg); // the host's own UI stays unfiltered
  }

  /**
   * The host's own team (validated locally before it enters the lobby). The
   * host has no ready toggle — pressing Start is its confirmation — so a valid
   * team makes its seat ready.
   */
  async setLocalTeam(team: TeamPokemon[]): Promise<string | null> {
    const res = await validateTeam(team, this.opts.legalMoves);
    if (!res.ok) return res.reason;
    const seat = this.seats.get(0)!;
    seat.team = res.team;
    seat.ready = true;
    this.broadcastLobby();
    return null;
  }

  setLocalReady(on: boolean): void {
    this.seats.get(0)!.ready = on;
    this.broadcastLobby();
  }

  // --- minigame mode (docs/minigames-concept.md, section 7; logic in session-minigames.ts) ---

  /** This seat picked its Pokémon in the lobby (cosmetic; the round keeps it). */
  setLocalMgPick(species: number): void {
    this.minigames.setLocalPick(species);
  }

  /** Start a minigame round (no teams needed; the host pressed "Start"). */
  startMinigame(): MinigameStartConfig {
    return this.minigames.start();
  }

  /** One simulated step: events plus the guest's full view (a frame per step). */
  sendMgFrame(frame: MgFrameMessage): void {
    this.minigames.frame(frame);
  }

  /** The round is over: the host's final ranking. */
  sendMgEnd(results: MinigameResult[]): void {
    this.minigames.end(results);
  }

  /** Start the battle: every seat needs a validated team and must be ready. Coop passes the NPC (and a run's leg). */
  start(extras: StartExtras = {}): EngineConfig {
    if (this.started) throw new Error('Die Session hat bereits begonnen.');
    if (isTeamMode(this.mode) && this.seatList.length !== TEAM_BATTLE_SEATS) {
      throw new Error(`2 gegen 2 braucht ${TEAM_BATTLE_SEATS} Spieler.`);
    }
    for (const seat of this.seatList) {
      if (!seat.team) throw new Error(`${seat.name} hat noch kein gültiges Team.`);
      if (!seat.ready) throw new Error(`${seat.name} ist noch nicht bereit.`);
    }
    this.started = true;
    this.extras = extras;
    return this.emitStart(this.startId(extras), this.seatList.map((s) => s.seat));
  }

  /**
   * Tournament: no battle starts yet (each player fights their NPC matches on
   * their own device), but the lobby is closed to new seats and reattach
   * catch-up is turned on.
   */
  begin(): void {
    if (this.started) throw new Error('Die Session hat bereits begonnen.');
    this.started = true;
  }

  /** Rematch: a second start with a fresh seed and field, once every seat confirmed (`extras`: the next coop-run fight). */
  restart(extras: StartExtras = this.extras): EngineConfig {
    if (!this.started) throw new Error('Die Session hat noch nicht begonnen.');
    this.rematchVotes.clear();
    this.extras = extras;
    return this.emitStart(this.startId(extras), this.seatList.map((s) => s.seat));
  }

  /** The battle id a start with these extras carries ('main', or the tournament match's "round:index"). */
  private startId(extras: StartExtras): string {
    return extras.tournament ? matchKey(extras.tournament.round, extras.tournament.index) : 'main';
  }  /**
   * Tournament PvP match: start the battle `id` ("round:index") between `seats`
   * only, and send the start just to their devices (the host's own battle page
   * takes it when it plays; two guests get a background battle on the host).
   * `sides` overrides which seat stands on which engine side (match slots a/b).
   */
  startBattle(
    id: string,
    seats: readonly number[],
    extras: StartExtras,
    sides?: ReadonlyMap<number, Side>
  ): EngineConfig {
    if (!this.started) throw new Error('Die Session hat noch nicht begonnen.');
    this.extras = extras;
    return this.emitStart(id, seats, sides);
  }

  private emitStart(id: string, seats: readonly number[], sides?: ReadonlyMap<number, Side>): EngineConfig {
    const config = this.buildConfig(seats, sides);
    const battle = this.ensureBattle(id, seats, config);
    // Each seat's device sees only its own side's teams whole (reveal-filter.ts);
    // the host keeps the full config for its own screen and the engine.
    for (const seat of seats) {
      const peer = this.seats.get(seat)?.peer;
      if (!peer) continue;
      const msg: StartMessage = { v: PROTOCOL_VERSION, t: 'start', battle: id, config: startConfigForSeat(config, seat) };
      this.sendMsg(peer, msg);
    }
    // Outside tournaments the spectators watch every start (the first battle, a
    // rematch, the next coop-run fight) — filtered for side 'spectator', so a
    // spectator never receives unrevealed items or unused moves of either side.
    if (id === 'main') {
      const specMsg: StartMessage = { v: PROTOCOL_VERSION, t: 'start', battle: id, config: startConfigForSeat(config, null) };
      for (const peer of this.spectators.peers()) this.sendMsg(peer, specMsg);
    }
    this.startSub.next(config);
    return config;
  }

  private buildConfig(seats: readonly number[], sides?: ReadonlyMap<number, Side>): EngineConfig {
    const inBattle = this.seatList.filter((s) => seats.includes(s.seat));
    return buildStartConfig({
      sessionId: this.sessionId,
      mode: this.mode,
      format: this.format,
      turnSeconds: this.turnSeconds,
      extras: this.extras,
      seats: inBattle.map((s) => ({ seat: s.seat, name: s.name, avatarId: s.avatarId, team: s.team! })),
      sides,
    });
  }

  private ensureBattle(id: string, seats: readonly number[], config: EngineConfig): HostBattle {
    let b = this.battles.get(id);
    if (b) {
      b.config = config;
      return b;
    }
    b = new HostBattle(id, seats, config, (peer, msg) => this.sendMsg(peer, msg));
    if (id === 'main') b.reattach$.subscribe((p) => this.reattachSub.next(p));
    this.battles.set(id, b);
    return b;
  }

  /** The battle with `id`, if it exists. */
  battle(id: string): HostBattle | undefined {
    return this.battles.get(id);
  }

  /** The 'main' battle (the only one outside tournaments), created on first use. */
  private mainBattle(): HostBattle {
    return this.ensureBattle('main', this.seatList.map((s) => s.seat), this.buildConfig(this.seatList.map((s) => s.seat)));
  }

  /** Reattach signal of one battle ('main' for the modes without parallel battles). */
  battleReattach$(id: string): Observable<PeerId> {
    if (id === 'main') return this.reattach$;
    return this.battles.get(id)?.reattach$ ?? EMPTY;
  }

  /** Set by the host's battle flow: the full BattleView for a reconnecting guest. */
  get snapshotProvider(): ((seq: number) => unknown) | null {
    return this.battles.get('main')?.snapshotProvider ?? null;
  }
  set snapshotProvider(p: ((seq: number) => unknown) | null) {
    this.mainBattle().snapshotProvider = p;
  }

  // --- battle-phase relay ------------------------------------------------------

  /** The battle with `id`; the 'main' battle is created on first use. */
  private battleFor(id: string): HostBattle | undefined {
    return this.battles.get(id) ?? (id === 'main' ? this.mainBattle() : undefined);
  }

  /** Append events to the battle's log and send them to its seats' devices (spectators watch the 'main' battle). */
  sendEvents(fromSeq: number, events: BattleEvent[], battleId = 'main'): void {
    const battle = this.battleFor(battleId);
    if (!battle) return;
    battle?.emitEvents(fromSeq, events, this.viewersOf(battle));
  }

  /** Ask the device in `seat` to decide something; a seat without a connected device is skipped. */
  sendRequest(seat: number, request: WireRequest, battleId = 'main'): void {
    const peer = this.seats.get(seat)?.peer;
    if (!peer) return;
    this.battleFor(battleId)?.sendRequest(peer, request);
  }

  sendSnapshot(peer: PeerId, view: unknown, battleId = 'main'): void {
    const battle = this.battleFor(battleId);
    if (battle) battle.sendSnapshot(this.viewerOf(peer, battle), view);
  }

  /** Tournament: broadcast the new state (and keep it for guests that join or reattach later). */
  setTournament(state: unknown): void {
    this.tournamentState = state;
    this.broadcastMsg({ v: PROTOCOL_VERSION, t: 'tournament', state });
  }

  /** A seat's validated team (the host's tournament rolls around the lobby teams). */
  teamOf(seat: number): TeamPokemon[] | null {
    return this.seats.get(seat)?.team ?? null;
  }

  sendRunState(run: unknown, carry: unknown): void {
    this.broadcastMsg({ v: PROTOCOL_VERSION, t: 'runState', run, carry });
  }
}


// Re-exported for consumers that build or inspect messages by hand.
export type { HostMessage, ClientMessage, RejectMessage, TeamRejectedMessage };

