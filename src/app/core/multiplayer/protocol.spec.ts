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

const event: BattleEvent = {
  seq: 7,
  call: { m: 'sendOut', slot: 'p0' },
  patch: { log: { key: 'battle.log.goAlone', params: { name: { species: 6, name: 'Glurak' } } } }
};

describe('protocol codec', () => {
  it('round-trips every client message', () => {
    const msgs: Message[] = [
      { v: PROTOCOL_VERSION, t: 'hello', protocol: 1, appVersion: '1.0.0', name: 'Ash', avatarId: 'red' },
      { v: PROTOCOL_VERSION, t: 'hello', protocol: 1, appVersion: '1.0.0', name: 'Ash', avatarId: 'red', role: 'player' },
      // An AI agent (agent-mcp) declares its model.
      { v: PROTOCOL_VERSION, t: 'hello', protocol: 1, appVersion: '1.0.0', name: 'Ahsoka', avatarId: 'red', ai: { model: 'Claude Opus 4.5' } },
      {
        v: PROTOCOL_VERSION,
        t: 'hello',
        protocol: 1,
        appVersion: '1.0.0',
        name: 'Zuschauer',
        avatarId: 'blue',
        clientId: 'cl-1',
        role: 'spectator'
      },
      { v: PROTOCOL_VERSION, t: 'setTeam', team: [{ speciesId: 'charizard', speciesNum: 6 }] },
      { v: PROTOCOL_VERSION, t: 'ready', on: true },
      {
        v: PROTOCOL_VERSION,
        t: 'command',
        requestId: 'r1',
        answer: { kind: 'commands', cmds: [{ kind: 'move', moveId: 'flamethrower', target: 'o0' }, null] }
      },
      { v: PROTOCOL_VERSION, t: 'command', requestId: 'r2', answer: { kind: 'commands', cmds: [{ kind: 'switch', to: 2 }] } },
      { v: PROTOCOL_VERSION, t: 'command', requestId: 'r3', answer: { kind: 'pick', partyIdx: 1 } },
      { v: PROTOCOL_VERSION, t: 'command', requestId: 'r4', answer: { kind: 'forfeit' } },
      { v: PROTOCOL_VERSION, t: 'command', battle: '0:1', requestId: 'r5', answer: { kind: 'pick', partyIdx: 0 } },
      { v: PROTOCOL_VERSION, t: 'ack', seq: 12 },
      { v: PROTOCOL_VERSION, t: 'ack', battle: '1:0', seq: 13 },
      { v: PROTOCOL_VERSION, t: 'pong' },
      { v: PROTOCOL_VERSION, t: 'tournamentFight', round: 2, index: 0 },
      { v: PROTOCOL_VERSION, t: 'tournamentReport', round: 0, index: 3, won: false },
      { v: PROTOCOL_VERSION, t: 'mgPick', species: 25 },
      { v: PROTOCOL_VERSION, t: 'mgInput', inputs: [{ button: 'main', kind: 'down' }, { button: 'main', kind: 'up' }] },
      { v: PROTOCOL_VERSION, t: 'resync' },
      { v: PROTOCOL_VERSION, t: 'resync', battle: 'main' }
    ];
    for (const m of msgs) expect(roundTrip(m)).toEqual(m);
  });

  it('round-trips every host message', () => {
    const msgs: Message[] = [
      { v: PROTOCOL_VERSION, t: 'welcome', sessionId: 's1', seat: 1 },
      { v: PROTOCOL_VERSION, t: 'welcome', sessionId: 's1', seat: -1, spectator: true },
      { v: PROTOCOL_VERSION, t: 'reject', reason: 'Session ist voll.' },
      {
        v: PROTOCOL_VERSION,
        t: 'lobby',
        mode: 'pvp-1v1',
        format: 'singles',
        spectators: [{ name: 'Zuschauer', avatarId: 'blue', connected: true }],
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
      { v: PROTOCOL_VERSION, t: 'start', battle: '0:2', config },
      { v: PROTOCOL_VERSION, t: 'events', fromSeq: 7, events: [event] },
      { v: PROTOCOL_VERSION, t: 'events', battle: '0:2', fromSeq: 1, events: [event] },
      {
        v: PROTOCOL_VERSION,
        t: 'request',
        request: {
          requestId: 'r1',
          afterSeq: 6,
          kind: 'commands',
          announce: true,
          requests: [{ slot: 'o0', moves: [{ moveId: 'tackle', pp: 35, locked: null }], switches: [1, 2], items: [] }]
        }
      },
      {
        v: PROTOCOL_VERSION,
        t: 'request',
        request: { requestId: 'r2', afterSeq: 9, kind: 'replacement', slot: 'o1', options: [2] }
      },
      {
        v: PROTOCOL_VERSION,
        t: 'request',
        request: { requestId: 'r3', afterSeq: 11, kind: 'pivot', slot: 'p0', options: [1] }
      },
      { v: PROTOCOL_VERSION, t: 'snapshot', seq: 30, view: { hp: [] } },
      { v: PROTOCOL_VERSION, t: 'snapshot', battle: '2:1', seq: 30, view: { hp: [] } },
      { v: PROTOCOL_VERSION, t: 'ping', seq: 3 },
      { v: PROTOCOL_VERSION, t: 'runState', run: { a: 1 }, carry: null },
      { v: PROTOCOL_VERSION, t: 'tournament', state: { entrants: [], rounds: [] } },
      { v: PROTOCOL_VERSION, t: 'lobby', mode: 'tournament', format: 'doubles', seats: [] },
      { v: PROTOCOL_VERSION, t: 'start', config: { ...config, mode: 'tournament', tournament: { round: 2, index: 0 } } },
      {
        v: PROTOCOL_VERSION,
        t: 'mgStart',
        config: {
          game: 'dynamo',
          seed: 'mg-seed',
          difficulty: 'normal',
          seats: [
            { seat: 0, slot: 0, species: 25, kind: 'local', name: 'Host', avatarId: 'red' },
            { seat: 1, slot: 1, species: 81, kind: 'remote', name: 'Gast', avatarId: 'blue' },
            { seat: -1, slot: 2, species: 100, kind: 'npc', name: '', avatarId: '' },
            { seat: -1, slot: 3, species: 239, kind: 'npc', name: '', avatarId: '' }
          ]
        }
      },
      { v: PROTOCOL_VERSION, t: 'mgFrame', step: 12, events: [{ kind: 'lampUp', slot: 1, value: 3 }], view: { viewer: 1 } },
      { v: PROTOCOL_VERSION, t: 'mgFrame', step: 13, events: [], view: { viewer: 1 } },
      { v: PROTOCOL_VERSION, t: 'mgEnd', results: [{ slot: 1, species: 81, score: 90, place: 1 }] }
    ];
    for (const m of msgs) expect(roundTrip(m)).toEqual(m);
  });

  it('rejects garbage, wrong version and unknown types', () => {
    expect(decodeMessage(new TextEncoder().encode('not json'))).toBeNull();
    expect(decodeMessage(new TextEncoder().encode('{"v":999,"t":"ping"}'))).toBeNull();
    expect(decodeMessage(new TextEncoder().encode('{"v":1,"t":"explode"}'))).toBeNull();
    expect(decodeMessage(new TextEncoder().encode('{"v":1,"t":"ping","seq":1}'))).toBeNull(); // protocol v1 apps
    expect(decodeMessage(new TextEncoder().encode('{"v":2,"t":"ping","seq":1}'))).toBeNull(); // protocol v2 apps
    expect(decodeMessage(new TextEncoder().encode('{"v":5,"t":"ping","seq":1}'))).toBeNull(); // protocol v5 apps (pre-spectator)
    expect(decodeMessage(new TextEncoder().encode('[]'))).toBeNull();
  });

  it('rejects structurally invalid messages', () => {
    const bad = (t: string, extra: Record<string, unknown>) =>
      decodeMessage(new TextEncoder().encode(JSON.stringify({ v: PROTOCOL_VERSION, t, ...extra })));
    expect(bad('command', { requestId: 'r', answer: { kind: 'commands', cmds: [{ kind: 'move', moveId: 'x', target: 'x9' }] } })).toBeNull();
    expect(bad('command', { requestId: 'r', answer: { kind: 'commands', cmds: [{ kind: 'dance' }] } })).toBeNull();
    expect(bad('command', { requestId: 'r', answer: { kind: 'pick' } })).toBeNull();
    expect(bad('request', { request: { requestId: 'r', afterSeq: 1, kind: 'baton', slot: 'o0', options: [-1] } })).toBeNull();
    expect(bad('events', { fromSeq: 1, events: [{ seq: 1, call: { ms: 5 } }] })).toBeNull();
    expect(bad('welcome', { sessionId: 's', seat: 'one' })).toBeNull();
    expect(bad('lobby', { mode: 'pvp-1v1', format: 'triples', seats: [] })).toBeNull();
    expect(bad('ack', {})).toBeNull();
    expect(bad('tournamentReport', { round: 0, index: 1 })).toBeNull();
    expect(bad('tournamentFight', { round: '1', index: 0 })).toBeNull();
    expect(bad('tournament', {})).toBeNull();
    expect(bad('events', { battle: 7, fromSeq: 1, events: [] })).toBeNull();
    expect(bad('start', { battle: 'main' })).toBeNull(); // no config
    expect(bad('ack', { battle: 'x', seq: 'a' })).toBeNull();
    expect(bad('mgPick', {})).toBeNull();
    expect(bad('mgInput', { inputs: [{ button: 'main', kind: 'tap' }] })).toBeNull();
    expect(bad('mgStart', { config: { game: 'dynamo', seed: 's', difficulty: 'impossible', seats: [] } })).toBeNull();
    expect(bad('mgFrame', { step: 1, events: [] })).toBeNull(); // no view
    expect(bad('mgEnd', {})).toBeNull();
    expect(bad('hello', { protocol: 1, appVersion: '1', name: 'A', avatarId: 'red', role: 'x' })).toBeNull();
    expect(bad('welcome', { sessionId: 's', seat: -1, spectator: 'yes' })).toBeNull();
    expect(bad('resync', { battle: 7 })).toBeNull();
  });

  it('rejects a lobby with malformed spectators', () => {
    const bad = (spectators: unknown) =>
      decodeMessage(
        new TextEncoder().encode(
          JSON.stringify({ v: PROTOCOL_VERSION, t: 'lobby', mode: 'pvp-1v1', format: 'singles', seats: [], spectators })
        )
      );
    expect(bad([{ name: 'Z', avatarId: 'blue', connected: true }])).not.toBeNull();
    expect(bad([1])).toBeNull();
    expect(bad([{ name: 'Z', avatarId: 'blue' }])).toBeNull(); // no connected flag
    expect(bad([{ name: 'Z', avatarId: 'blue', connected: 'true' }])).toBeNull();
    expect(bad('Zuschauer')).toBeNull();
    // An absent list is fine (a session without spectators).
    expect(
      decodeMessage(new TextEncoder().encode(JSON.stringify({ v: PROTOCOL_VERSION, t: 'lobby', mode: 'pvp-1v1', format: 'singles', seats: [] })))
    ).not.toBeNull();
  });

  it('round-trips a coop start config with an NPC whose mons carry a nature', () => {
    const npc = {
      avatarId: 'red',
      team: [
        {
          speciesNum: 6,
          name: 'Glurak',
          types: ['Fire', 'Flying'],
          moves: ['flamethrower'],
          item: 'charcoal',
          nature: 'timid' as const
        },
        { speciesNum: 9, name: 'Turtok', types: ['Water'], moves: ['surf'], item: null } // no nature: old host
      ]
    };
    const msg: Message = { v: PROTOCOL_VERSION, t: 'start', config: { ...config, mode: 'coop', npc } };
    expect(roundTrip(msg)).toEqual(msg);
  });

  it('rejects a start config with an invalid NPC nature or a malformed NPC mon', () => {
    const bad = (npc: unknown) =>
      decodeMessage(
        new TextEncoder().encode(
          JSON.stringify({ v: PROTOCOL_VERSION, t: 'start', config: { ...config, mode: 'coop', npc } })
        )
      );
    const mon = { speciesNum: 6, name: 'Glurak', types: ['Fire'], moves: ['flamethrower'], item: null };
    expect(bad({ avatarId: 'red', team: [{ ...mon, nature: 'timid' }] })).not.toBeNull();
    expect(bad({ avatarId: 'red', team: [{ ...mon, nature: 'notanature' }] })).toBeNull();
    expect(bad({ avatarId: 'red', team: [{ ...mon, nature: 42 }] })).toBeNull();
    expect(bad({ avatarId: 'red', team: [{ ...mon, moves: 'flamethrower' }] })).toBeNull();
    expect(bad({ team: [mon] })).toBeNull(); // no avatarId
  });
});
