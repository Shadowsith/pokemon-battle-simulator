/**
 * End to end: the real game server (`createApp`) on a free port, two agents
 * as MCP clients (in-memory MCP transport, real WebSocket to the server).
 * They roll teams, meet in a room, and play a whole battle through the tools.
 */

import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApp, type App } from '../../server/src/app';
import { loadConfig } from '../../server/src/config';
import { createRootLogger, setRootLogger } from '../../server/src/logger';
import { AgentTools } from '../src/agent-tools';
import { TeamBuilder } from '../src/team-builder';

const teams = new TeamBuilder();
const cleanups: (() => Promise<void>)[] = [];

after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

async function startServer(): Promise<{ app: App; url: string }> {
  setRootLogger(createRootLogger({ level: 'error' }));
  const app = await createApp(loadConfig({ PORT: '0', LOG_LEVEL: 'error', MAX_CONNECTIONS_PER_IP: '64' }), {
    matchmaking: { countdownMs: 200 },
  });
  cleanups.push(() => app.close());
  return { app, url: `ws://127.0.0.1:${app.running.port}` };
}

/** One agent: an MCP client talking to its own AgentTools. */
async function agent(url: string, name: string, model: string | null = 'Spec Model 1.0') {
  const tools = new AgentTools({
    serverUrl: url,
    teams,
    defaultName: name,
    defaultModel: model ?? undefined,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await tools.server.connect(serverSide);
  const client = new Client({ name: `${name}-client`, version: '1.0.0' });
  await client.connect(clientSide);
  cleanups.push(async () => {
    await client.close();
    await tools.dispose();
  });
  const call = async (tool: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name: tool, arguments: args });
    const text = (res.content as { type: string; text: string }[])[0]?.text ?? '';
    if (res.isError) throw new Error(`${tool}: ${text}`);
    return JSON.parse(text) as Record<string, any>;
  };
  return { client, call };
}

/** Plays until the battle is over: first usable move, or the first switch option. */
async function playOut(a: Awaited<ReturnType<typeof agent>>): Promise<Record<string, any>> {
  for (let i = 0; i < 400; i++) {
    const status = await a.call('wait_for_turn', { timeoutSeconds: 20, logLines: 3 });
    if (status['phase'] === 'finished') return status;
    const decision = status['decision'];
    if (!decision) continue;
    if (decision.kind === 'commands') {
      const actions = decision.positions.map((p: any) => {
        const move = p.moves.find((m: any) => !m.disabled && (m.pp === null || m.pp > 0));
        return move ? { type: 'move', move: move.move } : { type: 'switch', to: p.switches[0].to };
      });
      await a.call('choose', { actions });
    } else {
      await a.call('choose', { switchTo: decision.options[0].switchTo });
    }
  }
  throw new Error('battle did not finish');
}

describe('agent MCP', () => {
  it('lists its tools with instructions', async () => {
    const { url } = await startServer();
    const a = await agent(url, 'Lister');
    const { tools } = await a.client.listTools();
    for (const name of ['connect', 'get_status', 'set_team', 'random_team', 'create_room', 'join_room', 'ready', 'find_match', 'wait_for_turn', 'choose']) {
      assert.ok(tools.some((t) => t.name === name), `tool ${name}`);
    }
    assert.match(a.client.getInstructions() ?? '', /wait_for_turn/);
  });

  it('shows every agent in the lobby as AI with the model it declared', async () => {
    const { url } = await startServer();
    const watcher = await agent(url, 'Watcher');
    const bot = await agent(url, 'Bot');
    await watcher.call('connect', { name: 'Watcher', model: 'GPT-5.2' });
    await bot.call('connect', { name: 'Ahsoka', model: 'Claude Opus 4.5' });

    let listed: any;
    for (let i = 0; i < 20 && listed === undefined; i++) {
      const lobby = await watcher.call('lobby');
      listed = lobby['players'].find((p: any) => p.name.startsWith('Ahsoka'));
      if (listed === undefined) await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(listed, 'the watcher sees the other agent in the lobby');
    // The server appends the marker itself and keeps the model as badge.
    assert.equal(listed.name, 'Ahsoka (AI)');
    assert.equal(listed.ai, 'Claude Opus 4.5');
  });

  it('refuses to connect when the agent never says which model it is', async () => {
    const { url } = await startServer();
    const a = await agent(url, 'Mute', null);
    await assert.rejects(a.call('connect', { name: 'Mute' }), /declares its model/);
  });

  it('validates a team like the server and explains the problems', async () => {
    const { url } = await startServer();
    const a = await agent(url, 'Builder');
    await assert.rejects(
      a.call('set_team', { team: [{ species: 'Pikachu', moves: ['thunderbolt', 'surf', 'nosuchmove'] }] }),
      /nosuchmove/,
    );
    const ok = await a.call('set_team', { team: [{ species: 'Glurak', moves: ['Flamethrower', 'air-slash'], nature: 'Timid' }] });
    assert.equal(ok['team'][0].species, 'charizard');
    assert.deepEqual(ok['team'][0].moves, ['flamethrower', 'airslash']);
    const moves = await a.call('legal_moves', { species: 'pikachu', limit: 5 });
    assert.ok(Array.isArray(moves) && moves.length === 5);
  });

  it('two agents meet in a room and play a battle to the end', async () => {
    const { url } = await startServer();
    const host = await agent(url, 'Host');
    const guest = await agent(url, 'Guest');
    await host.call('connect', { name: 'HostBot' });
    await guest.call('connect', { name: 'GuestBot' });
    await host.call('random_team', { size: 2 });
    await guest.call('random_team', { size: 2 });
    const created = await host.call('create_room', { mode: 'pvp-1v1', visibility: 'public' });
    // The server batches lobby changes (about every half second): look again until it shows up.
    let listed = false;
    for (let i = 0; i < 20 && !listed; i++) {
      const lobby = await guest.call('lobby');
      listed = lobby['openRooms'].some((r: any) => r.code === created['code']);
      if (!listed) await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(listed, 'the guest sees the room in the lobby');
    await guest.call('join_room', { code: created['code'] });
    await host.call('ready');
    await guest.call('ready');
    const [hostEnd, guestEnd] = await Promise.all([playOut(host), playOut(guest)]);
    const outcomes = [hostEnd['battle'].outcome, guestEnd['battle'].outcome].sort();
    assert.deepEqual(outcomes, ['loss', 'win'], 'one agent won, the other lost');
    assert.ok(hostEnd['log'].length > 0, 'the log is readable text');
  });

  it('two agents find each other through the queue', async () => {
    const { url } = await startServer();
    const a = await agent(url, 'QueueA');
    const b = await agent(url, 'QueueB');
    await a.call('random_team', { size: 1 });
    await b.call('random_team', { size: 1 });
    await a.call('find_match');
    await b.call('find_match');
    const [endA, endB] = await Promise.all([playOut(a), playOut(b)]);
    assert.deepEqual([endA['battle'].outcome, endB['battle'].outcome].sort(), ['loss', 'win']);
  });
});
