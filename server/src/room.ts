/**
 * One room (plan online-server.md, D5 / W2-B): a headless, non-playing
 * `HostSession` on a {@link RoomTransport}. Seat 0 stays with the server
 * itself — `HostSession` always owns it — so the humans are guests on
 * seats 1 and 2 (2 vs 2: seats 1–4, guests 1+2 against 3+4); the room starts the battle with `begin()` + `startBattle`
 * (explicit seats), which never involves seat 0's team or ready flag.
 * `resumeToken` reattach maps onto the session's `clientId` reattach: the
 * room synthesizes the `hello` from the connection's profile plus the seat's
 * stored `clientId`. Engine exceptions are caught, logged as
 * `[ERROR] [Room.<method>]` and end only this room.
 */

import { timingSafeEqual } from 'node:crypto';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { BattleFormat, Side } from '../../src/app/core/battle/battle-format';
import {
  MULTI_TEAM_SIZE,
  type EngineConfig,
  type NpcTrainer,
  type WireRequest,
} from '../../src/app/core/battle/engine/events';
import { onlineRoomSeats, type OnlineMode } from '../../src/app/core/multiplayer/protocol-online';
import { HostSession, type SeatState } from '../../src/app/core/multiplayer/session';
import type { StartExtras } from '../../src/app/core/multiplayer/coop-run';
import { validateTeam } from '../../src/app/core/multiplayer/team-validation';
import type { DexSource } from '../../src/app/core/multiplayer/dex-source';
import type { BattleEvent } from '../../src/app/core/battle/engine/events';
import { DamageCalcService } from '../../src/app/core/services/damage-calc.service';
import { StatusService } from '../../src/app/core/services/status.service';
import { StatChangeService } from '../../src/app/core/services/stat-change.service';
import type {
  Connection,
  RoomHandle,
  RoomSeatSummary,
  RoomSummary,
  RoomVisibility,
  InboundMessage,
} from './contracts';
import { ServerLogger } from './logger';
import { generateResumeToken } from './room-code';
import { RoomTransport } from './room-transport';
import type { RoomClock } from './room/clock';
import { SystemClock } from './room/clock';
import type { HeadlessBattle } from './room/headless-battle';
import { PvpBattle } from './room/headless-battle';
import { CoopBattle } from './room/coop-battle';
import { TeamBattle } from './room/team-battle';

/** Name and sprite of the room's unoccupied seat 0 (shown in the lobby list). */
const SERVER_SEAT_NAME = 'Server';
const SERVER_SEAT_AVATAR = 'red';

/** Cleanup limits of one room, from the server config. */
export interface RoomLimits {
  readonly idleRoomMs: number;
  readonly finishedRoomMs: number;
  /** Global cap on live rooms (enforced by the room manager). */
  readonly maxRooms: number;
}

/** The engine services a battle needs (plan D1: instantiated with `new`). */
export interface RoomBattleDeps {
  calc: DamageCalcService;
  status: StatusService;
  statChange: StatChangeService;
}

/** Room lifecycle callbacks into the `RoomManager` (lobby events, cleanup). */
export interface RoomCallbacks {
  /** A seat / status changed; the lobby re-lists the room. */
  changed(room: RoomSummary): void;
  /** The room is gone (closed, cleaned up); the lobby drops it. */
  closed(code: string): void;
}

export interface RoomOptions {
  readonly code: string;
  /** Online mode: `pvp-1v1`, `pvp-2v2` or `coop`. */
  readonly mode: OnlineMode;
  readonly format: BattleFormat;
  readonly visibility: RoomVisibility;
  /** The connection that created the room (seat 1). */
  readonly owner: Connection;
  /** The client app version the room accepts (the gateway checked the protocol). */
  readonly appVersion: string;
  /** Learnset source for `validateTeam(strict)`. */
  readonly dex: DexSource;
  readonly limits: RoomLimits;
  /**
   * Teams handed over by matchmaking (validated at `queueJoin`, player `a` is
   * the room owner / first guest seat); `startMatch` applies them so the
   * battle auto-starts after the `matchFound` countdown.
   */
  readonly teams?: { a: unknown; b: unknown };
  /** Injected clock so specs run cleanup with `node:test` fake timers. */
  readonly clock?: RoomClock;
  /** Engine services; defaults to fresh instances. */
  readonly deps?: RoomBattleDeps;
  /** The server logger; defaults to `ServerLogger.for(Room)`. */
  readonly log?: ServerLogger;
  /** NPC roll for coop battles (the room calls it with the party size). */
  readonly npc?: (size: number) => NpcTrainer;
  readonly callbacks: RoomCallbacks;
}

