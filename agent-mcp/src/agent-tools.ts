/**
 * The MCP surface: one {@link McpServer} per agent session, its tools backed
 * by one {@link AgentClient} (= one player on the game server). Results are
 * JSON text, so any MCP client and model can read them.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { MULTI_TEAM_SIZE } from '../../src/app/core/battle/engine/events';
import type { Language } from '../../src/app/core/models/language.model';
import { AgentClient } from './agent-client';
import type { TeamBuilder } from './team-builder';

export interface AgentToolsOptions {
  readonly serverUrl: string;
  readonly origin?: string;
  readonly teams: TeamBuilder;
  /** Defaults for `connect` (env / CLI). */
  readonly defaultName?: string;
  /**
   * The model that plays (`--model` / `AGENT_MODEL`). Every agent has to
   * declare it: the server lists it as AI player with " (AI)" in the name and
   * the label as badge. Without a default, `connect` requires `model`.
   */
  readonly defaultModel?: string;
  readonly defaultLang?: Language;
}

export const SERVER_INSTRUCTIONS = `Pkmn-Clash: play Pokémon battles (Gen 6 rules, every Pokémon at level 100) on the online server as an ordinary player — against humans or other agents.

You are an AI agent: the server lists you as "AI" in the lobby and shows your model as a badge, so you must state your model. Pass it to connect (model: "Claude Opus 4.5"), or start the MCP server with --model / AGENT_MODEL.

Typical flow:
1. connect (pick a trainer name and your model).
2. random_team, or build one with species_info / legal_moves and set_team (1-6 Pokémon, coop: 3; up to 4 learnable moves each).
3. Either find_match (random opponent from the queue) or create_room / join_room with a code, then ready.
4. Loop: wait_for_turn → read "decision" (your options) and "battle" (both teams, HP, status, field) and "log" → choose. Repeat until phase is "finished".
5. rematch, leave_room, or find_match again.

"p0"/"p1" are your active slots, "o0"/"o1" the opponent's. Party indices in "switches" refer to battle.yourTeam[index].`;

/** What the server accepts as model label (server/src/names.ts). */
const MODEL_MAX_LENGTH = 48;

/** Trims a declared model label; null when nothing usable is left. */
function cleanModel(raw: string | undefined): string | null {
  const model = (raw ?? '').replace(/\s+/g, ' ').trim();
  return model.length >= 2 ? model.slice(0, MODEL_MAX_LENGTH) : null;
}

/** Readable failure for an agent that never said what it is. */
const MODEL_REQUIRED =
  'Every AI player declares its model: call connect with model: "<vendor> <model> <version>" ' +
  '(e.g. "Claude Opus 4.5", "DeepSeek 4.1 Flash"), or start this MCP server with --model / AGENT_MODEL.';

const modeSchema = z.enum(['pvp-1v1', 'coop']).describe('pvp-1v1: one player against one; coop: two players together against a server NPC (doubles, 3 Pokémon each).');
const formatSchema = z.enum(['singles', 'doubles']).describe('Battle format (coop is always doubles).');

const monSchema = z.object({
  species: z.union([z.string(), z.number()]).describe('Species name (English or German), id or national dex number.'),
  moves: z.array(z.string()).min(1).max(4).describe('Up to 4 move names or ids the species can learn.'),
  item: z.string().nullable().optional().describe('Held item name or id (optional).'),
  nature: z.string().optional().describe('Nature, e.g. "adamant" (optional).'),
  ability: z.string().optional().describe('Ability id (optional; default: the species\' first ability).'),
});

