/**
 * Entry point: `tsx src/main.ts [--http] [options]`.
 *
 * - stdio (default): one agent, for MCP clients that start the server as a
 *   process (Claude Code / Desktop, Cursor, …).
 * - `--http`: Streamable HTTP on `--port` (default 8790) at `/mcp`, one player
 *   per MCP session.
 *
 * The game server is reached over WebSocket (`--server`, default
 * `wss://clash.devmay.de`, env `GAME_SERVER_URL`).
 */

import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AgentTools } from './agent-tools';
import { AgentHttpServer } from './http-server';
import { TeamBuilder } from './team-builder';

const { values } = parseArgs({
  options: {
    http: { type: 'boolean', default: false },
    port: { type: 'string', default: process.env['PORT'] ?? '8790' },
    host: { type: 'string', default: process.env['HOST'] ?? '127.0.0.1' },
    server: { type: 'string', default: process.env['GAME_SERVER_URL'] ?? 'wss://clash.devmay.de' },
    origin: { type: 'string', default: process.env['GAME_ORIGIN'] },
    name: { type: 'string', default: process.env['AGENT_NAME'] ?? 'Agent' },
    model: { type: 'string', default: process.env['AGENT_MODEL'] },
    lang: { type: 'string', default: process.env['AGENT_LANG'] ?? 'en' },
    'max-sessions': { type: 'string', default: process.env['MAX_SESSIONS'] ?? '100' },
  },
});

const lang = values.lang === 'de' ? 'de' : 'en';
const teams = new TeamBuilder();
const common = {
  serverUrl: values.server!,
  origin: values.origin,
  teams,
  defaultName: values.name,
  defaultModel: values.model,
  defaultLang: lang,
} as const;

if (values.http) {
  const server = new AgentHttpServer({
    ...common,
    port: Number(values.port),
    host: values.host!,
    maxSessions: Number(values['max-sessions']),
  });
  const port = await server.listen();
  process.stderr.write(`pkmn-clash agent MCP on http://${values.host}:${port}/mcp (game server ${values.server})\n`);
  const stop = () => void server.close().finally(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} else {
  // stdout is the MCP channel: everything else goes to stderr.
  const tools = new AgentTools(common);
  await tools.server.connect(new StdioServerTransport());
  const stop = () => void tools.dispose().finally(() => process.exit(0));
  process.stdin.on('close', stop);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
