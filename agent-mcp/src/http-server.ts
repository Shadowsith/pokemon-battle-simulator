/**
 * Streamable HTTP mode: many agents on one process. Every MCP session gets
 * its own {@link AgentTools} (= its own player connection to the game
 * server); closing the MCP session closes that connection.
 */

import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { AgentTools, type AgentToolsOptions } from './agent-tools';

export interface HttpOptions extends AgentToolsOptions {
  readonly port: number;
  readonly host: string;
  /** Endpoint path (default `/mcp`). */
  readonly path?: string;
  /** Upper bound of parallel agent sessions (each holds one game connection). */
  readonly maxSessions?: number;
}

interface Entry {
  transport: StreamableHTTPServerTransport;
  tools: AgentTools;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 1024 * 1024) throw new Error('request too large');
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : undefined;
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

export class AgentHttpServer {
  private readonly sessions = new Map<string, Entry>();
  private readonly http: Server;

  constructor(private readonly opts: HttpOptions) {
    this.http = createServer((req, res) => void this.handle(req, res));
  }

  listen(): Promise<number> {
    return new Promise((resolve) => {
      this.http.listen(this.opts.port, this.opts.host, () => {
        const address = this.http.address();
        resolve(typeof address === 'object' && address ? address.port : this.opts.port);
      });
    });
  }

  async close(): Promise<void> {
    for (const entry of this.sessions.values()) {
      await entry.transport.close().catch(() => undefined);
      await entry.tools.dispose();
    }
    this.sessions.clear();
    await new Promise<void>((resolve) => this.http.close(() => resolve()));
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/healthz') return reply(res, 200, { ok: true, sessions: this.sessions.size });
    if (url.pathname !== (this.opts.path ?? '/mcp')) return reply(res, 404, { error: 'not found' });
    try {
      const sessionId = req.headers['mcp-session-id'];
      const existing = typeof sessionId === 'string' ? this.sessions.get(sessionId) : undefined;
      if (req.method === 'POST') {
        const body = await readJson(req);
        if (existing) return await existing.transport.handleRequest(req, res, body);
        if (sessionId === undefined && isInitializeRequest(body)) return await this.open(req, res, body);
        return reply(res, 400, { jsonrpc: '2.0', error: { code: -32000, message: 'Unknown or missing session.' }, id: null });
      }
      if (req.method === 'GET' || req.method === 'DELETE') {
        if (!existing) return reply(res, 400, { error: 'Unknown or missing session.' });
        return await existing.transport.handleRequest(req, res);
      }
      return reply(res, 405, { error: 'method not allowed' });
    } catch (err) {
      if (!res.headersSent) reply(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  private async open(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<void> {
    if (this.sessions.size >= (this.opts.maxSessions ?? 100)) {
      return reply(res, 503, { jsonrpc: '2.0', error: { code: -32000, message: 'Too many agent sessions.' }, id: null });
    }
    const tools = new AgentTools(this.opts);
    const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        this.sessions.set(id, { transport, tools });
      },
    });
    transport.onclose = () => {
      const id = transport.sessionId;
      if (id) this.sessions.delete(id);
      void tools.dispose();
    };
    await tools.server.connect(transport);
    await transport.handleRequest(req, res, body);
  }
}
