// Two plugin instances in one process, talking over real DNS-SD and TCP, plus
// the web server for browser guests. Run: npm run test:electron-plugins.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { WebSocket } from 'ws';
import { LocalMultiplayer } from '../dist/plugin.mjs';
import { persistentWebToken } from '../dist/web-token.mjs';

/** A plugin instance with a recording stand-in for the Capacitor context. */
function create(webRoot = null) {
  const events = [];
  const waiters = [];
  const context = {
    notifyListeners(event, data) {
      events.push({ event, data });
      for (const w of [...waiters]) {
        if (w.match(event, data)) {
          waiters.splice(waiters.indexOf(w), 1);
          w.resolve(data);
        }
      }
    },
    // Only the web server reads this: the directory the app window loads from.
    services: webRoot
      ? { bundles: { getActiveBundlePath: () => webRoot, setActiveBundle: () => {} } }
      : undefined,
  };
  const plugin = new LocalMultiplayer(context);
  const waitFor = (match, ms = 8000) => {
    const hit = events.find((e) => match(e.event, e.data));
    if (hit) return Promise.resolve(hit.data);
    return new Promise((resolve, reject) => {
      const w = { match, resolve };
      waiters.push(w);
      setTimeout(() => reject(new Error('timed out waiting for an event')), ms).unref();
    });
  };
  return { plugin, events, waitFor };
}

/** A minimal web build: index.html, a hashed bundle, an audio file, an image. */
function makeWebRoot() {
  const root = mkdtempSync(join(tmpdir(), 'pbsim-web-'));
  writeFileSync(join(root, 'index.html'), '<html><head><title>t</title></head><body>app</body></html>');
  writeFileSync(join(root, 'main-ABCDEFGH.js'), 'console.log(1)');
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'assets', 'sound.mp3'), Buffer.alloc(100, 7));
  writeFileSync(join(root, 'secret.txt'), 'geheim');
  return root;
}

const host = create();
const guest = create();

test('declares the bridged API', () => {
  const meta = LocalMultiplayer.__capacitorElectronPlugin;
  assert.equal(meta.name, 'LocalMultiplayer');
  for (const m of meta.methods) assert.equal(typeof LocalMultiplayer.prototype[m], 'function', m);
});

test('host and guest find each other and exchange bytes both ways', async () => {
  const serviceName = `test-${process.pid}-${Date.now()}`;
  const txt = { id: serviceName, name: '', mode: 'pvp-1v1', fmt: 'singles', seats: '2', at: '1' };
  const { port } = await host.plugin.advertise({ serviceName, txt });
  assert.ok(port > 0);

  await guest.plugin.startDiscovery();
  const found = await guest.waitFor((e, d) => e === 'serviceFound' && d.serviceName === serviceName);
  assert.deepEqual(found.txt, txt);
  assert.equal(found.port, port);
  assert.ok(found.host);

  const { peer } = await guest.plugin.connect({ host: found.host, port: found.port });
  assert.equal(peer, 'host');
  assert.ok(guest.events.some((e) => e.event === 'peer' && e.data.peer === 'host' && e.data.state === 'connected'));
  const joined = await host.waitFor((e, d) => e === 'peer' && d.state === 'connected');

  await guest.plugin.send({ peer: 'host', data: Buffer.from('hallo').toString('base64') });
  const atHost = await host.waitFor((e) => e === 'data');
  assert.equal(atHost.peer, joined.peer);
  assert.equal(Buffer.from(atHost.data, 'base64').toString(), 'hallo');

  await host.plugin.send({ peer: 'all', data: Buffer.from('zurück').toString('base64') });
  const atGuest = await guest.waitFor((e) => e === 'data');
  assert.equal(atGuest.peer, 'host');
  assert.equal(Buffer.from(atGuest.data, 'base64').toString(), 'zurück');

  // Closing the host drops the guest's connection and withdraws the service.
  await host.plugin.close();
  await guest.waitFor((e, d) => e === 'peer' && d.peer === 'host' && d.state === 'lost');
  await guest.waitFor((e, d) => e === 'serviceLost' && d.serviceName === serviceName);
});

