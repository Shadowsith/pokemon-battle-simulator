import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encode } from '../../src/app/core/multiplayer/codec';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import { closeAllHarnesses, startHarness, type Harness } from './helpers/harness';
import { connect, helloMessage, type TestClient } from './helpers/ws-client';
import { RawWsClient } from './helpers/raw-ws-client';
import { WebSocket } from 'ws';

after(closeAllHarnesses);

/** Polls until the predicate holds; fails the spec on timeout. */
async function until(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('condition not met within timeout');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Connects, says hello and proves the connection works by routing a message. */
async function workingClient(harness: Harness, headers?: Record<string, string>): Promise<TestClient> {
  const client = await connect(harness.url, { headers });
  client.send(helloMessage({ clientId: 'device-2' }));
  const before = harness.router.messages.length;
  client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
  await until(() => harness.router.messages.length > before);
  return client;
}

function commandMessage(): { v: number; t: 'command'; requestId: string; answer: { kind: 'commands'; cmds: [] } } {
  return { v: PROTOCOL_VERSION, t: 'command', requestId: 'req-1', answer: { kind: 'commands', cmds: [] } };
}

describe('gateway: hello protocol', () => {
  it('accepts a hello and routes room/lobby/queue messages through the router', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send(helloMessage());
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.equal(harness.router.messages[0].msg['t'], 'enterLobby');
    assert.equal(harness.router.messages[0].conn.clientId, 'device-1');
    assert.deepEqual(harness.router.messages[0].conn.profile, {
      name: 'Tester',
      avatarId: 'red',
      guest: true,
    });

    // The app-level `pong` is routed (the room's keepalive needs it,
    // REVIEW-OS-W2-code C2); a repeated hello is still ignored.
    client.send({ v: PROTOCOL_VERSION, t: 'pong' });
    client.send(helloMessage());
    await until(() => harness.router.messages.length === 2);
    assert.equal(harness.router.messages[1].msg['t'], 'pong');
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(harness.router.messages.length, 2);
    client.close();
  });

  it('sanitizes an invalid hello name / avatar to the guest defaults', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send(helloMessage({ name: 'x', avatarId: 'not-an-avatar' }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.deepEqual(harness.router.messages[0].conn.profile, {
      name: 'Gast',
      avatarId: 'red',
      guest: true,
    });
    client.close();
  });

  it('marks an AI hello with the model and the server-side (AI) name', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send(helloMessage({ name: 'Ahsoka', ai: { model: 'Claude Opus 4.5' } }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.deepEqual(harness.router.messages[0].conn.profile, {
      name: 'Ahsoka (AI)',
      avatarId: 'red',
      guest: true,
      ai: { model: 'Claude Opus 4.5' },
    });
    client.close();
  });

  it('closes an AI hello whose model label is unusable', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    // Passes the schema (two characters, trims to one) but cleans to nothing.
    client.send(helloMessage({ ai: { model: 'A\u0001' } }));
    const closed = await client.waitClose();
    assert.equal(closed.code, 1008);
    assert.equal(closed.reason, 'ai model required');
    assert.equal(harness.router.messages.length, 0);
  });

  it('rejects a human name that tries to fake the AI marker', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send(helloMessage({ name: 'Faker (AI)' }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    // The name rules only allow letters, digits, space, - and _, so the
    // parentheses fall back to the guest name.
    assert.deepEqual(harness.router.messages[0].conn.profile, {
      name: 'Gast',
      avatarId: 'red',
      guest: true,
    });
    client.close();
  });

  it('rejects an outdated envelope version v and closes 1008', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send(helloMessage({ v: PROTOCOL_VERSION + 1 }));
    const frame = await client.nextMessage();
    assert.deepEqual(frame.value, { v: PROTOCOL_VERSION, t: 'reject', reason: 'outdated' });
    const closed = await client.waitClose();
    assert.equal(closed.code, 1008);
    assert.equal(harness.router.messages.length, 0);
    client.close();
  });

  it('notifies the router when a connection closes (connectionClosed)', async () => {
    const harness = await startHarness();
    const client = await workingClient(harness);
    client.close();
    await until(() => harness.router.closed.length === 1);
    assert.equal(harness.router.closed[0].clientId, 'device-2');
  });

  it('rejects a wrong protocol version with reject outdated and closes 1008', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send(helloMessage({ protocol: PROTOCOL_VERSION + 1 }));
    const frame = await client.nextMessage();
    assert.deepEqual(frame.value, { v: PROTOCOL_VERSION, t: 'reject', reason: 'outdated' });
    assert.equal(frame.isBinary, true);
    const closed = await client.waitClose();
    assert.equal(closed.code, 1008);
    assert.equal(closed.reason, 'outdated');
    assert.equal(harness.router.messages.length, 0);
    await workingClient(harness).then((second) => second.close());
  });

  it('answers a JSON text frame from an old build with one JSON reject, then closes', async () => {
    const harness = await startHarness(); // default WIRE_FORMAT=msgpack
    const client = await connect(harness.url);
    client.sendText(JSON.stringify(helloMessage()));
    const frame = await client.nextMessage();
    assert.equal(frame.isBinary, false);
    assert.deepEqual(frame.value, { v: PROTOCOL_VERSION, t: 'reject', reason: 'outdated' });
    assert.equal((await client.waitClose()).code, 1008);
    assert.equal(client.received.length, 1); // exactly one reject
    await workingClient(harness).then((second) => second.close());
  });

  it('accepts JSON text frames when WIRE_FORMAT=json', async () => {
    const harness = await startHarness({ env: { WIRE_FORMAT: 'json' } });
    const client = await connect(harness.url);
    client.sendText(JSON.stringify(helloMessage()));
    client.sendText(JSON.stringify({ v: PROTOCOL_VERSION, t: 'leaveLobby' }));
    await until(() => harness.router.messages.length === 1);
    assert.equal(harness.router.messages[0].msg['t'], 'leaveLobby');
    client.close();
  });

  it('closes a connection that sends no hello within HELLO_TIMEOUT_MS', async () => {
    const harness = await startHarness({ env: { HELLO_TIMEOUT_MS: '1000' } });
    const client = await connect(harness.url);
    const closed = await client.waitClose(3000);
    assert.equal(closed.code, 1008);
    assert.equal(closed.reason, 'hello timeout');
    await workingClient(harness).then((second) => second.close());
  });

  it('closes when the first message is not hello', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    assert.equal((await client.waitClose()).code, 1008);
    assert.equal(harness.router.messages.length, 0);
    await workingClient(harness).then((second) => second.close());
  });
});

