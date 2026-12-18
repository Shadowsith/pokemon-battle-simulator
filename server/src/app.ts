/**
 * Server composition (REVIEW-OS-W2-code C1): one `LobbyService`, one
 * `RoomManager`, one `MatchmakingService`, a composite {@link MessageRouter}
 * that dispatches lobby / queue / room / in-room messages, and the `Gateway`
 * with that router. `main.ts` and the integration specs both boot through
 * {@link createApp}, so the shipped entry point wires the same graph the
 * specs exercise. SIGTERM → `RoomManager.shutdown()` (the `serverShutdown`
 * broadcast) via `registerShutdownHook`.
 */

import type { ServerConfig } from './config';
import { Gateway } from './gateway';
import { LobbyService } from './lobby-service';
import { MatchmakingService, type MatchmakingOptions } from './matchmaking-service';
import { RoomManager, type RoomManagerOptions } from './room-manager';
import { loadLearnsets } from './room/room-dex';
import { startServer, registerShutdownHook, type RunningServer } from './main';
import type { ServerDatabase } from './db/database';
import { SessionTokens } from './auth/jwt';
import { SessionService } from './auth/session-service';
import { UserService } from './auth/user-service';
import { OAuthService } from './auth/oauth-service';
import { RegisteredNames } from './auth/registered-names';
import { AuthHttpApi } from './http/auth-api';
import { validateTeam } from '../../src/app/core/multiplayer/team-validation';
import type { Connection, InboundMessage, MessageRouter } from './contracts';
import { ServerLogger } from './logger';

/** Optional overrides so the integration specs can shorten timers. */
export interface AppOptions {
  matchmaking?: Partial<MatchmakingOptions>;
  rooms?: Partial<RoomManagerOptions>;
  /**
   * Open database for the login mode. Without it (all specs that do not care
   * about accounts) the server runs guest-only and the `/auth/` routes answer
   * "disabled".
   */
  database?: ServerDatabase;
}

/** The composed server: the running HTTP server plus every service. */
export interface App {
  readonly running: RunningServer;
  readonly gateway: Gateway;
  readonly rooms: RoomManager;
  readonly lobby: LobbyService;
  readonly matchmaking: MatchmakingService;
  /** `/auth/*` handler; always present, but "disabled" without a database. */
  readonly auth: AuthHttpApi;
  /** Graceful shutdown: dispose timers, run the shutdown hooks, close sockets. */
  close(): Promise<void>;
}

/**
 * The composite router: lobby / queue messages go to the lobby and
 * matchmaking services, room management and in-room messages to the room
 * manager. `pong` is forwarded to the room's `HostSession` (so seats are not
 * declared lost, REVIEW-OS-W2-code C2) and also marks the queue entry alive
 * (REVIEW-OS-W2-security M5).
 */
class AppRouter implements MessageRouter {
  private readonly log = ServerLogger.for('AppRouter');

  constructor(
    private readonly rooms: RoomManager,
    private readonly lobby: LobbyService,
    private readonly matchmaking: MatchmakingService,
  ) {}

  route(conn: Connection, msg: InboundMessage): void {
    switch (msg.t) {
      case 'enterLobby':
        this.lobby.enterLobby(conn);
        return;
      case 'leaveLobby':
        this.lobby.leaveLobby(conn);
        return;
      case 'setProfile':
        this.lobby.setProfile(conn, msg.name, msg.avatarId);
        return;
      case 'queueJoin':
        void this.matchmaking.join(conn, msg).catch((err) =>
          this.log.error('route', 'queueJoin failed', { err, id: conn.id }),
        );
        return;
      case 'queueLeave':
        this.matchmaking.leave(conn);
        return;
      case 'pong':
        // Liveness for the queue …
        this.matchmaking.markAlive(conn);
        // … and the app-level pong for the room's keepalive (C2: without it
        // every healthy seat is declared lost after the grace window).
        this.rooms.route(conn, msg);
        return;
      default:
        this.rooms.route(conn, msg);
    }
  }

