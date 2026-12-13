import { CODEC_LIMITS, CodecError, WireFormat, decode, encode } from './codec';
import { Message, PROTOCOL_VERSION } from './protocol';

/**
 * The codec spec of W1-B: round-trips one instance of every message type of
 * the protocol (LAN + online) in both wire formats, and checks the decoder
 * limits (docs/multiplayer-server-concept.md, section D).
 */

const v = PROTOCOL_VERSION;

const mon = {
  speciesNum: 6,
  speciesId: 'charizard',
  name: 'Glurak',
  types: ['Fire', 'Flying'],
  moves: ['flamethrower'],
  item: null,
  nature: 'timid',
  ability: 'blaze'
};

const lobbyPlayer = {
  id: 'p1',
  name: 'Ash',
  avatarId: 'red',
  guest: true,
  status: 'searching' as const,
  search: { mode: 'pvp-1v1' as const, format: 'singles' as const, since: 42 }
};

const lobbyRoom = {
  code: 'ABC234',
  ownerId: 'p1',
  ownerName: 'Ash',
  ownerAvatarId: 'red',
  mode: 'coop' as const,
  format: 'doubles' as const,
  seatsTaken: 1,
  seatsTotal: 2,
  state: 'waiting' as const
};

/** One realistic instance of every message type of the protocol. */
const corpus: Record<string, Message> = {
  // client → host (LAN / room session)
  hello: { v, t: 'hello', protocol: v, appVersion: '1.0.0', name: 'Ash', avatarId: 'red', clientId: 'device-1' },
  setTeam: { v, t: 'setTeam', team: [mon] },
  ready: { v, t: 'ready', on: true },
  rematch: { v, t: 'rematch', on: false },
  toLobby: { v, t: 'toLobby' },
  command: {
    v,
    t: 'command',
    battle: '0:1',
    requestId: 'r1',
    answer: { kind: 'commands', cmds: [{ kind: 'move', moveId: 'flamethrower', target: 'o0' }, null] }
  },
  ack: { v, t: 'ack', battle: '1:0', seq: 12 },
  pong: { v, t: 'pong' },
  leave: { v, t: 'leave' },
  tournamentFight: { v, t: 'tournamentFight', round: 2, index: 0 },
  tournamentReport: { v, t: 'tournamentReport', round: 0, index: 3, won: false },
  mgPick: { v, t: 'mgPick', species: 25 },
  mgInput: { v, t: 'mgInput', inputs: [{ button: 'main', kind: 'down' }, { button: 'main', kind: 'up' }] },
  // client → server (online lobby, queue, rooms)
  enterLobby: { v, t: 'enterLobby' },
  leaveLobby: { v, t: 'leaveLobby' },
  setProfile: { v, t: 'setProfile', name: 'Ash', avatarId: 'red' },
  queueJoin: { v, t: 'queueJoin', mode: 'pvp-1v1', format: 'singles', team: [mon] },
  queueLeave: { v, t: 'queueLeave' },
  createRoom: { v, t: 'createRoom', mode: 'coop', format: 'doubles', visibility: 'private' },
  joinRoom: { v, t: 'joinRoom', code: 'ABC234', resumeToken: 'tok-1' },
  closeRoom: { v, t: 'closeRoom', code: 'ABC234' },
  // host → client (LAN / room session)
  welcome: { v, t: 'welcome', sessionId: 's1', seat: 1, resumeToken: 'tok-1' },
  reject: { v, t: 'reject', reason: 'outdated' },
  lobby: {
    v,
    t: 'lobby',
    mode: 'pvp-1v1',
    format: 'singles',
    seats: [
      { seat: 0, peer: null, name: 'Host', avatarId: 'red', teamPreview: null, ready: false, connected: true },
      { seat: 1, peer: 'abc', name: 'Gast', avatarId: 'blue', teamPreview: { count: 2, species: [6, 25], items: ['leftovers', null] }, ready: true, connected: true }
    ]
  },
  teamRejected: { v, t: 'teamRejected', reason: 'Attacke nicht im Lernset.' },
  start: {
    v,
    t: 'start',
    battle: '0:2',
    config: {
      sessionId: 's1',
      mode: 'pvp-1v1',
      format: 'singles',
      seed: 'seed-1',
      seats: [
        { seat: 0, side: 'player', pos: 0, name: 'Host', avatarId: 'red', npc: false },
        { seat: 1, side: 'opponent', pos: 0, name: 'Gast', avatarId: 'blue', npc: false }
      ],
      teams: { 0: [], 1: [] }
    }
  },
  events: {
    v,
    t: 'events',
    fromSeq: 7,
    events: [{ seq: 7, call: { m: 'sendOut', slot: 'p0' }, patch: { log: { key: 'battle.log.goAlone', params: { name: { species: 6, name: 'Glurak' } } } } }]
  },
  request: {
    v,
    t: 'request',
    battle: '0:2',
    request: {
      requestId: 'r1',
      afterSeq: 6,
      kind: 'commands',
      announce: true,
      requests: [{ slot: 'o0', moves: [{ moveId: 'tackle', pp: 35, locked: null }], switches: [1, 2], items: [] }]
    }
  },
  snapshot: { v, t: 'snapshot', battle: '2:1', seq: 30, view: { hp: [] } },
  ping: { v, t: 'ping', seq: 3 },
  runState: { v, t: 'runState', run: { a: 1 }, carry: null },
  tournament: { v, t: 'tournament', state: { entrants: [], rounds: [] } },
  mgStart: {
    v,
    t: 'mgStart',
    config: {
      game: 'dynamo',
      seed: 'mg-seed',
      difficulty: 'normal',
      seats: [
        { seat: 0, slot: 0, species: 25, kind: 'local', name: 'Host', avatarId: 'red' },
        { seat: 1, slot: 1, species: 81, kind: 'remote', name: 'Gast', avatarId: 'blue' }
      ]
    }
  },
  mgFrame: { v, t: 'mgFrame', step: 12, events: [{ kind: 'lampUp', slot: 1, value: 3 }], view: { viewer: 1 } },
  mgEnd: { v, t: 'mgEnd', results: [{ slot: 1, species: 81, score: 90, place: 1 }] },
  // server → client (online lobby, queue, rooms)
  lobbySnapshot: { v, t: 'lobbySnapshot', players: [lobbyPlayer], rooms: [lobbyRoom], rev: 3, queueCounts: { 'pvp-1v1/singles': 2 } },
  lobbyDelta: { v, t: 'lobbyDelta', rev: 4, playersAdded: [lobbyPlayer], roomsRemoved: ['ABC234'] },
  queueStatus: { v, t: 'queueStatus', state: 'searching', mode: 'pvp-1v1', format: 'singles', waitingSince: 123, searchingCount: 2, requeued: true },
  matchFound: {
    v,
    t: 'matchFound',
    roomCode: 'ABC234',
    mode: 'pvp-1v1',
    format: 'singles',
    players: [{ playerId: 'p1', name: 'Ash', avatarId: 'red', side: 'player' }],
    npc: { name: 'Erika', avatarId: 'erika' },
    startsInMs: 5000
  },
  queueError: { v, t: 'queueError', reason: 'team', details: 'Glurak kann Surfer nicht erlernen.' },
  roomCreated: { v, t: 'roomCreated', code: 'ABC234' },
  roomError: { v, t: 'roomError', reason: 'full' },
  serverShutdown: { v, t: 'serverShutdown' }
};