describe('gateway: frame abuse', () => {
  it('closes the connection on an oversized frame (1009), others keep working', async () => {
    const harness = await startHarness({ env: { MAX_PAYLOAD: '1024' } });
    const client = await connect(harness.url);
    client.sendRaw(Buffer.alloc(2048, 0x01));
    assert.equal((await client.waitClose()).code, 1009);
    await workingClient(harness).then((second) => second.close());
  });

  it('closes the connection on malformed MessagePack (1007), others keep working', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.sendRaw(Buffer.from([0xc1, 0x02, 0xff, 0xfe, 0x00]));
    assert.equal((await client.waitClose()).code, 1007);
    assert.equal(harness.router.messages.length, 0);
    await workingClient(harness).then((second) => second.close());
  });

  it('closes the connection on a schema violation (1008), others keep working', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.sendRaw(encode({ v: PROTOCOL_VERSION, t: 'nonsense' }, 'msgpack'));
    assert.equal((await client.waitClose()).code, 1008);
    assert.equal(harness.router.messages.length, 0);
    await workingClient(harness).then((second) => second.close());
  });

  it('closes a flooding connection after the configured burst; exactly the burst was routed', async () => {
    const harness = await startHarness();
    const client = await workingClient(harness);
    const command = commandMessage();
    for (let i = 0; i < 45; i++) client.send(command); // command: burst 40
    assert.equal((await client.waitClose()).code, 1008);
    assert.equal(harness.router.ofType('command').length, 40);
    await workingClient(harness).then((second) => second.close());
  });
});

describe('gateway: upgrade gates', () => {
  it('rejects an upgrade with a disallowed origin (403), an allowed one works', async () => {
    const harness = await startHarness({ env: { ALLOWED_ORIGINS: 'http://good.example' } });
    await assert.rejects(connect(harness.url, { headers: { Origin: 'http://evil.example' } }), /403/);
    const client = await workingClient(harness, { Origin: 'http://good.example' });
    client.close();
  });

  it('rejects an upgrade without an Origin header when origins are restricted (403)', async () => {
    const harness = await startHarness({ env: { ALLOWED_ORIGINS: 'http://good.example' } });
    await assert.rejects(connect(harness.url), /403/);
  });

  it('enforces the per-IP connection cap (429); earlier connections keep working', async () => {
    const harness = await startHarness({ env: { MAX_CONNECTIONS_PER_IP: '2' } });
    const first = await workingClient(harness);
    const second = await workingClient(harness);
    await assert.rejects(connect(harness.url), /429/);
    const before = harness.router.messages.length;
    first.send({ v: PROTOCOL_VERSION, t: 'queueLeave' });
    await until(() => harness.router.messages.length > before);
    first.close();
    second.close();
  });

  it('enforces the global connection cap (503)', async () => {
    const harness = await startHarness({ env: { MAX_CONNECTIONS: '1' } });
    const first = await workingClient(harness);
    await assert.rejects(connect(harness.url), /503/);
    const before = harness.router.messages.length;
    first.send({ v: PROTOCOL_VERSION, t: 'queueLeave' });
    await until(() => harness.router.messages.length > before);
    first.close();
  });

  it('resolves the client IP from X-Real-IP only for trusted proxies', async () => {
    const harness = await startHarness({
      env: { TRUSTED_PROXIES: '127.0.0.1', MAX_CONNECTIONS_PER_IP: '1' },
    });
    const first = await workingClient(harness, { 'X-Real-IP': '203.0.113.7' });
    const second = await workingClient(harness, { 'X-Real-IP': '203.0.113.8' }); // different IP: fine
    await assert.rejects(connect(harness.url, { headers: { 'X-Real-IP': '203.0.113.7' } }), /429/);
    first.close();
    second.close();
  });

  it('ignores X-Real-IP when the peer is not a trusted proxy', async () => {
    const harness = await startHarness({ env: { MAX_CONNECTIONS_PER_IP: '1' } });
    const first = await workingClient(harness, { 'X-Real-IP': '203.0.113.7' });
    // Same socket peer, so the spoofed header must not dodge the per-IP cap.
    await assert.rejects(connect(harness.url, { headers: { 'X-Real-IP': '203.0.113.8' } }), /429/);
    first.close();
  });

  it('frees the per-IP slot when a connection closes', async () => {
    const harness = await startHarness({ env: { MAX_CONNECTIONS_PER_IP: '1' } });
    const first = await workingClient(harness);
    await assert.rejects(connect(harness.url), /429/);
    first.close();
    await until(() => harness.gateway.connectionCount === 0);
    const third = await workingClient(harness);
    third.close();
  });
});