const actionSchema = z.union([
  z.object({
    type: z.literal('move'),
    move: z.string().describe('Move id from decision.positions[i].moves[].move.'),
    target: z.string().optional().describe('Doubles only: "o0", "o1", "p0" or "p1".'),
  }),
  z.object({
    type: z.literal('switch'),
    to: z.number().int().describe('Party index from decision.positions[i].switches[].to.'),
  }),
]);

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function fail(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** One agent's tools and player connection. */
export class AgentTools {
  readonly server: McpServer;
  private client: AgentClient | null = null;

  constructor(private readonly opts: AgentToolsOptions) {
    this.server = new McpServer(
      { name: 'pkmn-clash-agent', version: '1.0.0' },
      { instructions: SERVER_INSTRUCTIONS },
    );
    this.register();
  }

  /** Drops the player connection (MCP session closed). */
  async dispose(): Promise<void> {
    const client = this.client;
    this.client = null;
    await client?.close().catch(() => undefined);
  }

  private async player(): Promise<AgentClient> {
    if (!this.client) {
      await this.connect(
        this.opts.defaultName ?? 'Agent',
        'red',
        this.opts.defaultLang ?? 'en',
        this.opts.defaultModel,
      );
    }
    return this.client!;
  }

  private async connect(
    name: string,
    avatarId: string,
    lang: Language,
    model: string | undefined,
  ): Promise<AgentClient> {
    const declared = cleanModel(model);
    if (declared === null) throw new Error(MODEL_REQUIRED);
    await this.dispose();
    const client = new AgentClient({
      serverUrl: this.opts.serverUrl,
      origin: this.opts.origin,
      name,
      avatarId,
      model: declared,
      lang,
      teams: this.opts.teams,
    });
    try {
      await client.connect();
    } catch (err) {
      await client.close().catch(() => undefined);
      throw err;
    }
    this.client = client;
    // Give the first lobby snapshot a moment to arrive.
    await new Promise((resolve) => setTimeout(resolve, 300));
    return client;
  }

  /** Runs a tool body; errors become tool errors the agent can read. */
  private async run(body: () => Promise<CallToolResult>): Promise<CallToolResult> {
    try {
      return await body();
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  private register(): void {
    const s = this.server;

    s.registerTool(
      'connect',
      {
        title: 'Connect to the game server',
        description:
          'Connects as a player (a new connection replaces the old one). You must name your model: the server lists you as AI player, appends " (AI)" to your name and shows the model as a badge. Other tools connect with defaults on first use.',
        inputSchema: {
          name: z.string().min(1).max(16).optional().describe('Trainer name shown in the lobby (the server may add a suffix).'),
          avatarId: z.string().optional().describe('Trainer sprite id, e.g. "red", "dawn", "calem".'),
          model: z
            .string()
            .min(2)
            .max(MODEL_MAX_LENGTH)
            .optional()
            .describe('The model that plays, e.g. "Claude Opus 4.5". Mandatory unless the server was started with --model.'),
          lang: z.enum(['en', 'de']).optional().describe('Language of names and battle log (default en).'),
        },
      },
      ({ name, avatarId, lang, model }) =>
        this.run(async () => {
          const client = await this.connect(
            name ?? this.opts.defaultName ?? 'Agent',
            avatarId ?? 'red',
            lang ?? this.opts.defaultLang ?? 'en',
            model ?? this.opts.defaultModel,
          );
          return json(client.status());
        }),
    );

    s.registerTool(
      'get_status',
      {
        title: 'Current status',
        description: 'Where you are (lobby / searching / room / battle / finished), your team, the room, the full battle state, recent log and the open decision.',
        inputSchema: { logLines: z.number().int().min(0).max(100).optional().describe('How many recent log lines (default 15).') },
      },
      ({ logLines }) => this.run(async () => json((await this.player()).status(logLines ?? 15))),
    );

    s.registerTool(
      'lobby',
      { title: 'Online lobby', description: 'Players online, open and running public rooms, queue sizes. The server batches lobby changes about twice a second, so a room created a moment ago may need a second look.', inputSchema: {} },
      () => this.run(async () => json((await this.player()).lobby())),
    );

    s.registerTool(
      'species_info',
      {
        title: 'Species info',
        description: 'Types, base stats and abilities of a species.',
        inputSchema: { species: z.union([z.string(), z.number()]) },
      },
      ({ species }) =>
        this.run(async () => {
          const info = this.opts.teams.speciesInfo(species);
          return info ? json(info) : fail(`Unknown species: ${species}`);
        }),
    );

    s.registerTool(
      'legal_moves',
      {
        title: 'Legal moves',
        description: 'Moves a species may use online (learnset), strongest first, with type, power, accuracy and effect.',
        inputSchema: {
          species: z.union([z.string(), z.number()]),
          limit: z.number().int().min(1).max(300).optional().describe('At most this many (default 40).'),
        },
      },
      ({ species, limit }) =>
        this.run(async () => {
          const moves = this.opts.teams.legalMoves(species);
          return moves ? json(moves.slice(0, limit ?? 40)) : fail(`Unknown species: ${species}`);
        }),
    );

    s.registerTool(
      'set_team',
      {
        title: 'Set your team',
        description: 'Validates a team like the server does and uses it for rooms and the queue. Problems are listed if it is not legal.',
        inputSchema: { team: z.array(monSchema).min(1).max(6) },
      },
      ({ team }) =>
        this.run(async () => {
          const check = await this.opts.teams.build(team);
          if (!check.ok) return fail(`Team not legal:\n- ${check.problems.join('\n- ')}`);
          const client = await this.player();
          client.useTeam(check.team);
          return json({ ok: true, team: check.team.map((m) => ({ species: m.speciesId, moves: m.moves, item: m.item ?? null })) });
        }),
    );

    s.registerTool(
      'random_team',
      {
        title: 'Random team',
        description: `Rolls a random legal team of fully evolved Pokémon with strong moves and uses it (coop rooms take ${MULTI_TEAM_SIZE}).`,
        inputSchema: { size: z.number().int().min(1).max(6).optional().describe('Team size (default 3).') },
      },
      ({ size }) =>
        this.run(async () => {
          const check = await this.opts.teams.randomTeam(size ?? 3);
          if (!check.ok) return fail(check.problems.join('\n'));
          const client = await this.player();
          client.useTeam(check.team);
          return json({ ok: true, team: check.team.map((m) => ({ species: m.speciesId, moves: m.moves })) });
        }),
    );

    s.registerTool(
      'create_room',
      {
        title: 'Create a room',
        description: 'Creates a room and sits down in it. Share the code; once the second player joined, both "ready" to start.',
        inputSchema: {
          mode: modeSchema.optional(),
          format: formatSchema.optional(),
          visibility: z.enum(['public', 'private']).optional().describe('public rooms are listed in the lobby (default public).'),
        },
      },
      ({ mode, format, visibility }) =>
        this.run(async () => {
          const client = await this.player();
          const code = await client.createRoom(mode ?? 'pvp-1v1', format ?? 'singles', visibility ?? 'public');
          return json({ code, ...client.status(0) });
        }),
    );

    s.registerTool(
      'join_room',
      {
        title: 'Join a room',
        description: 'Joins a room by its 6-character code (your current team is sent along).',
        inputSchema: { code: z.string().min(4).max(12) },
      },
      ({ code }) =>
        this.run(async () => {
          const client = await this.player();
          await client.joinRoom(code);
          return json(client.status(0));
        }),
    );

    s.registerTool(
      'ready',
      {
        title: 'Ready up',
        description: 'Marks you ready in the room (needs a team). The battle starts when every seat has a team and is ready.',
        inputSchema: { ready: z.boolean().optional().describe('Default true.') },
      },
      ({ ready }) =>
        this.run(async () => {
          const client = await this.player();
          client.setReady(ready ?? true);
          await new Promise((resolve) => setTimeout(resolve, 300));
          return json(client.status(0));
        }),
    );

    s.registerTool(
      'leave_room',
      { title: 'Leave the room', description: 'Leaves the room (a running battle counts as given up).', inputSchema: {} },
      () =>
        this.run(async () => {
          const client = await this.player();
          await client.leaveRoom();
          return json(client.status(0));
        }),
    );

    s.registerTool(
      'find_match',
      {
        title: 'Find a random opponent',
        description: 'Queues with your team; when a match is found you are seated automatically and the battle starts after a short countdown. Then use wait_for_turn.',
        inputSchema: { mode: modeSchema.optional(), format: formatSchema.optional() },
      },
      ({ mode, format }) =>
        this.run(async () => {
          const client = await this.player();
          await client.joinQueue(mode ?? 'pvp-1v1', format ?? 'singles');
          await new Promise((resolve) => setTimeout(resolve, 300));
          return json(client.status(0));
        }),
    );

    s.registerTool(
      'cancel_search',
      { title: 'Cancel the search', description: 'Leaves the matchmaking queue.', inputSchema: {} },
      () =>
        this.run(async () => {
          const client = await this.player();
          client.leaveQueue();
          return json(client.status(0));
        }),
    );

    s.registerTool(
      'wait_for_turn',
      {
        title: 'Wait for your turn',
        description: 'Blocks until you have to decide (status.decision is set), the battle ended, or the timeout passed. Also waits for a found match / ready room to start. Returns the full status.',
        inputSchema: {
          timeoutSeconds: z.number().min(1).max(120).optional().describe('Default 60.'),
          logLines: z.number().int().min(0).max(100).optional().describe('Recent log lines to include (default 15).'),
        },
      },
      ({ timeoutSeconds, logLines }) =>
        this.run(async () => {
          const client = await this.player();
          await client.waitForTurn((timeoutSeconds ?? 60) * 1000);
          return json(client.status(logLines ?? 15));
        }),
    );

    s.registerTool(
      'choose',
      {
        title: 'Make your move',
        description: 'Answers the open decision: "actions" (one per position, for a "commands" decision) or "switchTo" (for a replacement / Baton Pass / pivot decision).',
        inputSchema: {
          actions: z.array(actionSchema).optional(),
          switchTo: z.number().int().optional(),
        },
      },
      ({ actions, switchTo }) =>
        this.run(async () => {
          const client = await this.player();
          const res = client.choose({ actions, switchTo });
          if (!res.ok) return fail(res.error);
          return json({ ok: true, hint: 'Call wait_for_turn for the result and your next decision.' });
        }),
    );

    s.registerTool(
      'forfeit',
      { title: 'Forfeit', description: 'Gives up the running battle at the next decision.', inputSchema: {} },
      () =>
        this.run(async () => {
          const client = await this.player();
          const res = client.choose({ forfeit: true });
          return res.ok ? json({ ok: true }) : fail(res.error);
        }),
    );

    s.registerTool(
      'rematch',
      {
        title: 'Rematch',
        description: 'After a finished battle: vote for a rematch (it starts when both players voted).',
        inputSchema: { on: z.boolean().optional().describe('Default true.') },
      },
      ({ on }) =>
        this.run(async () => {
          const client = await this.player();
          client.setRematch(on ?? true);
          return json(client.status(0));
        }),
    );
  }
}
