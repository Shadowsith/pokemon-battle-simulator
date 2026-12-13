/**
 * Test harness for gateway specs: a real HTTP server on port 0 with the
 * {@link Gateway} as its upgrade handler, plus a recording MessageRouter.
 */

import type { Connection, InboundMessage, MessageRouter } from '../../src/contracts';
import { loadConfig } from '../../src/config';
import { createRootLogger, setRootLogger } from '../../src/logger';
import { startServer, type RunningServer } from '../../src/main';
import { Gateway, type GatewayOptions } from '../../src/gateway';

/** Records everything the gateway dispatches; specs assert on it. */
export class FakeRouter implements MessageRouter {
  readonly messages: { conn: Connection; msg: InboundMessage }[] = [];
  readonly closed: Connection[] = [];

  route(conn: Connection, msg: InboundMessage): void {
    this.messages.push({ conn, msg });
  }

  connectionClosed(conn: Connection): void {
    this.closed.push(conn);
  }

  ofType(t: string): InboundMessage[] {
    return this.messages.filter((entry) => entry.msg['t'] === t).map((entry) => entry.msg);
  }
}

export interface HarnessOptions {
  /** Extra / overridden environment values for `loadConfig`. */
  env?: Record<string, string | undefined>;
  router?: FakeRouter;
  gateway?: GatewayOptions;
}

export interface Harness {
  readonly port: number;
  readonly url: string;
  readonly gateway: Gateway;
  readonly router: FakeRouter;
  close(): Promise<void>;
}

const active: Harness[] = [];

/** Starts a server + gateway on a free port; closed by {@link closeAllHarnesses}. */
export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const env: Record<string, string | undefined> = { PORT: '0', LOG_LEVEL: 'error', ...options.env };
  const config = loadConfig(env);
  // Silence gateway logs in specs (main.ts does the same in production).
  setRootLogger(createRootLogger({ level: config.logLevel }));
  const router = options.router ?? new FakeRouter();
  const gateway = new Gateway(config, router, options.gateway);
  const running: RunningServer = await startServer(config, gateway);
  const harness: Harness = {
    port: running.port,
    url: `ws://127.0.0.1:${running.port}`,
    gateway,
    router,
    async close(): Promise<void> {
      gateway.dispose();
      await running.close();
    },
  };
  active.push(harness);
  return harness;
}

/** Closes every harness started in this spec file (register in `after`). */
export async function closeAllHarnesses(): Promise<void> {
  while (active.length > 0) {
    const harness = active.pop();
    if (harness) await harness.close();
  }
}
