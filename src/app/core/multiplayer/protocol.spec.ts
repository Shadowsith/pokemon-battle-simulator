import { decodeMessage, encodeMessage, PROTOCOL_VERSION, Message } from './protocol';
import { BattleEvent, EngineConfig } from '../battle/engine/events';

const roundTrip = (m: Message) => decodeMessage(encodeMessage(m));

const config: EngineConfig = {
  sessionId: 's1',
  mode: 'pvp-1v1',
  format: 'singles',
  seed: 'seed-1',
  seats: [
    { seat: 0, side: 'player', pos: 0, name: 'Host', avatarId: 'red', npc: false },
    { seat: 1, side: 'opponent', pos: 0, name: 'Gast', avatarId: 'blue', npc: false }
  ],
  teams: { 0: [], 1: [] }
};

const event: BattleEvent = { seq: 7, t: 'log', line: 'Los, Glurak!' };

describe('protocol codec', () => {
  it('round-trips every client message', () => {
    const msgs: Message[] = [
      { v: PROTOCOL_VERSION, t: 'hello', protocol: 1, appVersion: '1.0.0', name: 'Ash', avatarId: 'red' },
      { v: PROTOCOL_VERSION, t: 'setTeam', team: [{ speciesId: 'charizard', speciesNum: 6 }] },
      { v: PROTOCOL_VERSION, t: 'ready', on: true },
      {
        v: PROTOCOL_VERSION,
        t: 'command',
        requestId: 'r1',
        slot: 'p0',
        cmd: { kind: 'move', moveId: 'flamethrower', target: 'o0' }
      },
      {
        v: PROTOCOL_VERSION,
        t: 'command',
        requestId: 'r2',
        slot: 'p0',
        cmd: { kind: 'switch', to: 2 }
      },
      { v: PROTOCOL_VERSION, t: 'ack', seq: 12 },
      { v: PROTOCOL_VERSION, t: 'pong' }
    ];
    for (const m of msgs) expect(roundTrip(m)).toEqual(m);
  });

  it('round-trips every host message', () => {
    const msgs: Message[] = [
      { v: PROTOCOL_VERSION, t: 'welcome', sessionId: 's1', seat: 1 },
      { v: PROTOCOL_VERSION, t: 'reject', reason: 'Session ist voll.' },
      {
        v: PROTOCOL_VERSION,
        t: 'lobby',
        mode: 'pvp-1v1',
        format: 'singles',
        seats: [
          {
            seat: 0,
            peer: null,
            name: 'Host',
            avatarId: 'red',
            teamPreview: null,
            ready: false,
            connected: true
          },
          {
            seat: 1,
            peer: 'abc',
            name: 'Gast',
            avatarId: 'blue',
            teamPreview: { count: 2, species: [6, 25], items: ['leftovers', null] },
            ready: true,
            connected: true
          }
        ]
      },
      { v: PROTOCOL_VERSION, t: 'teamRejected', reason: 'Attacke nicht im Lernset.' },
      { v: PROTOCOL_VERSION, t: 'start', config },
      { v: PROTOCOL_VERSION, t: 'events', fromSeq: 7, events: [event] },
      {
        v: PROTOCOL_VERSION,
        t: 'request',
        request: {
          requestId: 'r1',
          kind: 'command',
          slot: 'p0',
          owner: 0,
          options: {
            moves: [{ moveId: 'tackle', pp: 35, disabledReason: null }],
            switches: [1, 2]
          }
        }
      },
      { v: PROTOCOL_VERSION, t: 'snapshot', seq: 30, view: { hp: [] } },
      { v: PROTOCOL_VERSION, t: 'ping', seq: 3 },
      { v: PROTOCOL_VERSION, t: 'runState', run: { a: 1 }, carry: null }
    ];
    for (const m of msgs) expect(roundTrip(m)).toEqual(m);
  });

  it('rejects garbage, wrong version and unknown types', () => {
    expect(decodeMessage(new TextEncoder().encode('not json'))).toBeNull();
    expect(decodeMessage(new TextEncoder().encode('{"v":999,"t":"ping"}'))).toBeNull();
    expect(decodeMessage(new TextEncoder().encode('{"v":1,"t":"explode"}'))).toBeNull();
    expect(decodeMessage(new TextEncoder().encode('[]'))).toBeNull();
  });

  it('rejects structurally invalid messages', () => {
    const bad = (t: string, extra: Record<string, unknown>) =>
      decodeMessage(new TextEncoder().encode(JSON.stringify({ v: PROTOCOL_VERSION, t, ...extra })));
    expect(bad('command', { requestId: 'r', slot: 'x9', cmd: { kind: 'switch', to: 1 } })).toBeNull();
    expect(bad('command', { requestId: 'r', slot: 'p0', cmd: { kind: 'dance' } })).toBeNull();
    expect(bad('welcome', { sessionId: 's', seat: 'one' })).toBeNull();
    expect(bad('lobby', { mode: 'pvp-1v1', format: 'triples', seats: [] })).toBeNull();
    expect(bad('ack', {})).toBeNull();
  });
});