const FORMATS: WireFormat[] = ['msgpack', 'json'];

describe('codec', () => {
  for (const format of FORMATS) {
    it(`round-trips one instance of every message type (${format})`, () => {
      const names = Object.keys(corpus);
      expect(names.length).toBeGreaterThan(40);
      for (const [name, msg] of Object.entries(corpus)) {
        const result = decode(encode(msg, format), format);
        expect({ name, result }).toEqual({ name, result: { ok: true, value: msg } });
      }
    });
  }

  it('rejects a string above maxStrLength when decoding msgpack', () => {
    const bytes = encode({ s: 'a'.repeat(CODEC_LIMITS.maxStrLength + 1) }, 'msgpack');
    const result = decode(bytes, 'msgpack');
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.error).toBeInstanceOf(CodecError);
  });

  it('rejects an array above maxArrayLength when decoding msgpack', () => {
    const bytes = encode({ a: new Array(CODEC_LIMITS.maxArrayLength + 1).fill(1) }, 'msgpack');
    const result = decode(bytes, 'msgpack');
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.error).toBeInstanceOf(CodecError);
  });

  it('rejects a map above maxMapLength when decoding msgpack', () => {
    const obj: Record<string, number> = {};
    for (let i = 0; i <= CODEC_LIMITS.maxMapLength; i++) obj[`k${i}`] = i;
    const result = decode(encode(obj, 'msgpack'), 'msgpack');
    expect(result.ok).toBeFalse();
  });

  it('accepts values exactly at the limits', () => {
    const atLimit = { s: 'a'.repeat(CODEC_LIMITS.maxStrLength), a: new Array(CODEC_LIMITS.maxArrayLength).fill(1) };
    const result = decode(encode(atLimit, 'msgpack'), 'msgpack');
    expect(result).toEqual({ ok: true, value: atLimit });
  });

  it('never throws on malformed input: garbage bytes, empty input, truncated msgpack', () => {
    const garbage = new Uint8Array([0xc1, 0xff, 0x00, 0xfe]);
    for (const format of FORMATS) {
      expect(decode(garbage, format).ok).toBeFalse();
      expect(decode(new Uint8Array(0), format).ok).toBeFalse();
    }
    const truncated = encode(corpus['hello'], 'msgpack').slice(0, 4);
    expect(decode(truncated, 'msgpack').ok).toBeFalse();
  });

  it('decodes json from a text frame string (older builds send JSON text)', () => {
    expect(decode('{"v":' + PROTOCOL_VERSION + ',"t":"pong"}', 'json')).toEqual({ ok: true, value: { v: PROTOCOL_VERSION, t: 'pong' } });
  });

  it('rejects a text string in msgpack format (frames are binary)', () => {
    const result = decode('{"t":"pong"}', 'msgpack');
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.error.phase).toBe('decode');
  });

  it('throws a typed CodecError from encode on a non-encodable value', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    for (const format of FORMATS) {
      try {
        encode(circular, format);
        fail(`expected CodecError (${format})`);
      } catch (e) {
        expect(e).toBeInstanceOf(CodecError);
        expect((e as CodecError).phase).toBe('encode');
      }
    }
  });
});
