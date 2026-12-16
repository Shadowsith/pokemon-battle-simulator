import type { BattleFormat } from '../battle/battle-format';
import { trainerLabel } from '../models/trainer.model';
import { SettingsService } from '../services/settings.service';
import type { LobbyPlayer, LobbyRoom } from './protocol-online';
import { PROTOCOL_VERSION } from './protocol';
import { MemoryTokenStorage, ResumeTokenStore } from './resume-token-store';
import { ServerTransport, type ServerTransportOptions } from './server-transport';
import {
  OnlineRoomHandoff,
  OnlineSessionService,
} from './online-session.service';
import type { OnlineSessionApi } from '../../pages/multiplayer/online-lobby/online-session.api';

/**
 * `OnlineSessionService` against a fake WebSocket behind the transport
 * (through the `createTransport` seam): the lobby snapshot / delta state by
 * `rev` with the re-sync on a gap, the queue state machine including the
 * 3-minute prompt, room create / join with the team handoff to the session
 * facade, the matchmaking handoff without client teams, reconnection and the
 * error surfaces. The spec also proves the class satisfies the page's
 * `OnlineSessionApi` exactly (the W3-C contract).
 */

/** A controllable stand-in for the browser WebSocket (text frames, json wire format). */
class FakeSocket {
  readyState: number = WebSocket.CONNECTING;
  binaryType = '';
  readonly sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  /** The socket never opens (a server that is down). */
  failNow = false;

  constructor() {
    queueMicrotask(() => {
      if (this.failNow) {
        this.readyState = WebSocket.CLOSED;
        this.onerror?.();
        this.onclose?.();
      } else {
        this.readyState = WebSocket.OPEN;
        this.onopen?.();
      }
    });
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.onclose?.();
  }

  drop(): void {
    this.readyState = WebSocket.CLOSED;
    this.onclose?.();
  }

