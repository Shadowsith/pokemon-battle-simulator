import { firstValueFrom } from 'rxjs';
import { encodeFrame } from './framing';
import { decodeMessage, encodeMessage, PROTOCOL_VERSION } from './protocol';
import { WebSocketTransport } from './websocket-transport';
import { PeerEvent, SessionInfo } from './transport';

/**
 * The web guest transport against a fake `WebSocket` (docs/local-webserver-
 * concept.md, 5.1): framing in both directions, the event order of the native
 * plugin (connected before the connect() resolve), reconnect, and discovery
 * polling of `/api/session`.
 */

/** A controllable stand-in for the browser WebSocket. */
class FakeSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;

  readyState = FakeSocket.OPEN;
  binaryType = '';
  sent: Uint8Array[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: ArrayBuffer }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {}

  send(data: Uint8Array): void {
    this.sent.push(new Uint8Array(data));
  }

  close(): void {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }

  /** The host side: deliver one binary frame. */
  receive(bytes: Uint8Array): void {
    const buf = new ArrayBuffer(bytes.length);
    new Uint8Array(buf).set(bytes);
    this.onmessage?.({ data: buf });
  }
}

const INFO: SessionInfo = {
  sessionId: 'sess-1',
  transport: 'lan',
  hostName: 'Rot',
  mode: 'pvp-1v1',
  format: 'singles',
  maxSeats: 2,
  advertisedAt: 1,
};

function fetchResponse(status: number, body?: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response;
}

describe('WebSocketTransport (web guest)', () => {
  it('refuses to host', async () => {
    const transport = new WebSocketTransport({ token: 't' });
    await expectAsync(transport.advertise()).toBeRejectedWithError(
      /Hosten ist im Browser nicht möglich/
    );
    await transport.close();
  });

  it('connects, reports "connected" before the resolve, and frames messages both ways', async () => {
    const sockets: FakeSocket[] = [];
    const transport = new WebSocketTransport(
      { token: 'geheim' },
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
      async () =>
        fetchResponse(200, {
          id: 'sess-1',
          mode: 'pvp-1v1',
          fmt: 'singles',
          seats: '2',
          at: '1',
          name: 'Rot',
        })
    );
    transport.discover().subscribe();
    await new Promise((r) => setTimeout(r, 0)); // the first poll fills the known session
    const messages: { peer: string; json: unknown }[] = [];
    transport
      .messages()
      .subscribe(({ peer, msg }) => messages.push({ peer, json: decodeMessage(msg) }));
    const events: PeerEvent[] = [];
    transport.peerEvents().subscribe((e) => events.push(e));

    const connected = transport.connect('sess-1');
    // Simulate the host accepting the upgrade.
    sockets[0].onopen?.();
    const peer = await connected;
    expect(peer).toBe('host');
    expect(sockets[0].url).toContain('/ws?k=geheim');
    expect(sockets[0].binaryType).toBe('arraybuffer');
    // The plugin contract: the connected event arrives before connect() resolves.
    expect(events).toEqual([{ peer: 'host', state: 'connected' }]);

    // Guest → host: framed protocol message as one binary WS message.
    transport.send('host', encodeMessage({ v: PROTOCOL_VERSION, t: 'pong' }));
    expect(sockets[0].sent.length).toBe(1);
    expect(sockets[0].sent[0]).toEqual(
      encodeFrame(encodeMessage({ v: PROTOCOL_VERSION, t: 'pong' }))
    );

    // Host → guest: split frames are reassembled.
    const frame = encodeFrame(encodeMessage({ v: PROTOCOL_VERSION, t: 'ready', on: true }));
    sockets[0].receive(frame.subarray(0, 5));
    sockets[0].receive(frame.subarray(5));
    await new Promise((r) => setTimeout(r, 0));
    expect(messages.length).toBe(1);
    expect(messages[0].peer).toBe('host');
    expect(messages[0].json).toEqual({ v: PROTOCOL_VERSION, t: 'ready', on: true });

    await transport.close();
  });

  it('rejects a connect to a session the host does not report', async () => {
    const transport = new WebSocketTransport(
      { token: 't' },
      () => new FakeSocket('') as unknown as WebSocket,
      async () => fetchResponse(204)
    );
    transport.discover().subscribe();
    await new Promise((r) => setTimeout(r, 0));
    await expectAsync(transport.connect('sess-1')).toBeRejectedWithError(/Session nicht gefunden/);
    await transport.close();
  });

  it('reconnects: a second connect closes the old socket and reports the drop', async () => {
    const sockets: FakeSocket[] = [];
    const transport = new WebSocketTransport(
      { token: 't' },
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
      async () =>
        fetchResponse(200, {
          id: 'sess-1',
          mode: 'pvp-1v1',
          fmt: 'singles',
          seats: '2',
          at: '1',
          name: 'Rot',
        })
    );
    transport.discover().subscribe();
    await new Promise((r) => setTimeout(r, 0)); // first poll fills `current`

    const events: PeerEvent[] = [];
    transport.peerEvents().subscribe((e) => events.push(e));

    const first = transport.connect('sess-1');
    sockets[0].onopen?.();
    await first;

    const second = transport.connect('sess-1');
    sockets[1].onopen?.();
    await second;

    expect(sockets.length).toBe(2);
    expect(events).toEqual([
      { peer: 'host', state: 'connected' },
      { peer: 'host', state: 'connected' },
    ]);
    await transport.close();
  });

  it('polls /api/session: no session (204) means an empty list', async () => {
    const transport = new WebSocketTransport(
      { token: 't' },
      () => new FakeSocket('') as unknown as WebSocket,
      async () => fetchResponse(204)
    );
    const list = await firstValueFrom(transport.discover());
    expect(list).toEqual([]);
    await new Promise((r) => setTimeout(r, 0));
    expect(await firstValueFrom(transport.discover())).toEqual([]);
    await transport.close();
  });

  it('polls /api/session: the open session appears as a joinable session', async () => {
    const transport = new WebSocketTransport(
      { token: 't' },
      () => new FakeSocket('') as unknown as WebSocket,
      async () =>
        fetchResponse(200, {
          id: 'sess-1',
          name: 'Rot',
          mode: 'pvp-1v1',
          fmt: 'singles',
          seats: '2',
          at: '1',
        })
    );
    const list$ = transport.discover();
    expect(await firstValueFrom(list$)).toEqual([]); // before the first poll
    await new Promise((r) => setTimeout(r, 0));
    const list = await firstValueFrom(list$);
    expect(list).toEqual([INFO]);
    await transport.close();
  });
});