test('connect to a closed port rejects with a German message', async () => {
  await assert.rejects(
    guest.plugin.connect({ host: '127.0.0.1', port: 1 }),
    /Verbindung zum Host fehlgeschlagen/
  );
});

// --- web server (docs/local-webserver-concept.md, 4.3) ----------------------

const webRoot = makeWebRoot();
const webHost = create(webRoot);
const tcpGuest = create();
let webInfo;

test('web server: startWebServer reports port, token and addresses', async () => {
  webInfo = await webHost.plugin.startWebServer({ port: 0 });
  assert.ok(webInfo.port > 0);
  assert.match(webInfo.token, /^[0-9a-f]{32}$/);
  assert.ok(Array.isArray(webInfo.addresses));
  const state = await webHost.waitFor((e, d) => e === 'webServerState' && d.state === 'running');
  assert.equal(state.state, 'running');
});

test('web server: serves index.html with the injected meta tag', async () => {
  const res = await fetch(`http://127.0.0.1:${webInfo.port}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /<meta name="pbsim-web-host" content="1">/);
});

test('web server: SPA fallback for route paths, 404 for unknown files', async () => {
  const routed = await fetch(`http://127.0.0.1:${webInfo.port}/multiplayer`);
  assert.equal(routed.status, 200);
  assert.match(await routed.text(), /pbsim-web-host/);
  const missing = await fetch(`http://127.0.0.1:${webInfo.port}/nope.js`);
  assert.equal(missing.status, 404);
});

test('web server: path traversal is refused', async () => {
  const res = await fetch(`http://127.0.0.1:${webInfo.port}/..%2F..%2Fetc%2Fpasswd`);
  assert.equal(res.status, 404);
  // Plain files in the web root still serve (only traversal is refused).
  const direct = await fetch(`http://127.0.0.1:${webInfo.port}/secret.txt`);
  assert.equal(direct.status, 200);
});

test('web server: range requests answer 206 with the requested bytes', async () => {
  const res = await fetch(`http://127.0.0.1:${webInfo.port}/assets/sound.mp3`, {
    headers: { Range: 'bytes=10-19' },
  });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 10-19/100');
  assert.equal(res.headers.get('accept-ranges'), 'bytes');
  const body = new Uint8Array(await res.arrayBuffer());
  assert.equal(body.length, 10);
});

test('web server: hashed bundle gets an immutable cache header', async () => {
  const res = await fetch(`http://127.0.0.1:${webInfo.port}/main-ABCDEFGH.js`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
});

test('web server: /api/session reports the session only after setWebSession', async () => {
  const before = await fetch(`http://127.0.0.1:${webInfo.port}/api/session`);
  assert.equal(before.status, 204);
  const txt = { id: 's1', name: 'Host', mode: 'pvp-1v1', fmt: 'singles', seats: '2', at: '1' };
  await webHost.plugin.setWebSession({ txt });
  const res = await fetch(`http://127.0.0.1:${webInfo.port}/api/session`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), txt);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('web server: ws upgrade with a wrong token is refused', async () => {
  await assert.rejects(
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${webInfo.port}/ws?k=falsch`);
      ws.on('open', () => {
        ws.close();
        reject(new Error('handshake should fail'));
      });
      ws.on('error', (e) => reject(e));
    }),
    /403/
  );
});

test('web server: ws upgrade with a foreign origin is refused', async () => {
  await assert.rejects(
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${webInfo.port}/ws?k=${webInfo.token}`, {
        origin: 'http://boese.example:99',
      });
      ws.on('open', () => {
        ws.close();
        reject(new Error('handshake should fail'));
      });
      ws.on('error', (e) => reject(e));
    }),
    /403/
  );
});

