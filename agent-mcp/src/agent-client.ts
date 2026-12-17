/**
 * One agent = one ordinary player on the online server. Wires the app's own
 * `ServerTransport` (WebSocket, hello, lobby, queue, rooms, reconnect with
 * the resume token) and a `ClientSession` per room exactly like
 * `OnlineSessionService` does in the app, and keeps the state an agent
 * reads: lobby lists, search status, the room's seats and the battle
 * ({@link BattleTracker}).
 */

import { Subscription } from 'rxjs';
import { WebSocket as NodeWebSocket, type ClientOptions } from 'ws';
import { HttpsProxyAgent } from 'https-proxy-agent';
import type { BattleFormat } from '../../src/app/core/battle/battle-format';
import type { BattleView } from '../../src/app/core/battle/engine/events';
import type { ClientSession } from '../../src/app/core/multiplayer/client-session';
import type { LobbyMessage } from '../../src/app/core/multiplayer/protocol';
import type {
  LobbyPlayer,
  LobbyRoom,
  OnlineHostMessage,
  OnlineMode,
} from '../../src/app/core/multiplayer/protocol-online';
import { MemoryTokenStorage, ResumeTokenStore } from '../../src/app/core/multiplayer/resume-token-store';
import { ServerTransport, ServerTransportView } from '../../src/app/core/multiplayer/server-transport';
import type { Language } from '../../src/app/core/models/language.model';
import type { TeamPokemon } from '../../src/app/core/models/team.model';
import { type AgentChoice, BattleTracker } from './battle-tracker';
import { LogText } from './log-text';
import type { TeamBuilder } from './team-builder';

/** The app version rooms accept (the app's APP_VERSION). */
export const APP_VERSION = '0.0.0';

export interface AgentClientOptions {
  /** WebSocket URL of the game server, e.g. `wss://clash.devmay.de`. */
  readonly serverUrl: string;
  /** Origin header (the server checks `ALLOWED_ORIGINS`); default: the server's https origin. */
  readonly origin?: string;
  readonly name: string;
  readonly avatarId?: string;
  /**
   * The model that plays, e.g. "Claude Opus 4.5". Mandatory: the server lists
   * the agent as AI player with " (AI)" in its name and this label as badge.
   */
  readonly model: string;
  /** Language of log lines and names for the agent (default English). */
  readonly lang?: Language;
  readonly teams: TeamBuilder;
}

/** Where the agent stands right now. */
export type AgentPhase = 'offline' | 'lobby' | 'searching' | 'room' | 'battle' | 'finished';

export class AgentClient {
  private readonly transport: ServerTransport;
  private readonly view: ServerTransportView;
  private readonly text: LogText;
  private readonly subs = new Subscription();
  private roomSubs = new Subscription();
  private session: ClientSession | null = null;
  private roomCode: string | null = null;
  private seat = -1;
  private roomLobby: LobbyMessage | null = null;
  private tracker: BattleTracker | null = null;
  private team: TeamPokemon[] | null = null;
  private searching: { mode: OnlineMode; format: BattleFormat; since: number } | null = null;
  private readonly players = new Map<string, LobbyPlayer>();
  private readonly rooms = new Map<string, LobbyRoom>();
  private queueCounts: Record<string, number> = {};
  private rev = -1;
  private readonly notices: string[] = [];
  private connection: 'offline' | 'connecting' | 'online' | 'reconnecting' | 'outdated' = 'offline';