type RoomPhase = 'lobby' | 'battle' | 'finished' | 'closed';

export class Room implements RoomHandle {
  readonly code: string;
  readonly mode: OnlineMode;
  readonly format: BattleFormat;
  readonly visibility: RoomVisibility;
  readonly owner: Connection;

  private readonly opts: RoomOptions;
  /** Guest seats of this room: four in 2 vs 2, else two. */
  private readonly capacity: number;
  private readonly log: ServerLogger;
  private readonly clock: RoomClock;
  private readonly transport: RoomTransport;
  private readonly session: HostSession;
  private readonly tokens = new Map<number, string>();
  private readonly conns = new Map<string, { conn: Connection; seat: number }>();
  private readonly rematchVotes = new Set<number>();
  /** Per seat: the strict team validation still running (a `ready` waits for it). */
  private readonly pendingTeams = new Map<number, Promise<void>>();
  /** The server-rolled NPC of a coop room, fixed at creation (`matchFound.npc`). */
  private readonly rolledNpc: NpcTrainer | null;
  private battle: HeadlessBattle | null = null;
  private phase: RoomPhase = 'lobby';
  private sessionStarted = false;
  private everFull = false;
  private idleTimer: unknown = null;
  private finishedTimer: unknown = null;

  constructor(opts: RoomOptions) {
    this.opts = opts;
    this.code = opts.code;
    this.mode = opts.mode;
    this.format = opts.format;
    this.visibility = opts.visibility;
    this.owner = opts.owner;
    this.capacity = onlineRoomSeats(opts.mode);
    this.log = opts.log ?? ServerLogger.for('Room');
    this.clock = opts.clock ?? new SystemClock();
    this.rolledNpc = opts.mode === 'coop' ? (opts.npc ?? defaultNpcRoll)(2 * MULTI_TEAM_SIZE) : null;
    this.transport = new RoomTransport({ resolveResumeToken: (seat) => this.tokenFor(seat) });
    this.session = new HostSession({
      transport: this.transport,
      role: 'host',
      name: SERVER_SEAT_NAME,
      avatarId: SERVER_SEAT_AVATAR,
      appVersion: opts.appVersion,
      sessionId: opts.code,
      mode: opts.mode,
      format: opts.format,
      // Seat 0 is the server's own; the humans sit on 1 and 2 (2 vs 2: 1–4).
      maxSeats: this.capacity + 1,
      legalMoves: (speciesId) => Promise.resolve([...opts.dex.learnset(speciesId)]),
    });
    this.wireSession();
  }

  /** Advertises (registers) the session and starts the keepalive. */
  async open(): Promise<void> {
    await this.session.open();
    this.scheduleIdle();
  }

  /** The server-rolled NPC trainer of a coop room (for `matchFound.npc`). */
  get npcTrainer(): NpcTrainer | undefined {
    return this.rolledNpc ?? undefined;
  }

  // --- RoomHandle -------------------------------------------------------------

  summary(): RoomSummary {
    const guests = this.guestSeats();
    const seats: RoomSeatSummary[] = guests.map((s) => ({
      // Per-connection lobby id (the transport peer id), never the public
      // clientId (REVIEW-OS-A-security #2).
      // The transport peer id is `w-<connection id>`; the lobby lists players
      // by the bare connection id, so the room reports that one.
      playerId: s.peer !== null ? connIdOfPeer(s.peer) : `seat-${s.seat}`,
      name: s.name,
      avatarId: s.avatarId,
      connected: s.connected,
    }));
    return {
      code: this.code,
      mode: this.mode,
      format: this.format,
      visibility: this.visibility,
      status: this.phase === 'lobby' ? 'open' : this.phase === 'battle' ? 'running' : 'finished',
      seatsTaken: seats.length,
      seatsTotal: this.capacity,
      seats,
    };
  }

