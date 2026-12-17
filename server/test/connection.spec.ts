import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Connection, type ConnectionSocket } from '../src/connection';
import type { ServerMessage } from '../src/contracts';
import { decode } from '../../src/app/core/multiplayer/codec';

interface SentFrame {
  data: string | Uint8Array;
  options?: { binary?: boolean };
}

class FakeSocket implements ConnectionSocket {
  readonly sent: SentFrame[] = [];
  closed: { code: number; reason: string } | undefined;

  send(data: string | Uint8Array, options?: { binary?: boolean }): void {
    this.sent.push({ data, options });
  }

  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }
}

function makeConnection(format: 'msgpack' | 'json' = 'msgpack'): { conn: Connection; socket: FakeSocket } {
  const socket = new FakeSocket();
  return { conn: new Connection(socket, 'c-1', '203.0.113.7', format), socket };
}

describe('Connection', () => {
  it('starts with a default guest profile and no clientId', () => {
    const { conn } = makeConnection();
    assert.equal(conn.id, 'c-1');
    assert.equal(conn.ip, '203.0.113.7');
    assert.equal(conn.clientId, undefined);
    assert.deepEqual(conn.profile, { name: '', avatarId: '', guest: true });
  });

  it('completeHello applies the identity of an accepted hello', () => {
    const { conn } = makeConnection();
    conn.completeHello('device-42', { name: 'Ash', avatarId: 'trainer-3', guest: true });
    assert.equal(conn.clientId, 'device-42');
    assert.deepEqual(conn.profile, { name: 'Ash', avatarId: 'trainer-3', guest: true });
  });

  it('updateProfile renames and re-skins, keeping guest and ai from the hello', () => {
    const { conn } = makeConnection();
    conn.completeHello('device-42', { name: 'Red', avatarId: 'red', guest: true, ai: { model: 'm' } });
    conn.updateProfile('Leaf', 'leaf');
    assert.deepEqual(conn.profile, { name: 'Leaf', avatarId: 'leaf', guest: true, ai: { model: 'm' } });
  });

  it('sends msgpack as a binary frame', () => {
    const { conn, socket } = makeConnection('msgpack');
    const msg: ServerMessage = { v: 6, t: 'welcome', sessionId: 's-1', seat: 0 };
    conn.send(msg);
    assert.equal(socket.sent.length, 1);
    assert.deepEqual(socket.sent[0].options, { binary: true });
    const decoded = decode(socket.sent[0].data as Uint8Array, 'msgpack');
    assert.deepEqual(decoded.ok ? decoded.value : undefined, msg);
  });

  it('sends json as a text frame', () => {
    const { conn, socket } = makeConnection('json');
    const msg: ServerMessage = { v: 6, t: 'reject', reason: 'outdated' };
    conn.send(msg);
    assert.equal(socket.sent.length, 1);
    assert.equal(socket.sent[0].options, undefined);
    assert.equal(socket.sent[0].data, JSON.stringify(msg));
  });

  it('closes with the given code and truncates long reasons safely', () => {
    const { conn, socket } = makeConnection();
    conn.close(1008, 'x'.repeat(500));
    assert.equal(socket.closed?.code, 1008);
    assert.ok((socket.closed?.reason.length ?? 0) <= 100);
    conn.close(1000, 'normal');
    assert.equal(socket.closed.code, 1000);
    assert.equal(socket.closed.reason, 'normal');
  });

  it('swallows encode failures instead of throwing', () => {
    const { conn, socket } = makeConnection('msgpack');
    const cyclic: Record<string, unknown> = { t: 'welcome' };
    cyclic['self'] = cyclic;
    assert.doesNotThrow(() => conn.send(cyclic as never));
    assert.equal(socket.sent.length, 0);
  });
});