test('web server: ws guest joins as a peer and frames flow both ways', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${webInfo.port}/ws?k=${webInfo.token}`);
  const opened = new Promise((resolve) => ws.on('open', resolve));
  const peer = await webHost.waitFor((e, d) => e === 'peer' && d.state === 'connected');
  assert.match(peer.peer, /^w\d+$/);
  await opened;

  // Browser → host: one binary frame is one data chunk.
  const framed = Buffer.concat([Buffer.from([0, 0, 0, 5]), Buffer.from('hallo')]);
  ws.send(framed);
  const atHost = await webHost.waitFor((e, d) => e === 'data' && d.peer === peer.peer);
  assert.deepEqual(Buffer.from(atHost.data, 'base64'), framed);

  // Host → browser: a send to the ws peer arrives as one binary frame.
  const atGuest = new Promise((resolve, reject) => {
    ws.once('message', (data, isBinary) => (isBinary ? resolve(data) : reject(new Error('expected binary'))));
    setTimeout(() => reject(new Error('no ws message')), 5000).unref();
  });
  await webHost.plugin.send({ peer: peer.peer, data: framed.toString('base64') });
  assert.deepEqual(Buffer.from(await atGuest), framed);

  ws.close();
  await webHost.waitFor((e, d) => e === 'peer' && d.peer === peer.peer && d.state === 'lost');
});

test('web server: send("all") reaches the TCP guest and the ws guest', async () => {
  // One native TCP guest next to the ws guest on the same host plugin.
  const { port } = await webHost.plugin.advertise({ serviceName: 'web-test-all', txt: {} });
  const { peer } = await tcpGuest.plugin.connect({ host: '127.0.0.1', port });
  assert.equal(peer, 'host');
  const ws = new WebSocket(`ws://127.0.0.1:${webInfo.port}/ws?k=${webInfo.token}`);
  const opened = new Promise((resolve) => ws.on('open', resolve));
  await webHost.waitFor((e, d) => e === 'peer' && d.state === 'connected' && d.peer.startsWith('w'));
  await opened;

  const payload = Buffer.from('an alle').toString('base64');
  const atWs = new Promise((resolve, reject) => {
    ws.once('message', (data, isBinary) => (isBinary ? resolve(data) : reject(new Error('expected binary'))));
    setTimeout(() => reject(new Error('no ws message')), 5000).unref();
  });
  await webHost.plugin.send({ peer: 'all', data: payload });
  assert.equal(Buffer.from(await atWs).toString(), 'an alle');
  const atTcp = await tcpGuest.waitFor((e) => e === 'data');
  assert.equal(Buffer.from(atTcp.data, 'base64').toString(), 'an alle');
  ws.close();
});

test('web server: stopWebServer drops the ws guests and closes the port', async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${webInfo.port}/ws?k=${webInfo.token}`);
  await new Promise((resolve) => ws.on('open', resolve));
  const closed = new Promise((resolve) => ws.on('close', resolve));
  await webHost.plugin.stopWebServer();
  await closed;
  await webHost.waitFor((e, d) => e === 'webServerState' && d.state === 'stopped');
  const gone = await fetch(`http://127.0.0.1:${webInfo.port}/`).then(
    () => 'reachable',
    () => 'unreachable',
  );
  assert.equal(gone, 'unreachable');
});

test('web server: startWebServer without a web root fails with a German message', async () => {
  const rootless = create(null);
  await assert.rejects(rootless.plugin.startWebServer({ port: 0 }), /Webserver konnte nicht gestartet werden/);
  await rootless.plugin.close();
});

after(async () => {
  await guest.plugin.close();
  await host.plugin.close();
  await tcpGuest.plugin.close();
  await webHost.plugin.close();
});

test('web token: created once per installation, then read back unchanged', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'pbsim-token-')), 'userData');
  const first = persistentWebToken(dir);
  assert.match(first, /^[0-9a-f]{32}$/);
  assert.equal(persistentWebToken(dir), first, 'a restart keeps the token');
  writeFileSync(join(dir, 'web-server-token'), 'kaputt');
  const repaired = persistentWebToken(dir);
  assert.match(repaired, /^[0-9a-f]{32}$/);
  assert.notEqual(repaired, 'kaputt');
  assert.equal(persistentWebToken(dir), repaired);
});