  constructor(private readonly opts: AgentClientOptions) {
    this.text = new LogText(opts.lang ?? 'en');
    const origin = opts.origin ?? opts.serverUrl.replace(/^ws(s?):/, 'http$1:').replace(/\/+$/, '');
    const proxy = process.env['HTTPS_PROXY'] ?? process.env['https_proxy'];
    const wsOptions: ClientOptions = {
      headers: { Origin: origin },
      ...(proxy && opts.serverUrl.startsWith('wss:') ? { agent: new HttpsProxyAgent(proxy) } : {}),
    };
    this.transport = new ServerTransport({
      url: opts.serverUrl,
      wireFormat: 'msgpack',
      appVersion: APP_VERSION,
      name: opts.name,
      avatarId: opts.avatarId ?? 'red',
      aiModel: opts.model,
      tokens: new ResumeTokenStore(new MemoryTokenStorage()),
      // `ws` speaks the browser WebSocket API the transport expects, plus an
      // Origin header and proxy support that Node's global WebSocket lacks.
      openSocket: (url) => new NodeWebSocket(url, wsOptions) as unknown as WebSocket,
      onState: (state) => (this.connection = state),
      onReconnected: () => this.enterLobby(),
    });
    this.view = new ServerTransportView(this.transport);
    this.subs.add(this.transport.online$.subscribe((msg) => this.onOnline(msg)));
  }

  // --- connection and lobby ------------------------------------------------------

  async connect(): Promise<void> {
    await this.transport.open();
    this.enterLobby();
  }

  async close(): Promise<void> {
    await this.leaveRoom();
    this.subs.unsubscribe();
    await this.transport.close();
  }

  setProfile(name: string, avatarId: string): void {
    this.transport.updateProfile(name, avatarId);
  }

