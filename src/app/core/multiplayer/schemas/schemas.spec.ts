import { PROTOCOL_VERSION, ClientMessage } from '../protocol';
import { parseClientMessage } from './index';

/**
 * The schema spec of W1-B: one valid instance of every client → server
 * message parses, and hostile input (unknown type, missing or wrongly typed
 * fields, over-long strings, extra keys including `__proto__`) is rejected —
 * docs/multiplayer-server-concept.md, "Anti-cheat and integrity" layer 4.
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

/** One valid instance of every client → server message type. */
const corpus: Record<string, ClientMessage> = {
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
  mgInput: { v, t: 'mgInput', inputs: [{ button: 'main', kind: 'down' }] },
  enterLobby: { v, t: 'enterLobby' },
  leaveLobby: { v, t: 'leaveLobby' },
  setProfile: { v, t: 'setProfile', name: 'Ash', avatarId: 'red' },
  queueJoin: { v, t: 'queueJoin', mode: 'pvp-1v1', format: 'singles', team: [mon] },
  queueLeave: { v, t: 'queueLeave' },
  createRoom: { v, t: 'createRoom', mode: 'coop', format: 'doubles', visibility: 'private' },
  joinRoom: { v, t: 'joinRoom', code: 'ABC234', resumeToken: 'tok-1' },
  closeRoom: { v, t: 'closeRoom', code: 'ABC234' }
};