  /** True once the connection sits in this room (a seat of its own). */
  has(conn: Connection): boolean {
    return this.conns.has(conn.id);
  }

  /**
   * Seat a connection. Without a token it takes the next free guest seat; with
   * a valid `resumeToken` it reattaches the seat the token belongs to (the
   * session's `clientId` reattach); an invalid token is answered with
   * `roomError notFound` without leaking which seats exist.
   *
   * Seat identity is the `resumeToken` only (REVIEW-OS-W2-security C1/M1): a
   * tokenless join never presents the client-supplied `clientId` (it is public
   * — lobby lists, `matchFound` — and the session would reattach a *connected*
   * seat by it), and a tokenless join whose name+avatar would match a
   * *disconnected* seat is refused, so the session's name+avatar fallback can
   * never re-admit anyone without the token.
   */
  attach(conn: Connection, resumeToken?: string): boolean {
    if (this.phase === 'closed') return false;
    if (this.conns.has(conn.id)) return true; // already seated here
    // The connection only joins the room's transport once it is admitted: a
    // rejected joiner must not receive the room's broadcasts (pings, lobby,
    // battle events of a running room).
    if (resumeToken !== undefined) {
      const seat = this.seatByToken(resumeToken);
      if (seat === undefined) {
        this.log.warn('attach', 'reattach with unknown token rejected');
        conn.send({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'notFound' });
        return false;
      }
      // The token is the seat's secret: whoever presents it owns the seat. A
      // connection still holding the seat is a stale one (a dropped socket
      // the heartbeat has not noticed yet), so it is released instead of
      // refusing the reconnect until the server notices the drop.
      const occupant = [...this.conns.values()].find((e) => e.seat === seat.seat && e.conn.id !== conn.id);
      if (occupant) {
        this.log.info('attach', 'reattach takes the seat over from a stale connection', { seat: seat.seat });
        this.detach(occupant.conn);
      }
      this.pushHello(conn, seat.clientId ?? conn.id);
    } else {
      if (this.sessionStarted) {
        conn.send({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'started' });
        return false;
      }
      // Checked before the full check: a tokenless join whose name+avatar
      // would match a *disconnected* seat is refused as `notFound` (it must
      // not leak that the seat exists, and must not re-admit without the
      // token) — even when the room is also full.
      const nameAvatarMatch = this.session.seatList.find(
        (s) => s.seat > 0 && !s.connected && s.name === conn.profile.name && s.avatarId === conn.profile.avatarId,
      );
      if (nameAvatarMatch !== undefined) {
        this.log.warn('attach', 'tokenless join matching a disconnected seat rejected');
        conn.send({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'notFound' });
        return false;
      }
      if (this.guestSeats().length >= this.capacity) {
        conn.send({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'full' });
        return false;
      }
      this.pushHello(conn, conn.id);
    }
    const peer = this.transport.peerOf(conn);
    const seat = peer === undefined ? null : this.session.seatOfPeer(peer);
    if (seat === null) {
      // The session rejected the hello itself: stop routing room traffic to it.
      this.transport.detach(conn);
      return false;
    }
    this.conns.set(conn.id, { conn, seat });
    this.log.info('attach', 'player seated', { seat, code: this.code });
    if (this.guestSeats().length >= this.capacity) this.everFull = true;
    this.scheduleIdle();
    this.changed();
    return true;
  }

  /**
   * A graceful leave (the player left the room, the socket stays open for the
   * lobby): the session learns it at once — a waiting room frees the seat, a
   * running battle handles the seat as lost (forfeit / NPC per the drop
   * rules) without waiting out the reconnect grace.
   */
  leave(conn: Connection): void {
    const entry = this.conns.get(conn.id);
    if (!entry) return;
    this.forward(entry.seat, { v: PROTOCOL_VERSION, t: 'leave' });
    this.detach(conn);
  }

  /** The connection left (the gateway closed it); its seat waits out its grace. */
  detach(conn: Connection): void {
    if (!this.conns.has(conn.id)) return;
    this.conns.delete(conn.id);
    this.transport.detach(conn);
    this.log.info('detach', 'player detached', { code: this.code });
    this.scheduleIdle();
    this.changed();
  }