  /** The server side: deliver one json message. */
  receive(msg: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

/** One-shot timer queue the specs drive by hand. */
class ManualScheduler {
  private readonly entries: { fn: () => void; cancel: () => void }[] = [];

  schedule(delayMs: number, fn: () => void): () => void {
    const entry = { fn, cancel: () => {
      const index = this.entries.indexOf(entry);
      if (index >= 0) this.entries.splice(index, 1);
    } };
    this.entries.push(entry);
    return entry.cancel;
  }

  runNext(): void {
    this.entries.shift()?.fn();
  }
}

/** The service with its transport seam opened to the fakes. */
class TestOnlineSession extends OnlineSessionService {
  readonly sockets: FakeSocket[] = [];
  readonly scheduler = new ManualScheduler();
  readonly tokenStore = new ResumeTokenStore(new MemoryTokenStorage());
  readonly handoffs: OnlineRoomHandoff[] = [];
  readonly statuses: string[] = [];
  reconnected = 0;
  /** Sockets fail instead of opening (a server that is down). */
  failDials = false;

  protected override createTransport(): ServerTransport {
    const options: ServerTransportOptions = {
      url: 'ws://test:8787',
      wireFormat: 'json',
      appVersion: '0.0.0',
      name: 'Rot',
      avatarId: 'red',
      tokens: this.tokenStore,
      openSocket: () => {
        const socket = new FakeSocket();
        if (this.failDials) socket.failNow = true;
        this.sockets.push(socket);
        return socket as unknown as WebSocket;
      },
      schedule: (delayMs, fn) => this.scheduler.schedule(delayMs, fn),
      random: () => 0,
      onState: (state) => {
        this.statuses.push(state);
        this.status.set(state);
      },
      onReconnected: () => {
        this.reconnected++;
        this.enterLobby(); // the real transport wires this to the lobby re-subscribe
      },
    };
    return new ServerTransport(options);
  }

  /** The current socket (the newest connection). */
  socket(): FakeSocket {
    return this.sockets.at(-1)!;
  }

  /** Every decoded message the (fake) server has received, across sockets. */
  sentAll(): Record<string, unknown>[] {
    return this.sockets.flatMap((socket) =>
      socket.sent.map((frame) => JSON.parse(frame) as Record<string, unknown>)
    );
  }

  sentTypes(): string[] {
    return this.sentAll().map((m) => m['t'] as string);
  }

  reply(msg: Record<string, unknown>): void {
    this.socket().receive(msg);
  }
}

function player(id: string, over: Partial<LobbyPlayer> = {}): LobbyPlayer {
  return { id, name: id, avatarId: 'red', guest: true, status: 'lobby', ...over };
}

function room(code: string, over: Partial<LobbyRoom> = {}): LobbyRoom {
  return {
    code,
    ownerId: 'p1',
    ownerName: 'Rot',
    ownerAvatarId: 'red',
    mode: 'pvp-1v1',
    format: 'singles',
    seatsTaken: 1,
    seatsTotal: 2,
    state: 'waiting',
    ...over,
  };
}

const TEAM = [{ name: 'Glurak', moves: ['Flammenwurf'] }];

/** Flushes the microtask chains (promise continuations of the service). */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Waits until the (fake) server has received a message of type `t` (the room session loads lazily). */
async function untilSent(service: TestOnlineSession, t: string, tries = 50): Promise<void> {
  for (let i = 0; i < tries && !service.sentTypes().includes(t); i++) await tick();
}

/** The settings keys the profile reads; each spec starts without them. */
const PROFILE_KEYS = ['pbs.settings.onlineName', 'pbs.settings.trainerAvatar'];

describe('OnlineSessionService', () => {
  const saved = new Map<string, string | null>();
  beforeEach(() => {
    for (const key of PROFILE_KEYS) {
      saved.set(key, localStorage.getItem(key));
      localStorage.removeItem(key);
    }
  });
  afterEach(() => {
    for (const [key, value] of saved) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  });

  it('satisfies the page contract (compile-time check)', () => {
    const api: OnlineSessionApi = new OnlineSessionService();
    expect(typeof api.connect).toBe('function');
    expect(api.status()).toBe('offline');
  });

  it('connects, subscribes to the lobby and applies the snapshot', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    expect(service.status()).toBe('online');
    expect(service.statuses).toEqual(['connecting', 'online']);
    expect(service.sentTypes()).toEqual(['hello', 'enterLobby']);
    expect(service.profile()).toEqual({ name: trainerLabel('red'), avatarId: 'red' });
    service.reply({
      v: PROTOCOL_VERSION,
      t: 'lobbySnapshot',
      players: [player('p1'), player('p2', { status: 'searching' })],
      rooms: [room('AAAAAA'), room('BBBBBB', { state: 'running' }), room('CCCCCC', { state: 'full' })],
      rev: 5,
      queueCounts: { 'pvp-1v1/singles': 2 },
    });
    expect(service.players().map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(service.openRooms().map((r) => r.code)).toEqual(['AAAAAA', 'CCCCCC']);
    expect(service.runningRooms().map((r) => r.code)).toEqual(['BBBBBB']);
    expect(service.queueCounts()).toEqual({ 'pvp-1v1/singles': 2 });
    expect(service.lastError()).toBeNull();
  });

  it('applies lobby deltas by rev', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [player('p1')], rooms: [room('AAAAAA')], rev: 5, queueCounts: {} });
    service.reply({
      v: PROTOCOL_VERSION,
      t: 'lobbyDelta',
      rev: 6,
      playersAdded: [player('p3')],
      playersUpdated: [player('p1', { status: 'battle' })],
      roomsAdded: [room('DDDDDD')],
      roomsUpdated: [room('AAAAAA', { seatsTaken: 2, state: 'full' })],
    });
    expect(service.players().map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(service.players()[0]!.status).toBe('battle');
    expect(service.openRooms().map((r) => r.code)).toEqual(['AAAAAA', 'DDDDDD']);
    // Removals ride along in the next delta.
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbyDelta', rev: 7, playersRemoved: ['p3'], roomsRemoved: ['AAAAAA'] });
    expect(service.players().map((p) => p.id)).toEqual(['p1']);
    expect(service.openRooms().map((r) => r.code)).toEqual(['DDDDDD']);
  });

  it('re-enters the lobby on a revision gap (fresh snapshot wins)', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [player('p1')], rooms: [], rev: 5, queueCounts: {} });
    // A gap (6 was lost): rev 8 must trigger the resync, not the delta.
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbyDelta', rev: 8, playersAdded: [player('p9')] });
    expect(service.players().map((p) => p.id)).toEqual(['p1']); // nothing applied
    const enterLobbies = service.sentTypes().filter((t) => t === 'enterLobby').length;
    expect(enterLobbies).toBe(2); // connect + the resync
    // The fresh snapshot replaces everything.
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [player('p8')], rooms: [], rev: 9, queueCounts: {} });
    expect(service.players().map((p) => p.id)).toEqual(['p8']);
    // And the delta stream continues from there.
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbyDelta', rev: 10, playersAdded: [player('p7')] });
    expect(service.players().map((p) => p.id)).toEqual(['p8', 'p7']);
  });

  it('tracks the random battle search, the prompt and keepSearching', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.joinQueue('coop', 'doubles', TEAM);
    await tick();
    expect(service.sentTypes()).toContain('queueJoin');
    expect(service.queue()?.mode).toBe('coop');
    service.reply({
      v: PROTOCOL_VERSION,
      t: 'queueStatus',
      state: 'searching',
      mode: 'coop',
      format: 'doubles',
      waitingSince: 1234,
      searchingCount: 2,
    });
    expect(service.queue()).toEqual({ mode: 'coop', format: 'doubles', since: 1234, prompt: false });
    // The 3-minute prompt.
    service.reply({ v: PROTOCOL_VERSION, t: 'queueStatus', state: 'searching', mode: 'coop', format: 'doubles', prompt: true });
    expect(service.queue()?.prompt).toBe(true);
    service.keepSearching();
    expect(service.queue()?.prompt).toBe(false);
    // Leaving the queue ends the search.
    service.leaveQueue();
    expect(service.queue()).toBeNull();
    expect(service.sentTypes()).toContain('queueLeave');
  });

  it('ends the search with the timeout message and surfaces queue errors', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({ v: PROTOCOL_VERSION, t: 'queueStatus', state: 'timeout' });
    expect(service.queue()).toBeNull();
    expect(service.lastError()).toEqual({ key: 'onlineLobby.error.searchTimeout' });
    service.reply({ v: PROTOCOL_VERSION, t: 'queueError', reason: 'team', details: 'Glurak kann Surfer nicht erlernen.' });
    expect(service.lastError()).toEqual({
      key: 'onlineLobby.error.teamDetails',
      params: { details: 'Glurak kann Surfer nicht erlernen.' },
    });
    service.reply({ v: PROTOCOL_VERSION, t: 'queueError', reason: 'busy' });
    expect(service.lastError()).toEqual({ key: 'onlineLobby.error.busy' });
  });

  it('creates a room, sends the team, readies up and hands the room over', async () => {
    const service = new TestOnlineSession();
    service.registerHandoff((room) => service.handoffs.push(room));
    await service.connect();
    const created = service.createRoom({ mode: 'pvp-1v1', format: 'singles', visibility: 'private' }, TEAM);
    await untilSent(service, 'createRoom');
    service.reply({ v: PROTOCOL_VERSION, t: 'roomCreated', code: 'AB2CD3' });
    await untilSent(service, 'joinRoom'); // the room session joins by code
    service.reply({ v: PROTOCOL_VERSION, t: 'welcome', sessionId: 'AB2CD3', seat: 1, resumeToken: 'tok-1' });
    await expectAsync(created).toBeResolvedTo('AB2CD3');
    const types = service.sentTypes();
    expect(types).toContain('setTeam');
    expect(types).toContain('ready');
    const setTeam = service.sentAll().find((m) => m['t'] === 'setTeam')!;
    expect(setTeam['team']).toEqual(TEAM);
    expect(service.handoffs.length).toBe(1);
    expect(service.handoffs[0]!.seat).toBe(1);
    expect(service.handoffs[0]!.team).toEqual(TEAM);
    // The resume token is persisted for the reattach.
    expect(service.tokenStore.loadRoom()).toEqual({ code: 'AB2CD3', resumeToken: 'tok-1' });
  });

  it('joins a room by code with the picked team', async () => {
    const service = new TestOnlineSession();
    service.registerHandoff((room) => service.handoffs.push(room));
    await service.connect();
    const joined = service.joinRoom('XY7XY7', TEAM);
    await untilSent(service, 'joinRoom');
    const joinRoom = service.sentAll().find((m) => m['t'] === 'joinRoom')!;
    expect(joinRoom['code']).toBe('XY7XY7');
    service.reply({ v: PROTOCOL_VERSION, t: 'welcome', sessionId: 'XY7XY7', seat: 2, resumeToken: 'tok-2' });
    await joined;
    await tick();
    expect(service.sentTypes()).toContain('setTeam');
    expect(service.sentTypes()).toContain('ready');
    expect(service.handoffs[0]!.seat).toBe(2);
  });

  it('hands a found match over without client teams (the server holds them)', async () => {
    const service = new TestOnlineSession();
    service.registerHandoff((room) => service.handoffs.push(room));
    await service.connect();
    service.joinQueue('pvp-1v1', 'singles', TEAM);
    await tick();
    service.reply({
      v: PROTOCOL_VERSION,
      t: 'matchFound',
      roomCode: 'MF9MF9',
      mode: 'pvp-1v1',
      format: 'singles',
      players: [
        { playerId: 'p1', name: 'Rot', avatarId: 'red', side: 'player' },
        { playerId: 'p2', name: 'Blau', avatarId: 'blue', side: 'opponent' },
      ],
      startsInMs: 5000,
    });
    expect(service.queue()).toBeNull();
    await untilSent(service, 'joinRoom');
    service.reply({ v: PROTOCOL_VERSION, t: 'welcome', sessionId: 'MF9MF9', seat: 1, resumeToken: 'tok-3' });
    await tick();
    expect(service.handoffs.length).toBe(1);
    expect(service.handoffs[0]!.team).toBeNull();
    // A matchmaking match never sends a team or a ready from this client.
    expect(service.sentTypes()).not.toContain('setTeam');
    expect(service.sentTypes()).not.toContain('ready');
  });

  it('closes the previous room session before entering a new one (one room at a time)', async () => {
    const service = new TestOnlineSession();
    service.registerHandoff((room) => service.handoffs.push(room));
    await service.connect();
    const first = service.joinRoom('AAAAAA', TEAM);
    await untilSent(service, 'joinRoom');
    service.reply({ v: PROTOCOL_VERSION, t: 'welcome', sessionId: 'AAAAAA', seat: 1, resumeToken: 't1' });
    await first;
    const second = service.joinRoom('BBBBBB', TEAM);
    await untilSent(service, 'leave');
    await untilSent(service, 'joinRoom');
    // The first room session left cleanly (a leave, then the new joinRoom).
    service.reply({ v: PROTOCOL_VERSION, t: 'welcome', sessionId: 'BBBBBB', seat: 1, resumeToken: 't2' });
    await second;
    expect(service.handoffs.length).toBe(2);
  });

  it('surfaces room errors as German text', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'full' });
    expect(service.lastError()).toEqual({ key: 'onlineLobby.error.full' });
    // A failing createRoom surfaces through its promise too.
    const created = service.createRoom({ mode: 'pvp-1v1', format: 'singles', visibility: 'public' }, TEAM);
    await untilSent(service, 'createRoom');
    service.reply({ v: PROTOCOL_VERSION, t: 'roomError', reason: 'limit' });
    await expectAsync(created).toBeRejected();
    expect(service.lastError()).toEqual({ key: 'onlineLobby.error.roomLimit' });
  });

  it('reconnects after a drop and re-enters the lobby', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [player('p1')], rooms: [], rev: 1, queueCounts: {} });
    expect(service.players().length).toBe(1);
    service.socket().drop();
    expect(service.status()).toBe('reconnecting');
    service.scheduler.runNext();
    await tick();
    expect(service.status()).toBe('online');
    expect(service.reconnected).toBe(1);
    // The lobby re-subscribes: a fresh snapshot (also fixing any rev gap).
    expect(service.sentTypes().filter((t) => t === 'enterLobby').length).toBe(2);
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [], rooms: [], rev: 9, queueCounts: {} });
    expect(service.players()).toEqual([]);
  });

  it('setProfile sends the change while online', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.setProfile('Erika', 'erika');
    expect(service.profile()).toEqual({ name: 'Erika', avatarId: 'erika' });
    const setProfile = service.sentAll().find((m) => m['t'] === 'setProfile')!;
    expect(setProfile['name']).toBe('Erika');
    expect(setProfile['avatarId']).toBe('erika');
  });

  it('takes the profile from the settings: own online name, else the sprite label', () => {
    const settings = new SettingsService();
    settings.setTrainerAvatar('cynthia');
    const service = new TestOnlineSession(settings);
    expect(service.profile()).toEqual({ name: trainerLabel('cynthia'), avatarId: 'cynthia' });
    settings.setOnlineName('Champ_99');
    expect(service.profile()).toEqual({ name: 'Champ_99', avatarId: 'cynthia' });
    settings.setOnlineName('');
    expect(service.profile().name).toBe(trainerLabel('cynthia'));
  });

  it('setProfile stores name and sprite in the settings', async () => {
    const settings = new SettingsService();
    const service = new TestOnlineSession(settings);
    await service.connect();
    service.setProfile('Erika', 'erika');
    expect(settings.onlineName()).toBe('Erika');
    expect(settings.trainerAvatar()).toBe('erika');
  });

  it('syncProfile sends only a profile that changed since it was last sent', async () => {
    const settings = new SettingsService();
    const service = new TestOnlineSession(settings);
    await service.connect();
    settings.setOnlineName('Neuer Name');
    service.syncProfile();
    service.syncProfile();
    const sent = service.sentAll().filter((m) => m['t'] === 'setProfile');
    expect(sent.length).toBe(1);
    expect(sent[0]['name']).toBe('Neuer Name');
  });

  it('marks the own lobby entry by the snapshot selfId', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({
      v: PROTOCOL_VERSION,
      t: 'lobbySnapshot',
      players: [player('p1', { name: 'Red' }), player('p2', { name: 'Red 2' })],
      rooms: [],
      rev: 1,
      queueCounts: {},
      selfId: 'p2',
    });
    expect(service.selfId()).toBe('p2');
  });

  it('without selfId it matches the own entry by sprite and (suffixed) name', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({
      v: PROTOCOL_VERSION,
      t: 'lobbySnapshot',
      players: [player('p1', { name: 'Red', avatarId: 'blue' }), player('p2', { name: 'Red 2' })],
      rooms: [],
      rev: 1,
      queueCounts: {},
    });
    expect(service.selfId()).toBe('p2');
  });

  it('disconnect closes the connection and clears the lobby state', async () => {
    const service = new TestOnlineSession();
    await service.connect();
    service.reply({ v: PROTOCOL_VERSION, t: 'lobbySnapshot', players: [player('p1')], rooms: [room('AAAAAA')], rev: 1, queueCounts: { 'coop/doubles': 1 } });
    service.disconnect();
    expect(service.status()).toBe('offline');
    expect(service.players()).toEqual([]);
    expect(service.openRooms()).toEqual([]);
    expect(service.runningRooms()).toEqual([]);
    expect(service.queueCounts()).toEqual({});
    expect(service.socket().readyState).toBe(WebSocket.CLOSED);
    // A later connect opens a fresh connection.
    await service.connect();
    expect(service.status()).toBe('online');
  });

  it('connect surfaces the connection failure and keeps retrying', async () => {
    const service = new TestOnlineSession();
    service.failDials = true; // the server is down
    await expectAsync(service.connect()).toBeRejected();
    expect(service.lastError()).toEqual({ key: 'onlineLobby.error.noConnection' });
    // The transport keeps its own retry loop (status, not a dead end).
    expect(service.status()).toBe('reconnecting');
    // It comes back: the next attempt succeeds and the lobby re-subscribes.
    service.failDials = false;
    service.scheduler.runNext();
    await tick();
    expect(service.status()).toBe('online');
    expect(service.sentTypes().filter((t) => t === 'enterLobby').length).toBe(1);
  });
});
