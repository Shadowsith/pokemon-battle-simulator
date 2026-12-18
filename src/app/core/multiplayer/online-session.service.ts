import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Subscription } from 'rxjs';
import type { BattleFormat } from '../battle/battle-format';
import { SettingsService } from '../services/settings.service';
import { effectiveOnlineName } from './online-name';
import type {
  LobbyDeltaMessage,
  LobbyPlayer,
  LobbyRoom,
  LobbySnapshotMessage,
  OnlineHostMessage,
  OnlineMode,
  QueueErrorMessage,
  QueueStatusMessage,
} from './protocol-online';
import type { ClientSession } from './client-session';
import { ResumeTokenStore } from './resume-token-store';
import { ServerTransport, ServerTransportView, serverTransportDefaults } from './server-transport';
import { environment } from '../../../environments/environment';
import type {
  OnlineError,
  OnlineProfile,
  OnlineQueueState,
  OnlineSessionApi,
  OnlineStatus,
} from '../../pages/multiplayer/online-lobby/online-session.api';

/**
 * Online lobby / queue state (plan online-server.md, W3-B): the Angular
 * facade over {@link ServerTransport} — connection status, the lobby lists
 * (snapshot + delta by `rev`, re-sync on a gap), the random battle search
 * and the player profile, all as signals, so `session.service.ts` does not
 * grow. The exact public surface is the page's `OnlineSessionApi`
 * (`implements OnlineSessionApi` is the compile-time check; W3-C built the
 * UI against it in parallel).
 *
 * After a room is joined or a match is found, the room session (a
 * `ClientSession` over the same transport) is handed to the app's session
 * facade through {@link registerHandoff} — `SessionService` adopts it, and
 * the battle page starts exactly like a LAN guest battle.
 *
 * `lastError` carries an i18n key (`onlineLobby.error.*`) plus params, not
 * text: the service stays free of the translation service, the page shows
 * the key in the UI language.
 */

/** Matches package.json / `SessionService`; the room checks it against its own. */
const APP_VERSION = '0.0.0';

/** i18n keys of the protocol's `roomError` reasons. */
const ROOM_ERRORS: Record<string, string> = {
  notFound: 'onlineLobby.error.notFound',
  full: 'onlineLobby.error.full',
  started: 'onlineLobby.error.started',
  limit: 'onlineLobby.error.roomLimit',
};

/** i18n keys of the protocol's `queueError` reasons. */
const QUEUE_ERRORS: Record<QueueErrorMessage['reason'], string> = {
  team: 'onlineLobby.error.team',
  busy: 'onlineLobby.error.busy',
  unsupportedMode: 'onlineLobby.error.unsupportedMode',
  limit: 'onlineLobby.error.serverFull',
};

/** i18n keys of the transport's own (German) failure messages. */
const TRANSPORT_ERRORS: Record<string, string> = {
  'Keine Verbindung zum Server.': 'onlineLobby.error.noConnection',
  'Verbindung zum Server fehlgeschlagen.': 'onlineLobby.error.noConnection',
  'Verbindung zum Server geschlossen.': 'onlineLobby.error.noConnection',
  'Der Server antwortet nicht.': 'onlineLobby.error.timeout',
  'Die App ist veraltet.': 'onlineLobby.error.outdated',
  'Transport geschlossen.': 'onlineLobby.error.noConnection',
};

const err = (key: string, params?: Record<string, string>): OnlineError => (params ? { key, params } : { key });

/**
 * What the service hands to the app's session facade after a room join or a
 * found match: the joined room session (already welcomed, its team sent) —
 * `SessionService` adopts it into the existing guest battle flow.
 */
export interface OnlineRoomHandoff {
  /** The room session (a `ClientSession` on a `ServerTransportView`). */
  session: ClientSession;
  /** The seat the server gave this device. */
  seat: number;
  /** The picked team (null for a matchmaking match: the server holds it). */
  team: unknown;
}

