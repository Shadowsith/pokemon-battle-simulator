import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { startServer, type RunningServer } from '../src/main';

const servers: RunningServer[] = [];

async function startOnFreePort(): Promise<RunningServer> {
  const config = loadConfig({ PORT: '0' });
  const running = await startServer(config);
  servers.push(running);
  return running;
}

after(async () => {
  for (const server of servers) await server.close();
});

describe('healthz endpoint', () => {
  it('answers GET /healthz with 200 {"ok":true}', async () => {
    const { port } = await startOnFreePort();
    const response = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  });

  it('answers unknown paths with 404', async () => {
    const { port } = await startOnFreePort();
    const response = await fetch(`http://127.0.0.1:${port}/nope`);
    assert.equal(response.status, 404);
  });

  it('answers other methods on /healthz with 404', async () => {
    const { port } = await startOnFreePort();
    const response = await fetch(`http://127.0.0.1:${port}/healthz`, { method: 'POST' });
    assert.equal(response.status, 404);
  });
});

describe('server lifecycle', () => {
  it('stops accepting connections after close()', async () => {
    const { port, close } = await startOnFreePort();
    await fetch(`http://127.0.0.1:${port}/healthz`);
    await close();
    await assert.rejects(fetch(`http://127.0.0.1:${port}/healthz`));
    await close();
  });
});