  /** One validated inbound message from an attached connection. */
  handle(conn: Connection, msg: InboundMessage): void {
    if (this.phase === 'closed') return;
    const entry = this.conns.get(conn.id);
    if (!entry) return; // not seated here: the gateway routes elsewhere
    try {
      switch (msg.t) {
        // Team validation is the room's job (strict); the session re-checks leniently.
        case 'setTeam':
          void this.onSetTeam(conn, msg);
          return;
        case 'rematch':
          if (msg.on) this.rematchVotes.add(entry.seat);
          else this.rematchVotes.delete(entry.seat);
          this.forward(entry.seat, msg);
          this.maybeRematch();
          return;
        case 'ready': {
          // A `ready` right behind a `setTeam` waits for that team's
          // validation; otherwise storing the team would unready the seat
          // again and the battle would never start.
          const pending = this.pendingTeams.get(entry.seat);
          const apply = () => {
            if (this.phase === 'closed' || this.conns.get(conn.id)?.seat !== entry.seat) return;
            this.forward(entry.seat, msg);
            this.maybeStart();
          };
          if (pending) void pending.then(apply).catch((err) => this.failRoom('ready', err));
          else apply();
          return;
        }
        // A graceful `leave` is a drop with grace (REPORT-OS-W3-B open issue):
        // detach the connection, so the session's grace watchdog runs and a
        // running battle forfeits / NPCs the seat per the existing drop rules.
        // The manager frees the connection's room + one-open-room slot.
        case 'leave':
          this.leave(conn);
          return;
        // Session traffic the host relays as-is.
        case 'command':
        case 'ack':
        case 'pong':
        case 'toLobby':
          this.forward(entry.seat, msg);
          return;
        // Everything else (hello, lobby, queue, room management, tournament,
        // minigames) is owned by the gateway / lobby / matchmaking, not the room.
        default:
          return;
      }
    } catch (err) {
      this.failRoom('handle', err);
    }
  }

  /** Close the room: every attached connection is notified and released. */
  close(reason: string): void {
    if (this.phase === 'closed') return;
    this.log.info('close', 'room closed', { code: this.code, reason });
    this.phase = 'closed';
    this.cancelIdle();
    this.cancelFinished();
    this.disposeBattle();
    for (const { conn } of this.conns.values()) {
      conn.send({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'notFound' });
    }
    this.conns.clear();
    void this.session.close(); // broadcasts `leave`, completes the transport
    this.opts.callbacks.closed(this.code);
  }

  /** Shutdown broadcast before the process goes away (SIGTERM). */
  notifyShutdown(): void {
    for (const { conn } of this.conns.values()) {
      conn.send({ v: PROTOCOL_VERSION, t: 'serverShutdown' });
    }
  }

  // --- seating ----------------------------------------------------------------

  /** The seat's reattach token, generated on the first welcome and kept. */
  private tokenFor(seat: number): string {
    let token = this.tokens.get(seat);
    if (!token) {
      token = generateResumeToken();
      this.tokens.set(seat, token);
    }
    return token;
  }

  /**
   * Constant-time token compare (REVIEW-OS-W2-security m4):
   * `crypto.timingSafeEqual` on equal-length buffers, so the comparison time
   * does not depend on how many bytes match.
   */
  private seatByToken(token: string): SeatState | undefined {
    const presented = Buffer.from(token, 'utf8');
    for (const [seat, known] of this.tokens) {
      const knownBuf = Buffer.from(known, 'utf8');
      if (knownBuf.length === presented.length && timingSafeEqual(knownBuf, presented)) {
        return this.session.seatList.find((s) => s.seat === seat);
      }
    }
    return undefined;
  }

  /** The guest seats (seat 0 belongs to the server). */
  private guestSeats(): SeatState[] {
    return this.session.seatList.filter((s) => s.seat > 0);
  }

  private connectedGuests(): number {
    return this.guestSeats().filter((s) => s.connected).length;
  }