describe('client message schemas', () => {
  it('parses one valid instance of every client → server message type', () => {
    expect(Object.keys(corpus).length).toBe(21);
    for (const [name, msg] of Object.entries(corpus)) {
      const result = parseClientMessage(msg);
      expect({ name, result }).toEqual({ name, result: { ok: true, msg } });
    }
  });

  it('parses an item engine command (bag action) in a commands answer', () => {
    const withItem = parseClientMessage({
      v,
      t: 'command',
      requestId: 'r1',
      answer: { kind: 'commands', cmds: [{ kind: 'item', itemId: 'potion', target: 0 }] }
    });
    expect(withItem).toEqual({
      ok: true,
      msg: { v, t: 'command', requestId: 'r1', answer: { kind: 'commands', cmds: [{ kind: 'item', itemId: 'potion', target: 0 }] } }
    });
    const withMove = parseClientMessage({
      v,
      t: 'command',
      requestId: 'r1',
      answer: { kind: 'commands', cmds: [{ kind: 'item', itemId: 'ether', target: 2, moveId: 'tackle' }] }
    });
    expect(withMove.ok).toBeTrue();
    // missing itemId or an out-of-range target is rejected
    expect(
      parseClientMessage({ v, t: 'command', requestId: 'r1', answer: { kind: 'commands', cmds: [{ kind: 'item', target: 0 }] } }).ok
    ).toBeFalse();
    expect(
      parseClientMessage({
        v,
        t: 'command',
        requestId: 'r1',
        answer: { kind: 'commands', cmds: [{ kind: 'item', itemId: 'potion', target: 9 }] }
      }).ok
    ).toBeFalse();
  });

  it('returns a fresh object, not the input', () => {
    const input = { ...corpus['pong'] };
    const result = parseClientMessage(input);
    expect(result).toEqual({ ok: true, msg: corpus['pong'] });
    if (result.ok) expect(result.msg).not.toBe(input);
  });

  it('rejects an unknown message type', () => {
    const result = parseClientMessage({ v, t: 'explode' });
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
  });

  it('rejects non-object input', () => {
    for (const bad of ['pong', 42, null, [], true]) {
      expect(parseClientMessage(bad).ok).toBeFalse();
    }
  });

  it('rejects a missing field', () => {
    expect(parseClientMessage({ v, t: 'ack' }).ok).toBeFalse(); // no seq
    expect(parseClientMessage({ v, t: 'command', requestId: 'r1' }).ok).toBeFalse(); // no answer
    expect(parseClientMessage({ v, t: 'hello', protocol: v, appVersion: '1.0.0', name: 'Ash' }).ok).toBeFalse(); // no avatarId
    expect(parseClientMessage({ v, t: 'joinRoom' }).ok).toBeFalse(); // no code
    expect(parseClientMessage({ v, t: 'queueJoin', mode: 'pvp-1v1', format: 'singles' }).ok).toBeFalse(); // no team
  });

  it('rejects a wrongly typed field', () => {
    expect(parseClientMessage({ v, t: 'ack', seq: 'a' }).ok).toBeFalse();
    expect(parseClientMessage({ v, t: 'ready', on: 'yes' }).ok).toBeFalse();
    expect(parseClientMessage({ v, t: 'mgPick', species: '25' }).ok).toBeFalse();
    expect(parseClientMessage({ v: '6', t: 'pong' }).ok).toBeFalse();
    expect(
      parseClientMessage({ v, t: 'command', requestId: 'r1', answer: { kind: 'commands', cmds: [{ kind: 'dance' }] } }).ok
    ).toBeFalse();
    expect(parseClientMessage({ v, t: 'queueJoin', mode: 'pvp-3v3', format: 'singles', team: [] }).ok).toBeFalse();
  });

  it('accepts the 2 vs 2 online mode for rooms', () => {
    expect(parseClientMessage({ v, t: 'createRoom', mode: 'pvp-2v2', format: 'doubles', visibility: 'public' }).ok).toBeTrue();
  });

  it('accepts an AI hello only with a usable model label', () => {
    const hello = { v, t: 'hello', protocol: v, appVersion: '1.0.0', name: 'Ahsoka', avatarId: 'red' };
    const parsed = parseClientMessage({ ...hello, ai: { model: '  Claude Opus 4.5 ' } });
    expect(parsed.ok).toBeTrue();
    // Trimmed by the schema, so the server sees one clean label.
    if (parsed.ok) expect((parsed.msg as { ai?: { model: string } }).ai).toEqual({ model: 'Claude Opus 4.5' });
    expect(parseClientMessage({ ...hello, ai: { model: ' ' } }).ok).toBeFalse();
    expect(parseClientMessage({ ...hello, ai: { model: 'm'.repeat(49) } }).ok).toBeFalse();
    expect(parseClientMessage({ ...hello, ai: {} }).ok).toBeFalse();
    expect(parseClientMessage({ ...hello, ai: 'Claude' }).ok).toBeFalse();
  });

  it('rejects fractional and out-of-range numbers', () => {
    expect(parseClientMessage({ v: 1.5, t: 'pong' }).ok).toBeFalse();
    expect(parseClientMessage({ v, t: 'ack', seq: 1.5 }).ok).toBeFalse();
    expect(
      parseClientMessage({ v, t: 'command', requestId: 'r1', answer: { kind: 'pick', partyIdx: 9 } }).ok
    ).toBeFalse();
    expect(parseClientMessage({ v, t: 'tournamentFight', round: 99, index: 0 }).ok).toBeFalse();
  });

  it('rejects an over-long string', () => {
    expect(parseClientMessage({ v, t: 'setProfile', name: 'a'.repeat(33), avatarId: 'red' }).ok).toBeFalse();
    expect(parseClientMessage({ v, t: 'joinRoom', code: 'A'.repeat(17) }).ok).toBeFalse();
    expect(
      parseClientMessage({ v, t: 'command', requestId: 'r'.repeat(65), answer: { kind: 'forfeit' } }).ok
    ).toBeFalse();
    expect(parseClientMessage({ v, t: 'hello', protocol: v, appVersion: '1'.repeat(33), name: 'Ash', avatarId: 'red' }).ok).toBeFalse();
  });

  it('rejects oversized team payloads structurally', () => {
    const team = new Array(7).fill(mon);
    expect(parseClientMessage({ v, t: 'setTeam', team }).ok).toBeFalse();
    expect(parseClientMessage({ v, t: 'setTeam', team: [{ speciesNum: 6 }] }).ok).toBeFalse(); // no speciesId
    expect(parseClientMessage({ v, t: 'setTeam', team: [{ ...mon, speciesId: 'c'.repeat(33) }] }).ok).toBeFalse();
    expect(parseClientMessage({ v, t: 'setTeam', team: [{ ...mon, moves: ['flamethrower', 'surf'] }] }).ok).toBeTrue();
  });

  it('drops extra keys, including __proto__ (via JSON.parse), from the output', () => {
    // JSON.parse makes "__proto__" an own property, the shape a hostile payload has on the wire.
    const input = JSON.parse(`{"v":${v},"t":"pong","extra":"keep out","__proto__":{"polluted":true},"constructor":{"a":1}}`);
    const result = parseClientMessage(input);
    expect(result.ok).toBeTrue();
    if (!result.ok) return;
    expect(result.msg).toEqual({ v, t: 'pong' });
    expect((result.msg as unknown as Record<string, unknown>)['polluted']).toBeUndefined();
    expect((result.msg as unknown as Record<string, unknown>)['extra']).toBeUndefined();
    expect(Object.getPrototypeOf(result.msg)).toBe(Object.prototype);
  });

  it('drops a __proto__ key nested inside a team', () => {
    const input = JSON.parse(
      `{"v":${v},"t":"setTeam","team":[{"speciesNum":6,"speciesId":"charizard","__proto__":{"polluted":true},"evil":1}]}`
    );
    const result = parseClientMessage(input);
    expect(result.ok).toBeTrue();
    if (!result.ok) return;
    expect(result.msg).toEqual({ v, t: 'setTeam', team: [{ speciesNum: 6, speciesId: 'charizard' }] });
    expect((result.msg as unknown as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});
