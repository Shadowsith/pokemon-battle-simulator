import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import { LobbyService } from '../src/lobby-service';
import { closeAllHarnesses, startHarness } from './helpers/harness';
import { connect, helloMessage } from './helpers/ws-client';
import { FakeConnection, ManualScheduler } from './support/fakes';

after(closeAllHarnesses);

/** Polls until the predicate holds; fails the spec on timeout. */
async function until(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('condition not met within timeout');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('gateway: hello with a session token', () => {
  /** The resolver the login mode would inject: one known token, one account. */
  const resolveAccount = async (token: string) =>
    token === 'good-token' ? { nickname: 'Ash' } : undefined;

  it('takes the name from the account and drops the guest marker', async () => {
    const harness = await startHarness({ gateway: { resolveAccount } });
    const client = await connect(harness.url);
    // The client sends a name of its own; the account's name wins.
    client.send(helloMessage({ name: 'Fake', sessionToken: 'good-token' }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.deepEqual(harness.router.messages[0].conn.profile, {
      name: 'Ash',
      avatarId: 'red',
      guest: false,
    });
    client.close();
  });

  it('sends the session token in the hello', async () => {
    const harness = await startHarness({ gateway: { resolveAccount } });
    const client = await connect(harness.url);
    client.send(helloMessage({ sessionToken: 'good-token' }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.equal(harness.router.messages[0].conn.profile.guest, false);
    client.close();
  });

  it('falls back to the guest profile for an unknown token', async () => {
    const harness = await startHarness({ gateway: { resolveAccount } });
    const client = await connect(harness.url);
    client.send(helloMessage({ name: 'Misty', sessionToken: 'stale-token' }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.deepEqual(harness.router.messages[0].conn.profile, {
      name: 'Misty',
      avatarId: 'red',
      guest: true,
    });
    client.close();
  });

  it('stays guest-only when the server has no login configured', async () => {
    const harness = await startHarness();
    const client = await connect(harness.url);
    client.send(helloMessage({ name: 'Brock', sessionToken: 'good-token' }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.equal(harness.router.messages[0].conn.profile.guest, true);
    assert.equal(harness.router.messages[0].conn.profile.name, 'Brock');
    client.close();
  });

  it('keeps a failing resolver from costing the connection', async () => {
    const harness = await startHarness({
      gateway: {
        resolveAccount: async () => {
          throw new Error('database down');
        },
      },
    });
    const client = await connect(harness.url);
    client.send(helloMessage({ name: 'Gary', sessionToken: 'good-token' }));
    client.send({ v: PROTOCOL_VERSION, t: 'enterLobby' });
    await until(() => harness.router.messages.length === 1);
    assert.equal(harness.router.messages[0].conn.profile.guest, true);
    assert.equal(harness.router.messages[0].conn.profile.name, 'Gary');
    client.close();
  });
});

describe('lobby: registered names', () => {
  /** Lobby whose "database" holds one account, "Ash". */
  function signedInLobby(): LobbyService {
    return new LobbyService(
      { registeredNames: () => new Set(['ash']) },
      new ManualScheduler(),
    );
  }

  it('pushes a guest off a registered name', () => {
    const lobby = signedInLobby();
    const guest = new FakeConnection({ name: 'Ash' });

    const player = lobby.addPlayer(guest);

    assert.equal(player.name, 'Ash 2');
    assert.equal(player.guest, true);
  });

  it('keeps the registered name for the account that owns it', () => {
    const lobby = signedInLobby();
    const owner = new FakeConnection({ name: 'Ash', signedInName: 'Ash' });

    const player = lobby.addPlayer(owner);

    assert.equal(player.name, 'Ash');
    assert.equal(player.guest, false);
  });

  it('refuses to rename a signed-in player', () => {
    const lobby = signedInLobby();
    const owner = new FakeConnection({ name: 'Ash', signedInName: 'Ash' });
    lobby.addPlayer(owner);

    const result = lobby.setProfile(owner, 'Misty', 'red');

    assert.equal(result.ok, false);
  });

  it('lets a guest rename to a free name', () => {
    const lobby = signedInLobby();
    const guest = new FakeConnection({ name: 'Gast' });
    lobby.addPlayer(guest);

    const result = lobby.setProfile(guest, 'Misty', 'blue');

    assert.deepEqual(result, { ok: true, name: 'Misty', avatarId: 'blue' });
  });
});
