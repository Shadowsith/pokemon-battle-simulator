import { EMPTY, Observable, Subject, Subscription, firstValueFrom, timeout } from 'rxjs';
import { BattleFormat, Side, SlotPos } from '../battle/battle-format';
import { background, randomOutdoorScene, timeOfDay } from '../battle/battle-background';
import {
  BattleEvent,
  CoopRunChoice,
  EngineConfig,
  MULTI_TEAM_SIZE,
  MultiplayerMode,
  SeatAssignment,
  isOneVsOneMode,
  WireAnswer,
  WireRequest,
  teamPreviewOf
} from '../battle/engine/events';
import { randomSeed } from '../battle/engine/rng';
import { TeamPokemon } from '../models/team.model';
import type { TournamentConfig } from '../models/tournament.model';
import {
  AckMessage,
  ClientMessage,
  CommandMessage,
  EventsMessage,
  HostMessage,
  LobbyMessage,
  LobbySeat,
  Message,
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
import { HostBattle } from './host-battle';
import { matchKey } from './tournament-run';
import { MultiplayerTransport, PeerEvent, PeerId, SessionInfo } from './transport';
import { validateTeam } from './team-validation';

/** The battle id of a start config: "round:index" for a tournament PvP match, else 'main'. */
export function battleIdOf(config: EngineConfig): string {
  return config.tournament ? matchKey(config.tournament.round, config.tournament.index) : 'main';
}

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
}

const DEFAULT_PING_MS = 2000;
const DEFAULT_GRACE_MS = 30000;
/** Guest: pause between two reconnect attempts. */
const DEFAULT_RETRY_MS = 2000;
/** Guest: how long a reconnect attempt waits for the host's welcome. */
const WELCOME_TIMEOUT_MS = 5000;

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
          if (now - lastPong > grace) this.declareLost(peer);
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
    // Tell the other side we are leaving, so it does not wait out the grace period.
    this.broadcastMsg({ v: PROTOCOL_VERSION, t: 'leave' });
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.subs.unsubscribe();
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

