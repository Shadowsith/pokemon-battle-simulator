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
import { validateTeam } from '../../src/app/core/multiplayer/team-validation';
import type { Connection, InboundMessage, MessageRouter } from './contracts';
import { ServerLogger } from './logger';

/** Optional overrides so the integration specs can shorten timers. */
export interface AppOptions {
  matchmaking?: Partial<MatchmakingOptions>;
  rooms?: Partial<RoomManagerOptions>;
}

/** The composed server: the running HTTP server plus every service. */
export interface App {
  readonly running: RunningServer;
  readonly gateway: Gateway;
  readonly rooms: RoomManager;
  readonly lobby: LobbyService;
  readonly matchmaking: MatchmakingService;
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
 * Composes and starts the whole server. The learnsets file loads once and
 * feeds both the room manager's `DexSource` and the matchmaking team
 * validator (`validateTeam(raw, { strict: true, dex })`).
 */
export async function createApp(config: ServerConfig, options: AppOptions = {}): Promise<App> {
  const log = ServerLogger.for('App');
  const learnsets = await loadLearnsets();
  const lobby = new LobbyService();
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
  const gateway = new Gateway(config, router, { roomCount: () => rooms.roomCount });
  const running = await startServer(config, gateway);
  registerShutdownHook(() => rooms.shutdown());
  log.info('createApp', 'server composed', { port: running.port });
  let closed = false;
  return {
    running,
    gateway,
    rooms,
    lobby,
    matchmaking,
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