@Injectable({ providedIn: 'root' })
export class OnlineSessionService implements OnlineSessionApi {
  readonly status = signal<OnlineStatus>('offline');
  readonly players = signal<LobbyPlayer[]>([]);
  readonly openRooms = signal<LobbyRoom[]>([]);
  readonly runningRooms = signal<LobbyRoom[]>([]);
  readonly queueCounts = signal<Record<string, number>>({});
  readonly queue = signal<OnlineQueueState | null>(null);
  /**
   * Guest mode M1: the profile follows the settings — the own online name,
   * or without one the label of the current trainer sprite, plus that
   * sprite. The server may still suffix the name to keep it unique.
   */
  readonly profile = computed<OnlineProfile>(() => {
    const avatarId = this.settings.trainerAvatar();
    return { name: effectiveOnlineName(this.settings.onlineName(), avatarId), avatarId };
  });
  readonly lastError = signal<OnlineError | null>(null);
  /** The id the server gave this player in the lobby (snapshot `selfId`). */
  private readonly serverSelfId = signal<string | null>(null);
  /**
   * This device's own entry in {@link players}: the server's `selfId`, or —
   * on a server without it — the one entry with the own sprite whose name is
   * the profile name, possibly shortened / suffixed by the server.
   */
  readonly selfId = computed<string | null>(() => {
    const players = this.players();
    const id = this.serverSelfId();
    if (id !== null) return players.some((p) => p.id === id) ? id : null;
    const { name, avatarId } = this.profile();
    const own = players.filter((p) => p.avatarId === avatarId);
    const exact = own.filter((p) => p.name === name);
    if (exact.length === 1) return exact[0].id;
    const loose = own.filter((p) => serverFormOf(name, p.name));
    return loose.length === 1 ? loose[0].id : null;
  });

  /** The online session bits (resume token, client id) on the platform storage. */
  private readonly tokens = new ResumeTokenStore(environment.tokenStorage());
  /** Login state of the app (optional; without it every hello is a guest). */
  private readonly auth: AuthService | null = tryInjectAuth();
  private transport: ServerTransport | null = null;
  private onlineSub: Subscription | null = null;
  private handoff: ((room: OnlineRoomHandoff) => void) | null = null;
  /** The room this device currently sits in (its session owns the seat). */
  private room: { session: ClientSession; code: string } | null = null;
  /** Revision of the applied lobby snapshot; deltas must be `rev + 1`. */
  private rev = -1;
  private readonly playerMap = new Map<string, LobbyPlayer>();
  private readonly roomMap = new Map<string, LobbyRoom>();
  /** Send time of the last `enterLobby` (a clock sample on the snapshot). */
  private enterSentAt: number | null = null;

  /** The profile the transport last said (hello or setProfile). */
  private sentProfile: OnlineProfile | null = null;

  /** Specs construct the service with `new`; Angular injects the app's settings. */
  constructor(private readonly settings: SettingsService = new SettingsService()) {}

  // --- connection ----------------------------------------------------------

  async connect(): Promise<void> {
    const transport = this.ensureTransport();
    try {
      await transport.open();
    } catch (e) {
      this.lastError.set(err('onlineLobby.error.noConnection'));
      throw e;
    }
    this.lastError.set(null);
    this.enterLobby();
  }

  /**
   * Re-says `hello` after the login state changed: the account must reach the
   * server, and `hello` is only read once per connection. The lobby is
   * re-entered afterwards; a running room is left (login happens in the lobby).
   */
  async refreshAccount(): Promise<void> {
    if (this.transport === null) return;
    this.disconnect();
    await this.connect();
  }

  disconnect(): void {
    this.transport?.close();
    this.transport = null;
    this.onlineSub?.unsubscribe();
    this.onlineSub = null;
    this.room = null;
    this.rev = -1;
    this.playerMap.clear();
    this.roomMap.clear();
    this.players.set([]);
    this.openRooms.set([]);
    this.runningRooms.set([]);
    this.queueCounts.set({});
    this.queue.set(null);
    this.serverSelfId.set(null);
    this.sentProfile = null;
    this.status.set('offline');
    this.lastError.set(null); // no stale error on screen after a deliberate disconnect (REVIEW-OS-A-code #7)
  }

  /** Lobby profile edit: stored in the settings (online name + trainer sprite), then sent. */
  setProfile(name: string, avatarId: string): void {
    this.settings.setOnlineName(name);
    this.settings.setTrainerAvatar(avatarId);
    this.syncProfile();
  }

  /**
   * Sends the profile if the settings changed it since the last hello /
   * setProfile (e.g. a new sprite picked on the settings page meanwhile).
   */
  syncProfile(): void {
    if (this.transport === null) return;
    // A signed-in player's name belongs to the account (the server refuses a
    // rename and answers with the account name on the next hello).
    if (this.auth?.signedIn() === true) return;
    const { name, avatarId } = this.profile();
    if (this.sentProfile?.name === name && this.sentProfile.avatarId === avatarId) return;
    this.sentProfile = { name, avatarId };
    this.transport.updateProfile(name, avatarId);
  }

  // --- rooms ----------------------------------------------------------------

  async createRoom(
    opts: { mode: OnlineMode; format: BattleFormat; visibility: 'public' | 'private' },
    team: unknown
  ): Promise<string> {
    const transport = await this.readyTransport();
    try {
      const code = await transport.createRoom(opts);
      await this.enterRoom(code, team, opts.mode, opts.format);
      return code;
    } catch (e) {
      this.surfaceRoomError(e);
      throw e;
    }
  }