/** Where seat `seat` fights for a mode (1 vs 1: one owner per side, pos null). */
export function assignmentFor(mode: MultiplayerMode, seat: number, name: string, avatarId: string): SeatAssignment {
  if (isOneVsOneMode(mode)) {
    return { seat, side: seat === 0 ? 'player' : 'opponent', pos: null, name, avatarId, npc: false };
  }
  // Multi battles: seats 0/1 on the player side, 2/3 on the opponent side.
  const side: Side = seat < 2 ? 'player' : 'opponent';
  const pos = (seat % 2) as SlotPos;
  return { seat, side, pos, name, avatarId, npc: false };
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
  }

  get info(): SessionInfo {
    return {
      sessionId: this.sessionId,
      transport: 'lan',
      hostName: this.opts.name,
      mode: this.mode,
      format: this.format,
      maxSeats: this.maxSeats,
      advertisedAt: Date.now()
    };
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
      case 'tournamentFight':
      case 'tournamentReport': {
        const seat = this.seatByPeer(from);
        if (seat) this.tournamentSub.next({ seat: seat.seat, msg });
        break;
      }
      case 'command': {
        this.commandsSub.next(msg);
        const seat = this.seatByPeer(from);
        if (seat) this.seatCommandsSub.next({ seat: seat.seat, msg });
        break;
      }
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
    if (msg.protocol !== PROTOCOL_VERSION || msg.appVersion !== this.opts.appVersion) {
      reject('Bitte alle Apps aktualisieren.');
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
        seat: this.seats.size,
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

  /** A reattached guest's old connection: forget its watchdog entry, keep its last ack for the catch-up. */
  private movePeer(old: PeerId, next: PeerId): void {
    this.lastPong.delete(old);
    for (const b of this.battles.values()) b.moveAck(old, next);
  }

  /** A reconnecting guest gets, for every battle its seat plays, the view, the missed events and the open request again. */
  private sendCatchUp(peer: PeerId): void {
    const seat = this.seatByPeer(peer)?.seat;
    for (const battle of this.battles.values()) {
      if (seat === undefined || battle.seats.includes(seat)) battle.catchUp(peer);
    }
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
    if (!this.nextStart) {
      this.restart();
      return;
    }
    const next = this.nextStart();
    if (next) this.restart(next);
    else this.rematchVotes.clear(); // nothing follows (a finished coop run)
  }

  protected override onPeerLost(peer: PeerId): void {
    const seat = this.seatByPeer(peer);
    if (seat && seat.connected) {
      seat.connected = false;
      this.broadcastLobby();
    }
  }

  /** A guest's connection dropped: its seat waits for a reconnect, the watchdog ends it after the grace period. */
  protected onConnectionDropped(peer: PeerId): void {
    const seat = this.seatByPeer(peer);
    if (!seat?.connected) return; // a stale connection of a guest that already reattached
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
    const seats: LobbySeat[] = this.seatList.map((s) => ({
      seat: s.seat,
      peer: s.peer,
      name: s.name,
      avatarId: s.avatarId,
      teamPreview: s.team ? teamPreviewOf(s.team) : null,
      ready: s.ready,
      connected: s.connected
    }));
    return {
      v: PROTOCOL_VERSION,
      t: 'lobby',
      mode: this.mode,
      format: this.format,
      seats,
      ...(this.opts.run ? { run: this.opts.run } : {}),
      ...(this.opts.tournament ? { tournament: this.opts.tournament } : {})
    };
  }

  private broadcastLobby(): void {
    const msg = this.lobbyMessage();
    this.broadcastMsg(msg);
    this.lobbySub.next(msg); // the host's own UI reads the same stream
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

  /** Start the battle: every seat needs a validated team and must be ready. Coop passes the NPC (and a run's leg). */
  start(extras: StartExtras = {}): EngineConfig {
    if (this.started) throw new Error('Die Session hat bereits begonnen.');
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
  }

  /**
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
    const msg: StartMessage = { v: PROTOCOL_VERSION, t: 'start', battle: id, config };
    for (const peer of this.peersOf(seats)) this.sendMsg(peer, msg);
    this.startSub.next(config);
    return config;
  }

  private buildConfig(seats: readonly number[], sides?: ReadonlyMap<number, Side>): EngineConfig {
    const inBattle = this.seatList.filter((s) => seats.includes(s.seat));
    return {
      sessionId: this.sessionId,
      mode: this.mode,
      format: this.format,
      seed: randomSeed(),
      // The host rolls the field once, so both devices show the same background.
      background: this.extras.background ?? background(randomOutdoorScene(), timeOfDay(new Date())),
      ...(this.turnSeconds > 0 ? { turnSeconds: this.turnSeconds } : {}),
      seats: inBattle.map((s) => {
        const a = assignmentFor(this.mode, s.seat, s.name, s.avatarId);
        const side = sides?.get(s.seat);
        return side ? { ...a, side } : a;
      }),
      // Multi battles: each player brings their first three.
      teams: Object.fromEntries(
        inBattle.map((s) => [s.seat, isOneVsOneMode(this.mode) ? s.team! : s.team!.slice(0, MULTI_TEAM_SIZE)])
      ),
      ...(this.extras.npc ? { npc: this.extras.npc } : {}),
      ...(this.extras.run ? { run: this.extras.run } : {}),
      ...(this.extras.tournament ? { tournament: this.extras.tournament } : {}),
      // Items: every human seat gets the lobby's bag (both PvP players the same).
      ...(this.extras.items?.bag
        ? {
            items: {
              bags: Object.fromEntries(
                inBattle
                  .map((s) => assignmentFor(this.mode, s.seat, s.name, s.avatarId))
                  .filter((a) => !a.npc)
                  .map((a) => [a.seat, this.extras.items!.bag!])
              ),
              ...(this.extras.items.maxUsesPerBattle ? { maxUsesPerBattle: this.extras.items.maxUsesPerBattle } : {})
            }
          }
        : {})
    };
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

  private peersOf(seats: readonly number[]): PeerId[] {
    return seats.map((s) => this.seats.get(s)?.peer).filter((p): p is PeerId => !!p);
  }

  // --- battle-phase relay ------------------------------------------------------

  /** The battle with `id`; the 'main' battle is created on first use. */
  private battleFor(id: string): HostBattle | undefined {
    return this.battles.get(id) ?? (id === 'main' ? this.mainBattle() : undefined);
  }

  /** Append events to the battle's log and send them to its seats' devices. */
  sendEvents(fromSeq: number, events: BattleEvent[], battleId = 'main'): void {
    const battle = this.battleFor(battleId);
    battle?.emitEvents(fromSeq, events, this.peersOf(battle.seats));
  }

  /** Ask the device in `seat` to decide something; a seat without a connected device is skipped. */
  sendRequest(seat: number, request: WireRequest, battleId = 'main'): void {
    const peer = this.seats.get(seat)?.peer;
    if (!peer) return;
    this.battleFor(battleId)?.sendRequest(peer, request);
  }

  sendSnapshot(peer: PeerId, view: unknown, battleId = 'main'): void {
    this.battleFor(battleId)?.sendSnapshot(peer, view);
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

export class ClientSession extends MultiplayerSession {
  /** Assigned by the host's welcome message. */
  seat = -1;
  private peerId: PeerId | null = null;
  private welcomeSub = new Subject<WelcomeMessage>();
  private joinResolve: ((w: WelcomeMessage) => void) | null = null;
  private joinReject: ((e: Error) => void) | null = null;
  private reconnecting = false;
  /** Sent in every hello, so the host recognizes this device when it reconnects. */
  private readonly clientId = `cl-${Math.random().toString(36).slice(2, 10)}`;
  readonly joined$: Observable<WelcomeMessage>;
  private readonly tournamentSub = new Subject<unknown>();
  /** Tournament: each state the host sends (unchecked; the caller sanitizes it). */
  readonly tournament$: Observable<unknown> = this.tournamentSub.asObservable();

  constructor(opts: SessionOptions) {
    super({ ...opts, role: 'client' });
    this.joined$ = this.welcomeSub.asObservable();
  }

  protected hostPeerId(): PeerId | null {
    return this.peerId;
  }

  /** Connect to the target session and say hello; resolves on welcome, rejects on reject/timeout. */
  async join(): Promise<WelcomeMessage> {
    const target = this.opts.target;
    if (!target) throw new Error('Kein Ziel-Session angegeben.');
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
      clientId: this.clientId
    });
  }

  /** The connection to the host dropped: show it as interrupted and reconnect. */
  protected onConnectionDropped(peer: PeerId): void {
    if (peer !== this.peerId || this.seat < 0 || this.reconnecting || this.isLost(peer)) return;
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
          return;
        } catch {
          // host not reachable yet, or no welcome: try again
        }
        await new Promise((r) => setTimeout(r, retry));
      }
    } finally {
      this.reconnecting = false;
    }
  }

  protected dispatch(msg: Message, _from: PeerId): void {
    switch (msg.t) {
      case 'welcome':
        this.seat = msg.seat;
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

  sendAnswer(requestId: string, answer: WireAnswer, battle?: string): void {
    this.sendMsg(this.hostPeerId()!, {
      v: PROTOCOL_VERSION,
      t: 'command',
      ...(battle ? { battle } : {}),
      requestId,
      answer
    });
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
}

// Re-exported for consumers that build or inspect messages by hand.
export type { HostMessage, ClientMessage, RejectMessage, TeamRejectedMessage };
