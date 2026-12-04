// Two plugin instances in one process, talking over real DNS-SD and TCP.
// Run: npm run test:electron-plugins (after building the plugin).
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { LocalMultiplayer } from '../dist/plugin.mjs';

/** A plugin instance with a recording stand-in for the Capacitor context. */
function create() {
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
    }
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

const host = create();
const guest = create();
after(async () => {
  await guest.plugin.close();
  await host.plugin.close();
});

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