  async joinRoom(code: string, team: unknown): Promise<void> {
    await this.readyTransport();
    try {
      // The mode / format of a joined room arrive with its lobby message;
      // the join target only needs the code.
      await this.enterRoom(code, team, 'pvp-1v1', 'singles');
    } catch (e) {
      this.surfaceRoomError(e);
      throw e;
    }
  }

  // --- random battle queue ---------------------------------------------------

  joinQueue(mode: OnlineMode, format: BattleFormat, team: unknown): void {
    void this.readyTransport()
      .then(() => {
        this.sendOnline({ v: this.version(), t: 'queueJoin', mode, format, team });
        this.queue.set({ mode, format, since: Date.now(), prompt: false });
      })
      .catch(() => undefined); // the connection error is already in lastError
  }

  leaveQueue(): void {
    this.queue.set(null);
    this.sendOnline({ v: this.version(), t: 'queueLeave' });
  }

  /** The 3-minute prompt's "Weitersuchen": keep waiting (the entry stays server-side). */
  keepSearching(): void {
    this.queue.update((q) => (q === null ? q : { ...q, prompt: false }));
  }

  // --- handoff ---------------------------------------------------------------

  /**
   * `SessionService` registers itself: every joined room / found match is
   * handed over and adopted into the existing guest battle flow.
   */
  registerHandoff(handler: (room: OnlineRoomHandoff) => void): void {
    this.handoff = handler;
  }

  // --- internals ---------------------------------------------------------------

  /** Creates and wires the transport (specs override this to inject fakes). */
  protected createTransport(): ServerTransport {
    const { name, avatarId } = this.profile();
    this.sentProfile = { name, avatarId };
    return new ServerTransport({
      ...serverTransportDefaults(),
      appVersion: APP_VERSION,
      name,
      avatarId,
      tokens: this.tokens,
      ...(this.auth === null ? {} : { sessionToken: () => this.auth!.sessionToken() }),
      onState: (state) => this.status.set(state),
      onReconnected: () => this.enterLobby(),
    });
  }

  private ensureTransport(): ServerTransport {
    if (this.transport === null) {
      const transport = this.createTransport();
      this.transport = transport;
      this.onlineSub?.unsubscribe();
      this.onlineSub = transport.online$.subscribe((msg) => this.handleOnline(msg));
    }
    return this.transport;
  }

  /** A transport with an open connection (connects on demand). */
  private async readyTransport(): Promise<ServerTransport> {
    const transport = this.ensureTransport();
    await transport.open();
    return transport;
  }

  /** The protocol version of the connected transport (-1: nothing is open yet). */
  private version(): number {
    return this.transport?.protocolVersion ?? -1;
  }

  private sendOnline(msg: Parameters<ServerTransport['sendOnline']>[0]): void {
    // Without a connection there is no protocol version and nothing to send to.
    if (msg.v < 0) return;
    this.transport?.sendOnline(msg);
  }

  /** Re-subscribes to the lobby: a fresh snapshot also fixes any `rev` gap. */
  protected enterLobby(): void {
    if (this.transport === null) return;
    this.enterSentAt = Date.now();
    this.sendOnline({ v: this.version(), t: 'enterLobby' });
  }

  /**
   * Joins the room `code` with a `ClientSession` over the shared transport.
   * `team` null means the server owns the teams (a matchmaking match: the
   * room auto-starts after the countdown); otherwise the picked team is sent
   * and the seat readies up — joining with a team is the online "ready".
   */
  private async enterRoom(
    code: string,
    team: unknown,
    mode: OnlineMode,
    format: BattleFormat
  ): Promise<void> {
    const transport = this.transport!;
    await this.leaveRoom();
    // The room session (and with it the battle engine) loads on first use:
    // the lobby stays light, and nothing heavy lands in the initial bundle
    // (the route provider statically imports this service).
    const [{ ClientSession }, { WEB_GRACE_MS }] = await Promise.all([
      import('./client-session'),
      import('./session'),
    ]);
    const session = new ClientSession({
      transport: new ServerTransportView(transport),
      role: 'client',
      name: this.profile().name,
      avatarId: this.profile().avatarId,
      appVersion: APP_VERSION,
      target: {
        sessionId: code,
        transport: 'online',
        hostName: '',
        mode,
        format,
        maxSeats: 2,
        advertisedAt: Date.now(),
      },
      // Online seats get the room's web-guest grace; the transport itself
      // reconnects far faster than that.
      graceMs: WEB_GRACE_MS,
    });
    const welcome = await session.join();
    this.room = { session, code };
    if (team !== null) {
      session.setTeam(team);
      session.setReady(true);
    }
    this.handoff?.({ session, seat: welcome.seat, team });
  }

  /** Closes the previous room session (its view keeps the shared socket). */
  private async leaveRoom(): Promise<void> {
    const room = this.room;
    this.room = null;
    if (room === null) return;
    await room.session.close().catch(() => undefined);
    this.transport?.clearRoom();
  }