  /**
   * The seat a connection takes, as the `hello` the session expects. A
   * reattach presents the seat's stored `clientId`, so the session hands the
   * seat back; a fresh join presents the server-side connection id, never the
   * client-supplied one (seat identity is the resumeToken only).
   */
  private pushHello(conn: Connection, clientId: string | undefined): void {
    const peer = this.transport.attach(conn);
    this.transport.pushInbound(peer, {
      v: PROTOCOL_VERSION,
      t: 'hello',
      protocol: PROTOCOL_VERSION,
      appVersion: this.opts.appVersion,
      name: conn.profile.name,
      avatarId: conn.profile.avatarId,
      ...(clientId ? { clientId } : {}),
    });
  }

  private forward(seat: number, msg: InboundMessage): void {
    const peer = this.session.seatList.find((s) => s.seat === seat)?.peer;
    if (peer) this.transport.pushInbound(peer, msg);
  }

  private wireSession(): void {
    // rxjs rethrows a throwing subscriber outside the sender's stack
    // (errorContext), so every handler guards itself: an engine or session
    // error must end this room, never the process.
    const guard = (method: string, fn: () => void) => {
      try {
        fn();
      } catch (err) {
        this.failRoom(method, err);
      }
    };
    this.session.start$.subscribe((config) => guard('onStart', () => this.onStart(config)));
    this.session.seatCommands$.subscribe(({ seat, msg }) =>
      guard('seatCommands', () => this.battle?.answer(seat, msg.requestId, msg.answer)),
    );
    this.session.battleReattach$('main').subscribe((peer) =>
      guard('battleReattach', () => {
        const seat = this.session.seatOfPeer(peer);
        if (seat !== null) this.battle?.resendPending(seat);
      }),
    );
    this.session.lobbyReturn$.subscribe(() =>
      guard('lobbyReturn', () => {
        this.phase = 'lobby';
        this.sessionStarted = false;
        this.rematchVotes.clear();
        this.scheduleIdle();
        this.changed();
      }),
    );
    this.session.peerEvents$.subscribe((ev) =>
      guard('peerEvents', () => {
        if (ev.state === 'lost') this.onSeatLost(ev.peer);
        else this.scheduleIdle();
      }),
    );
  }

  // --- teams and start ----------------------------------------------------------

  private onSetTeam(conn: Connection, msg: Extract<InboundMessage, { t: 'setTeam' }>): Promise<void> {
    const entry = this.conns.get(conn.id);
    if (!entry) return Promise.resolve();
    const seat = entry.seat;
    // Teams of one seat are applied in arrival order, and a `ready` sent
    // behind them waits (see `handle`).
    const previous = this.pendingTeams.get(seat) ?? Promise.resolve();
    const run = previous.then(() => this.applyTeam(conn, seat, msg.team));
    this.pendingTeams.set(seat, run);
    void run.finally(() => {
      if (this.pendingTeams.get(seat) === run) this.pendingTeams.delete(seat);
    });
    return run;
  }

  /** Validates one team strictly and stores it on the seat (synchronously, see `assignTeam`). */
  private async applyTeam(conn: Connection, seat: number, raw: unknown): Promise<void> {
    try {
      const res = await validateTeam(raw, { strict: true, dex: this.opts.dex });
      if (this.phase === 'closed' || this.conns.get(conn.id)?.seat !== seat) return;
      if (!res.ok) {
        conn.send({ v: PROTOCOL_VERSION, t: 'teamRejected', reason: res.reason });
        this.log.info('onSetTeam', 'team rejected', { seat });
        return;
      }
      this.session.assignTeam(seat, res.team);
      this.maybeStart();
    } catch (err) {
      this.failRoom('onSetTeam', err);
    }
  }

  /** Every guest seat validated a team and readied up: start the battle. */
  private maybeStart(): void {
    if (this.phase !== 'lobby' || this.sessionStarted) return;
    const guests = this.guestSeats();
    if (guests.length < this.capacity) return;
    if (!guests.every((s) => s.connected && s.team && s.ready)) return;
    this.startBattle();
  }

  /**
   * Matchmaking handoff (REVIEW-OS-W2-code M3): the teams validated at
   * `queueJoin` travel with the private match; after the `matchFound`
   * countdown the battle starts without the clients resending anything.
   */
  startMatch(): void {
    if (this.phase !== 'lobby' || this.sessionStarted) return;
    const teams = this.opts.teams;
    if (!teams) return;
    const guests = this.guestSeats().sort((a, b) => a.seat - b.seat);
    const handed = [teams.a, teams.b];
    for (let i = 0; i < guests.length; i++) {
      void this.applyHandedTeam(guests[i]!, handed[i]);
    }
  }