  /** The lobby lists as the server last sent them. */
  lobby(): Record<string, unknown> {
    const rooms = [...this.rooms.values()];
    return {
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        ...(p.search ? { search: p.search } : {}),
        ...(p.ai ? { ai: p.ai.model } : {}),
      })),
      openRooms: rooms.filter((r) => r.state !== 'running').map((r) => ({ code: r.code, owner: r.ownerName, mode: r.mode, format: r.format, seats: `${r.seatsTaken}/${r.seatsTotal}`, state: r.state })),
      runningRooms: rooms.filter((r) => r.state === 'running').map((r) => ({ code: r.code, mode: r.mode, participants: r.participants?.map((p) => p.name) })),
      queueCounts: this.queueCounts,
    };
  }

  // --- teams ------------------------------------------------------------------------

  /** The team used for rooms and the queue (already validated by the TeamBuilder). */
  useTeam(team: TeamPokemon[]): void {
    this.team = team;
    // Inside a waiting room the new team goes to the seat at once (and unreadies it).
    if (this.session && !this.tracker) this.session.setTeam(team);
  }

  get currentTeam(): TeamPokemon[] | null {
    return this.team;
  }

  // --- rooms ------------------------------------------------------------------------

  async createRoom(mode: OnlineMode, format: BattleFormat, visibility: 'public' | 'private'): Promise<string> {
    await this.transport.open();
    const code = await this.transport.createRoom({ mode, format: mode === 'coop' ? 'doubles' : format, visibility });
    await this.enterRoom(code, mode, format);
    return code;
  }

  async joinRoom(code: string): Promise<void> {
    await this.transport.open();
    await this.enterRoom(code.toUpperCase(), 'pvp-1v1', 'singles');
  }

  /** Ready (or not) in the waiting room; needs a team first. */
  setReady(on: boolean): void {
    if (!this.session) throw new Error('Not in a room.');
    if (on && !this.team) throw new Error('Set a team first (set_team or random_team).');
    this.session.setReady(on);
  }

  setRematch(on: boolean): void {
    if (!this.session) throw new Error('Not in a room.');
    this.session.setRematch(on);
  }

  async leaveRoom(): Promise<void> {
    const session = this.session;
    this.session = null;
    this.roomSubs.unsubscribe();
    this.roomSubs = new Subscription();
    this.tracker = null;
    this.roomLobby = null;
    this.roomCode = null;
    this.seat = -1;
    if (session) {
      await session.close().catch(() => undefined);
      this.transport.clearRoom();
    }
  }

  // --- matchmaking ------------------------------------------------------------------

  async joinQueue(mode: OnlineMode, format: BattleFormat): Promise<void> {
    if (!this.team) throw new Error('Set a team first (set_team or random_team).');
    await this.transport.open();
    this.transport.sendOnline({ v: this.transport.protocolVersion, t: 'queueJoin', mode, format: mode === 'coop' ? 'doubles' : format, team: this.team });
    this.searching = { mode, format, since: Date.now() };
  }

  leaveQueue(): void {
    this.searching = null;
    this.transport.sendOnline({ v: this.transport.protocolVersion, t: 'queueLeave' });
  }

  // --- battle -----------------------------------------------------------------------

  get battle(): BattleTracker | null {
    return this.tracker;
  }

  /** Waits until the agent has to decide, the battle ends, a battle starts, or the timeout. */
  async waitForTurn(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    // Before the battle: wait for the start (a found match, both seats ready).
    while (!this.tracker && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const tracker = this.tracker;
    if (!tracker) return;
    await tracker.waitForTurn(Math.max(0, deadline - Date.now()));
  }

  /** Sends the agent's decision for the open request. */
  choose(choice: AgentChoice): { ok: true } | { ok: false; error: string } {
    if (!this.tracker || !this.session) return { ok: false, error: 'No battle running.' };
    const res = this.tracker.answer(choice);
    if (!res.ok) return res;
    this.session.sendAnswer(res.requestId, res.answer, this.battleId);
    return { ok: true };
  }

  // --- status -------------------------------------------------------------------------

  get phase(): AgentPhase {
    if (this.connection === 'offline' || this.connection === 'outdated') return 'offline';
    if (this.tracker) return this.tracker.finished ? 'finished' : 'battle';
    if (this.session) return 'room';
    if (this.searching) return 'searching';
    return 'lobby';
  }

  /** Everything an agent needs to orient itself, in one object. */
  status(logLines = 15): Record<string, unknown> {
    const tracker = this.tracker;
    return {
      phase: this.phase,
      connection: this.connection,
      name: this.opts.name,
      model: this.opts.model,
      team: this.team?.map((m) => ({ species: m.speciesId, moves: m.moves, item: m.item ?? null })) ?? null,
      ...(this.searching ? { searching: this.searching } : {}),
      ...(this.roomCode
        ? {
            room: {
              code: this.roomCode,
              yourSeat: this.seat,
              mode: this.roomLobby?.mode,
              format: this.roomLobby?.format,
              seats: this.roomLobby?.seats
                .filter((s) => s.seat > 0)
                .map((s) => ({ seat: s.seat, name: s.name, hasTeam: s.teamPreview !== null, ready: s.ready, connected: s.connected })),
            },
          }
        : {}),
      ...(tracker ? { battle: tracker.describe(), log: tracker.recentLog(logLines), decision: tracker.describeRequest() } : {}),
      notices: this.notices.splice(0),
    };
  }

  // --- internals -----------------------------------------------------------------------

  /** The battle id of the room's battle ('main' rooms send none). */
  private battleId: string | undefined = undefined;

  private enterLobby(): void {
    this.transport.sendOnline({ v: this.transport.protocolVersion, t: 'enterLobby' });
  }

  private note(text: string): void {
    this.notices.push(text);
    if (this.notices.length > 20) this.notices.shift();
  }

  private async enterRoom(code: string, mode: OnlineMode, format: BattleFormat, team: TeamPokemon[] | null = this.team): Promise<void> {
    await this.leaveRoom();
    const [{ ClientSession }, { WEB_GRACE_MS }] = await Promise.all([
      import('../../src/app/core/multiplayer/client-session'),
      import('../../src/app/core/multiplayer/session'),
    ]);
    const session = new ClientSession({
      transport: this.view,
      role: 'client',
      name: this.opts.name,
      avatarId: this.opts.avatarId ?? 'red',
      appVersion: APP_VERSION,
      target: { sessionId: code, transport: 'online', hostName: '', mode, format, maxSeats: 2, advertisedAt: Date.now() },
      graceMs: WEB_GRACE_MS,
    });
    this.wireRoom(session);
    const welcome = await session.join();
    this.session = session;
    this.roomCode = code;
    this.seat = welcome.seat;
    this.searching = null;
    if (team) session.setTeam(team);
  }

  private wireRoom(session: ClientSession): void {
    const subs = new Subscription();
    subs.add(session.lobby$.subscribe((msg) => (this.roomLobby = msg)));
    subs.add(session.teamRejected$.subscribe((reason) => this.note(`Team rejected by the room: ${reason}`)));
    subs.add(session.reject$.subscribe((reason) => this.note(`Room refused: ${reason}`)));
    subs.add(
      session.start$.subscribe((config) => {
        this.tracker = new BattleTracker(config, this.seat, this.text, this.opts.teams);
        this.note('The battle started.');
      }),
    );
    subs.add(
      session.events$.subscribe((msg) => {
        this.battleId = msg.battle;
        this.tracker?.pushEvents(msg.events);
        if (this.tracker) session.sendAck(this.tracker.seq, msg.battle);
      }),
    );
    subs.add(session.snapshot$.subscribe((msg) => this.tracker?.reset(msg.view as BattleView, msg.seq)));
    subs.add(
      session.requests$.subscribe((msg) => {
        this.battleId = msg.battle;
        const stored = this.tracker?.answerOf(msg.request.requestId);
        // A request re-sent after a reconnect gets the answer already given.
        if (stored) session.sendAnswer(msg.request.requestId, stored, msg.battle);
        else this.tracker?.setRequest(msg.request);
      }),
    );
    subs.add(
      session.lobbyReturn$.subscribe(() => {
        this.tracker = null;
        this.note('Back in the room lobby (ready up again for the next battle).');
      }),
    );
    subs.add(
      session.peerEvents$.subscribe((ev) => {
        if (ev.state === 'lost') {
          this.note('The room is gone (closed or the connection was lost for good).');
          void this.leaveRoom();
        }
      }),
    );
    this.roomSubs = subs;
  }

  private onOnline(msg: OnlineHostMessage): void {
    switch (msg.t) {
      case 'lobbySnapshot':
        this.rev = msg.rev;
        this.players.clear();
        this.rooms.clear();
        for (const p of msg.players) this.players.set(p.id, p);
        for (const r of msg.rooms) this.rooms.set(r.code, r);
        this.queueCounts = { ...msg.queueCounts };
        return;
      case 'lobbyDelta':
        if (this.rev < 0 || msg.rev !== this.rev + 1) {
          this.enterLobby(); // revision gap: fresh snapshot
          return;
        }
        this.rev = msg.rev;
        for (const p of [...(msg.playersAdded ?? []), ...(msg.playersUpdated ?? [])]) this.players.set(p.id, p);
        for (const id of msg.playersRemoved ?? []) this.players.delete(id);
        for (const r of [...(msg.roomsAdded ?? []), ...(msg.roomsUpdated ?? [])]) this.rooms.set(r.code, r);
        for (const code of msg.roomsRemoved ?? []) this.rooms.delete(code);
        return;
      case 'queueStatus':
        if (msg.state === 'searching') {
          this.searching = { mode: msg.mode ?? 'pvp-1v1', format: msg.format ?? 'singles', since: msg.waitingSince ?? Date.now() };
        } else {
          this.searching = null;
          if (msg.state === 'timeout') this.note('The search ended after ten minutes without a match.');
        }
        return;
      case 'matchFound':
        this.searching = null;
        this.note(`Match found against ${msg.players.map((p) => p.name).join(' / ')}; the battle starts in ${Math.round(msg.startsInMs / 1000)} s.`);
        // The server holds the queued team: join without sending one.
        void this.enterRoom(msg.roomCode, msg.mode, msg.format, null).catch((err) =>
          this.note(`Could not enter the match room: ${String(err)}`),
        );
        return;
      case 'queueError':
        this.searching = null;
        this.note(`Queue refused (${msg.reason})${msg.details ? `: ${msg.details}` : ''}`);
        return;
      case 'roomError':
        this.note(`Room error: ${msg.reason}`);
        return;
      case 'serverShutdown':
        this.note('The server is shutting down.');
        return;
      default:
        return;
    }
  }
}