  // --- lobby state ------------------------------------------------------------

  private handleOnline(msg: OnlineHostMessage): void {
    switch (msg.t) {
      case 'lobbySnapshot':
        this.applySnapshot(msg);
        return;
      case 'lobbyDelta':
        this.applyDelta(msg);
        return;
      case 'queueStatus':
        this.applyQueueStatus(msg);
        return;
      case 'matchFound':
        this.queue.set(null);
        void this.enterRoom(msg.roomCode, null, msg.mode, msg.format).catch((e) =>
          this.surfaceRoomError(e)
        );
        return;
      case 'queueError':
        this.queue.set(null);
        this.lastError.set(
          msg.reason === 'team' && msg.details
            ? err('onlineLobby.error.teamDetails', { details: msg.details })
            : err(QUEUE_ERRORS[msg.reason] ?? 'onlineLobby.error.generic')
        );
        return;
      case 'roomError':
        this.lastError.set(err(ROOM_ERRORS[msg.reason] ?? 'onlineLobby.error.roomFailed'));
        return;
      case 'serverShutdown':
        this.lastError.set(err('onlineLobby.error.shutdown'));
        return;
    }
  }

  private applySnapshot(msg: LobbySnapshotMessage): void {
    this.rev = msg.rev;
    this.serverSelfId.set(msg.selfId ?? null);
    this.playerMap.clear();
    for (const player of msg.players) this.playerMap.set(player.id, player);
    this.roomMap.clear();
    for (const room of msg.rooms) this.roomMap.set(room.code, room);
    this.queueCounts.set({ ...msg.queueCounts });
    if (this.enterSentAt !== null) {
      this.transport?.clock.noteRoundTrip(this.enterSentAt, Date.now());
      this.enterSentAt = null;
    }
    this.publish();
  }

  private applyDelta(msg: LobbyDeltaMessage): void {
    if (this.rev < 0 || msg.rev !== this.rev + 1) {
      this.enterLobby(); // revision gap: re-enter for a fresh snapshot
      return;
    }
    this.rev = msg.rev;
    for (const player of msg.playersAdded ?? []) this.playerMap.set(player.id, player);
    for (const player of msg.playersUpdated ?? []) this.playerMap.set(player.id, player);
    for (const id of msg.playersRemoved ?? []) this.playerMap.delete(id);
    for (const room of msg.roomsAdded ?? []) this.roomMap.set(room.code, room);
    for (const room of msg.roomsUpdated ?? []) this.roomMap.set(room.code, room);
    for (const code of msg.roomsRemoved ?? []) this.roomMap.delete(code);
    this.publish();
  }

  private applyQueueStatus(msg: QueueStatusMessage): void {
    if (msg.state === 'searching') {
      const current = this.queue();
      this.queue.set({
        mode: msg.mode ?? current?.mode ?? 'pvp-1v1',
        format: msg.format ?? current?.format ?? 'singles',
        since: msg.waitingSince ?? Date.now(),
        prompt: msg.prompt === true,
      });
      return;
    }
    this.queue.set(null);
    if (msg.state === 'timeout') {
      this.lastError.set(err('onlineLobby.error.searchTimeout'));
    }
  }

  /** Recomputes the list signals from the maps (insertion order = server order). */
  private publish(): void {
    const players = [...this.playerMap.values()];
    const rooms = [...this.roomMap.values()];
    this.players.set(players);
    this.openRooms.set(rooms.filter((r) => r.state !== 'running'));
    this.runningRooms.set(rooms.filter((r) => r.state === 'running'));
  }

  /** Maps a failed room request to its i18n key (a `roomError` or a transport failure). */
  private surfaceRoomError(error: unknown): void {
    const text = error instanceof Error ? error.message : String(error);
    const reason = text.startsWith('roomError:') ? text.slice('roomError:'.length) : null;
    const key = reason !== null ? ROOM_ERRORS[reason] : TRANSPORT_ERRORS[text];
    this.lastError.set(err(key ?? 'onlineLobby.error.roomFailed'));
  }
}

/**
 * True if `listed` is how the server may show the profile name `name`:
 * the name itself, cut to make room for a uniqueness suffix, and/or with
 * " <n>" appended (`uniqueName` in server/src/names.ts).
 */
function serverFormOf(name: string, listed: string): boolean {
  const base = listed.replace(/ \d{1,3}$/, '');
  return base.length >= 1 && (name === base || (name.startsWith(base) && [...base].length >= 12));
}

/**
 * The login service, when the instance is created by the injector. The specs
 * build `new OnlineSessionService()` outside an injection context; there the
 * service stays guest-only instead of throwing.
 */
function tryInjectAuth(): AuthService | null {
  try {
    return inject(AuthService);
  } catch {
    return null;
  }
}