  connectionClosed(conn: Connection): void {
    this.matchmaking.connectionClosed(conn);
    this.rooms.detach(conn);
    this.lobby.removePlayer(conn);
  }
}

/**
 * The login API. Sessions need a JWT secret and the database; the OAuth flow
 * additionally needs `PUBLIC_URL` and at least one provider with credentials.
 * Missing pieces switch the feature off instead of failing the server — guest
 * mode never depends on the login.
 */
function createAuthApi(config: ServerConfig, database: ServerDatabase | undefined): AuthHttpApi {
  const log = ServerLogger.for('Auth');
  if (database === undefined || config.jwtSecret === undefined) {
    log.info('createAuthApi', 'login disabled (no database or JWT_SECRET)');
    return new AuthHttpApi({ config, oauth: undefined });
  }
  const users = new UserService(database.orm);
  const sessions = new SessionService(database.orm, new SessionTokens(config.jwtSecret));
  const providers = config.publicUrl === undefined ? {} : config.oauth;
  const oauth = new OAuthService(users, sessions, {
    providers,
    publicUrl: config.publicUrl ?? '',
    allowedReturnOrigins: [...config.allowedOrigins],
  });
  if (!oauth.enabled) {
    log.warn('createAuthApi', 'no login provider configured; /auth/providers stays empty', {
      publicUrl: config.publicUrl ?? '(unset)',
    });
  }
  return new AuthHttpApi({ config, oauth });
}

/**
 * Composes and starts the whole server. The learnsets file loads once and
 * feeds both the room manager's `DexSource` and the matchmaking team
 * validator (`validateTeam(raw, { strict: true, dex })`).
 */
export async function createApp(config: ServerConfig, options: AppOptions = {}): Promise<App> {
  const log = ServerLogger.for('App');
  const auth = createAuthApi(config, options.database);
  const learnsets = await loadLearnsets();
  // Registered nicknames guard the lobby names: a guest cannot take a name an
  // account owns (folded, refreshed in the background).
  const registeredNames =
    options.database === undefined
      ? undefined
      : new RegisteredNames(new UserService(options.database.orm));
  registeredNames?.refresh().catch(() => undefined);
  const lobby = new LobbyService({
    ...(registeredNames === undefined ? {} : { registeredNames: () => registeredNames.get() }),
  });
  const rooms = new RoomManager({
    limits: {
      idleRoomMs: config.limits.idleRoomMs,
      finishedRoomMs: config.limits.finishedRoomMs,
      maxRooms: config.limits.maxRooms,
    },
    dex: learnsets.dex,
    dataDir: config.dataDir,
    events: lobby,
    ...options.rooms,
  });
  const matchmaking = new MatchmakingService(
    {
      rooms,
      lobby,
      validateTeam: (team) => validateTeam(team, { strict: true, dex: learnsets.dex }),
    },
    options.matchmaking,
  );
  const router = new AppRouter(rooms, lobby, matchmaking);
  const gateway = new Gateway(config, router, {
    roomCount: () => rooms.roomCount,
    // `hello.sessionToken`: the account names the connection and removes the
    // guest marker. Without a database the resolver is missing and everyone
    // plays as a guest, exactly as before.
    ...(auth.oauth === undefined
      ? {}
      : {
          resolveAccount: async (token: string) => {
            const session = await auth.oauth!.sessions.verify(token);
            if (session === undefined) return undefined;
            const user = auth.oauth!.users.findById(session.userId);
            return user === undefined ? undefined : { nickname: user.nickname };
          },
        }),
  });
  const running = await startServer(config, gateway, auth);
  registerShutdownHook(() => rooms.shutdown());
  log.info('createApp', 'server composed', { port: running.port });
  let closed = false;
  return {
    running,
    gateway,
    rooms,
    lobby,
    matchmaking,
    auth,
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      gateway.dispose();
      matchmaking.dispose();
      lobby.dispose();
      await running.close(); // runs the shutdown hooks (rooms.shutdown)
    },
  };
}
