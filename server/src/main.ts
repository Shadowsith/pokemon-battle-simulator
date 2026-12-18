/**
 * Server entry point: a plain HTTP server with `GET /healthz`, everything else
 * 404, and an `upgrade` event delegated to an injected {@link UpgradeHandler}.
 * `main` boots the composed app of `app.ts` (`createApp`: gateway + router +
 * rooms / lobby / matchmaking); tests inject their own handler. On SIGTERM /
 * SIGINT the server stops accepting, runs the registered shutdown hooks
 * (rooms broadcast `serverShutdown`) and exits.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import type { Duplex } from 'node:stream';
import { createRootLogger, ServerLogger, setRootLogger } from './logger';
import { loadConfig, type ServerConfig } from './config';
import { createApp } from './app';
import { ServerDatabase } from './db/database';
import type { RequestRouter, UpgradeContext, UpgradeHandler } from './contracts';

/** Runs on graceful shutdown, after the server stopped accepting. */
export type ShutdownHook = () => void | Promise<void>;

const shutdownHooks: ShutdownHook[] = [];

/** Registers a hook that runs on graceful shutdown (rooms, services). */
export function registerShutdownHook(hook: ShutdownHook): void {
  shutdownHooks.push(hook);
}

/** Rejects WebSocket upgrades until the gateway (W2-A) is injected. */
class UpgradeUnavailable implements UpgradeHandler {
  handleUpgrade({ socket }: UpgradeContext): void {
    socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.destroy();
  }
}

export interface RunningServer {
  /** The port actually bound (useful when `config.port` is 0). */
  readonly port: number;
  /** Graceful shutdown: stop accepting, run the shutdown hooks, close sockets. */
  close(): Promise<void>;
}

function writeJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
  res.end(payload);
}

/**
 * Starts the HTTP server. The `upgrade` handling goes to `upgradeHandler`
 * (the gateway); `routes` answers the plain HTTP requests it owns (the login
 * API, `http/auth-api.ts`), everything else is 404.
 */
export function startServer(
  config: ServerConfig,
  upgradeHandler: UpgradeHandler = new UpgradeUnavailable(),
  routes?: RequestRouter,
): Promise<RunningServer> {
  const server = createServer((request: IncomingMessage, response: ServerResponse): void => {
    if (request.method === 'GET' && (request.url === '/healthz' || request.url === '/healthz/')) {
      writeJson(response, 200, { ok: true });
      return;
    }
    if (routes?.handle(request, response) === true) return;
    writeJson(response, 404, { ok: false });
  });
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    upgradeHandler.handleUpgrade({ request, socket, head });
  });

  return new Promise<RunningServer>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : config.port;
      let closed = false;
      const close = async (): Promise<void> => {
        if (closed) return;
        closed = true;
        server.close();
        for (const hook of shutdownHooks) await hook();
        server.closeAllConnections();
      };
      resolve({ port, close });
    });
  });
}

/** Boots the server from the environment; only runs when executed directly. */
async function main(): Promise<void> {
  let config: ServerConfig;
  try {
    config = loadConfig();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Configuration error: ${message}\n`);
    process.exit(1);
  }
  setRootLogger(createRootLogger({ level: config.logLevel, format: config.logFormat }));
  const log = ServerLogger.for('Main');
  // The database comes up before the port opens: a failing migration must stop
  // this container, so the running one keeps serving instead of the health
  // check turning green for a half-migrated server.
  let database: ServerDatabase;
  try {
    database = ServerDatabase.open(config.databaseFile);
    database.migrate();
  } catch (err) {
    log.error('database', 'database unavailable', { file: config.databaseFile, err });
    process.exit(1);
  }
  log.info('database', 'database ready', { file: config.databaseFile });
  registerShutdownHook(() => database.close());
  // The composed app (app.ts): one lobby, room manager and matchmaking
  // service behind the gateway's router; SIGTERM → RoomManager.shutdown().
  // The database enables the login API (`/auth/*`).
  const app = await createApp(config, { database });
  log.info('main', 'server listening', {
    port: app.running.port,
    host: config.host,
    wireFormat: config.wireFormat,
  });

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    log.info('shutdown', 'shutting down', { signal });
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', (signal) => void shutdown(signal));
  process.on('SIGINT', (signal) => void shutdown(signal));
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  void main();
}