  /**
   * Re-validates one handed-over team strictly, then stores team + ready on the
   * seat directly. Forwarding `setTeam` through the session would race: the
   * session stores it asynchronously and un-readies the seat on a new team, so
   * a `ready` sent in the same burst would be cleared again and the battle
   * would never start.
   */
  private async applyHandedTeam(seat: SeatState, raw: unknown): Promise<void> {
    try {
      const res = await validateTeam(raw, { strict: true, dex: this.opts.dex });
      if (!res.ok) {
        this.failRoom('startMatch', new Error(`handed-over team rejected: ${res.reason}`));
        return;
      }
      seat.team = res.team;
      seat.ready = true;
      this.maybeStart();
    } catch (err) {
      this.failRoom('startMatch', err);
    }
  }

  private startBattle(): void {
    try {
      if (!this.sessionStarted) {
        this.session.begin(); // closes the lobby without seat-0 team checks
        this.sessionStarted = true;
      }
      const seats = this.guestSeats().map((s) => s.seat);
      let extras: StartExtras = {};
      let sides: ReadonlyMap<number, Side> | undefined;
      if (this.mode === 'coop') {
        if (!this.rolledNpc) {
          this.failRoom('startBattle', new Error('coop battle without NPC'));
          return;
        }
        extras = { npc: this.rolledNpc };
        // The seat assignment spreads seats over both sides in multi battles;
        // coop needs both humans on the player side (the NPC is the opponent).
        sides = new Map(seats.map((seat) => [seat, 'player']));
      } else {
        // PvP: the 1 vs 1 seat assignment puts seat 0 (the server, no guest)
        // on the player side and every other seat on the opponent side, so
        // both guests would see themselves as 'opponent' and the one the
        // engine runs on the player side would watch the battle mirrored —
        // its foe's Pokémon in front of it. Name each guest's side explicitly,
        // the same order the headless battle uses (see onStart).
        const [first, second] = [...seats].sort((a, b) => a - b);
        sides = new Map<number, Side>([
          [first, 'player'],
          [second, 'opponent'],
        ]);
      }
      this.cancelIdle();
      this.phase = 'battle';
      this.session.startBattle('main', seats, extras, sides);
      this.log.info('startBattle', 'battle started', { code: this.code, seats });
      this.changed();
    } catch (err) {
      this.failRoom('startBattle', err);
    }
  }

  /** The session emitted a start: run the headless battle for the room's mode. */
  private onStart(config: EngineConfig): void {
    const battle = this.session.battle('main');
    if (!battle) return;
    const deps = this.opts.deps ?? defaultBattleDeps();
    const emit = (fromSeq: number, events: BattleEvent[]) =>
      this.session.sendEvents(fromSeq, events, 'main');
    const sendRequest = (seat: number, request: WireRequest) =>
      this.session.sendRequest(seat, request, 'main');
    if (this.mode === 'pvp-2v2') {
      // The seat assignment (rank order) puts guests 1+2 against 3+4.
      this.battle = new TeamBattle(battle, config, deps, emit, sendRequest, () => this.onBattleEnd());
    } else if (this.mode === 'coop' && config.npc) {
      this.battle = new CoopBattle(battle, config, config.npc, deps, emit, sendRequest, () =>
        this.onBattleEnd(),
      );
    } else if (this.mode === 'coop') {
      this.failRoom('onStart', new Error('coop battle without NPC'));
      return;
    } else {
      // The engine sides follow the start config (startBattle names them), so
      // every guest's view and the requests it gets name the same side.
      const seatOn = (side: Side) => config.seats.find((s) => s.side === side)?.seat;
      const playerSeat = seatOn('player');
      const opponentSeat = seatOn('opponent');
      if (playerSeat === undefined || opponentSeat === undefined) {
        this.failRoom('onStart', new Error('PvP battle without a seat on each side'));
        return;
      }
      this.battle = new PvpBattle(battle, playerSeat, opponentSeat, deps, emit, sendRequest, () =>
        this.onBattleEnd(),
      );
    }
    void this.battle.ended.catch((err) => this.failRoom('onStart', err));
  }