describe('gateway: heartbeat', () => {
  it('terminates a socket that missed two pings; an answering client stays open', async () => {
    const harness = await startHarness({
      env: { HELLO_TIMEOUT_MS: '5000' },
      gateway: { pingIntervalMs: 100, maxMissedPings: 2 },
    });
    const dead = await RawWsClient.connect(harness.port);
    dead.sendBinary(encode(helloMessage(), 'msgpack'));
    await dead.waitClosed(3000);

    const alive = await workingClient(harness); // `ws` answers pings automatically
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(alive.ws.readyState, alive.ws.OPEN);
    alive.close();
  });
});

describe('gateway: a device says hello again', () => {
  it('terminates the older connection of the same clientId only when it no longer answers pings', async () => {
    const harness = await startHarness({
      env: { HELLO_TIMEOUT_MS: '5000' },
      gateway: { pingIntervalMs: 60_000, twinProbeMs: 200 },
    });
    // A stale socket of the device (it never answers pings) …
    const stale = new WebSocket(harness.url, { autoPong: false });
    await new Promise((resolve, reject) => {
      stale.once('open', resolve);
      stale.once('error', reject);
    });
    stale.send(encode(helloMessage({ clientId: 'device-twin' }), 'msgpack'));
    await until(() => harness.gateway.connectionCount === 1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const closed = new Promise((resolve) => stale.once('close', resolve));
    // … is dropped once the device reconnects, within the probe window.
    const reconnect = await connect(harness.url);
    reconnect.send(helloMessage({ clientId: 'device-twin' }));
    await closed;
    // A second live tab of the device (ws answers pings) does not drop the first.
    const secondTab = await connect(harness.url);
    secondTab.send(helloMessage({ clientId: 'device-twin' }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(reconnect.ws.readyState, reconnect.ws.OPEN);
    assert.equal(secondTab.ws.readyState, secondTab.ws.OPEN);
    reconnect.close();
    secondTab.close();
  });
});

describe('gateway: DEBUG_CLIENT report', () => {
  it('sends one serverDebug report after an accepted hello when DEBUG_CLIENT is on', async () => {
    const harness = await startHarness({
      env: { DEBUG_CLIENT: 'true', ALLOWED_ORIGINS: 'http://good.example' },
      gateway: { roomCount: () => 3 },
    });
    const client = await connect(harness.url, { headers: { Origin: 'http://good.example', 'User-Agent': 'spec-agent' } });
    client.send(helloMessage({ clientId: 'device-debug', appVersion: 'spec-1.2' }));
    const frame = await client.nextMessage();
    const msg = frame.value as { v: number; t: string; info: Record<string, Record<string, unknown>> };
    assert.equal(msg.t, 'serverDebug');
    assert.equal(msg.v, PROTOCOL_VERSION);
    assert.equal(msg.info['server']['protocol'], PROTOCOL_VERSION);
    assert.equal(msg.info['server']['wireFormat'], 'msgpack');
    assert.equal(msg.info['connection']['origin'], 'http://good.example');
    assert.equal(msg.info['connection']['userAgent'], 'spec-agent');
    assert.equal(msg.info['connection']['clientId'], 'device-debug');
    assert.equal(msg.info['connection']['appVersion'], 'spec-1.2');
    assert.equal(msg.info['connection']['viaTrustedProxy'], false);
    assert.deepEqual(msg.info['config']['allowedOrigins'], ['http://good.example']);
    assert.deepEqual(msg.info['stats'], { connections: 1, connectionsFromIp: 1, rooms: 3 });
    // Only once: a repeated hello sends no second report.
    client.send(helloMessage({ clientId: 'device-debug' }));
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(client.received.length, 1);
    client.close();
  });

  it('sends nothing after hello when DEBUG_CLIENT is off (default)', async () => {
    const harness = await startHarness();
    const client = await workingClient(harness);
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(client.received.length, 0);
    client.close();
  });
});