  private onBattleEnd(): void {
    if (this.phase === 'closed') return;
    this.log.info('onBattleEnd', 'battle finished', { code: this.code });
    this.phase = 'finished';
    this.disposeBattle();
    this.finishedTimer = this.clock.schedule(this.opts.limits.finishedRoomMs, () => {
      try {
        this.close('finished');
      } catch (err) {
        this.failRoom('finishedTimer', err);
      }
    });
    this.changed();
  }

  /** Every guest confirmed a rematch: a fresh battle, as in the LAN lobby. */
  private maybeRematch(): void {
    if (this.phase !== 'finished') return;
    const guests = this.guestSeats().map((s) => s.seat);
    if (!guests.every((seat) => this.rematchVotes.has(seat))) return;
    this.rematchVotes.clear();
    this.cancelFinished();
    this.startBattle();
  }

  private onSeatLost(peer: string): void {
    const seat = this.session.seatOfPeer(peer);
    if (seat === null || seat === 0) return;
    this.log.info('onSeatLost', 'seat lost', { seat });
    if (this.phase === 'lobby' && !this.sessionStarted) {
      this.releaseSeat(seat);
      return;
    }
    if (this.battle && this.phase === 'battle') this.battle.seatLost(seat);
    // A room that once was full re-arms its idle timer when it empties again.
    if (this.everFull) this.scheduleIdle();
    this.changed();
  }

  /**
   * A waiting room frees a lost seat (left, or dropped past the grace): the
   * room no longer shows as full, the next player can take the seat, and the
   * old resume token is void. An emptied room closes.
   */
  private releaseSeat(seat: number): void {
    for (const [connId, entry] of this.conns) {
      if (entry.seat === seat) {
        this.conns.delete(connId);
        this.transport.detach(entry.conn);
      }
    }
    this.session.releaseSeat(seat);
    this.tokens.delete(seat);
    this.rematchVotes.delete(seat);
    this.pendingTeams.delete(seat);
    if (this.guestSeats().length === 0) {
      this.close('empty');
      return;
    }
    this.scheduleIdle();
    this.changed();
  }

  // --- cleanup ----------------------------------------------------------------

  /** Waiting rooms that are not full close after `idleRoomMs`. */
  private scheduleIdle(): void {
    this.cancelIdle();
    if (this.phase !== 'lobby' || this.connectedGuests() >= this.capacity) return;
    // Scheduler callbacks run guarded (REVIEW-OS-W2-security n2): a throw must
    // end this room, never the process.
    this.idleTimer = this.clock.schedule(this.opts.limits.idleRoomMs, () => {
      try {
        this.log.info('scheduleIdle', 'idle room closed', { code: this.code });
        this.close('idle');
      } catch (err) {
        this.failRoom('scheduleIdle', err);
      }
    });
  }

  private cancelIdle(): void {
    if (this.idleTimer !== null) {
      this.clock.cancel(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private cancelFinished(): void {
    if (this.finishedTimer !== null) {
      this.clock.cancel(this.finishedTimer);
      this.finishedTimer = null;
    }
  }

  private disposeBattle(): void {
    this.battle?.dispose();
    this.battle = null;
  }

  /** An engine / session error ends only this room; the process keeps running. */
  private failRoom(method: string, err: unknown): void {
    this.log.error(method, 'room ended by error', { err });
    this.close('error');
  }

  private changed(): void {
    if (this.phase !== 'closed') this.opts.callbacks.changed(this.summary());
  }
}

/** The connection id behind a room transport peer id (`w-<connection id>`). */
function connIdOfPeer(peer: string): string {
  return peer.startsWith('w-') ? peer.slice(2) : peer;
}

/** Fresh engine services (plan D1: `@Injectable` classes with `new`). */
export function defaultBattleDeps(): RoomBattleDeps {
  return { calc: new DamageCalcService(), status: new StatusService(), statChange: new StatChangeService() };
}

/** NPC roll without an injected roller: fails loudly (coop needs a team). */
function defaultNpcRoll(): NpcTrainer {
  throw new Error('Kein NPC-Team-Generator konfiguriert.');
}
