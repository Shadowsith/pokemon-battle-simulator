import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRootLogger,
  formatLogLine,
  ServerLogger,
  setRootLogger,
} from '../src/logger';

/** Collects formatted lines; one entry per `write` call, without line breaks. */
class LineCollector {
  readonly lines: string[] = [];

  write(line: string): void {
    this.lines.push(line.endsWith('\n') ? line.slice(0, -1) : line);
  }
}

function collectingLogger(level: 'debug' | 'info' | 'warn' | 'error' = 'info') {
  const collector = new LineCollector();
  const root = createRootLogger({ level, format: 'pretty', destination: collector });
  return { collector, log: ServerLogger.for('Room', root) };
}

describe('logger line format', () => {
  it('writes [ts] [LEVEL] [Class.method] msg k=v', () => {
    const { collector, log } = collectingLogger();
    log.info('createRoom', 'room created', { room: 'K7XQ2M', mode: 'pvp', seats: 2 });
    assert.equal(collector.lines.length, 1);
    assert.match(
      collector.lines[0],
      /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[INFO\] \[Room\.createRoom\] room created room=K7XQ2M mode=pvp seats=2$/,
    );
  });

  it('quotes context values with spaces', () => {
    const { collector, log } = collectingLogger();
    log.warn('validate', 'team rejected', { reason: 'Glurak kann Surfer nicht erlernen' });
    assert.match(
      collector.lines[0],
      /\[WARN\] \[Room\.validate\] team rejected reason="Glurak kann Surfer nicht erlernen"$/,
    );
  });

  it('formats the level of every method', () => {
    const { collector, log } = collectingLogger('debug');
    log.debug('m', 'd');
    log.info('m', 'i');
    log.warn('m', 'w');
    log.error('m', 'e');
    const levels = collector.lines.map((line) => /^\[[^\]]+\] \[(\w+)\]/.exec(line)?.[1]);
    assert.deepEqual(levels, ['DEBUG', 'INFO', 'WARN', 'ERROR']);
  });

  it('indents the error stack on following lines', () => {
    const line = formatLogLine({
      time: '2026-12-13T01:00:00.000Z',
      level: 50,
      cls: 'Room',
      method: 'applyCommand',
      msg: 'command failed',
      err: { message: 'TypeError: bad target', stack: 'TypeError: bad target\n    at Room.applyCommand (room.ts:1)' },
    });
    const [head, ...rest] = line.split('\n');
    assert.match(head, /^\[2026-12-13T01:00:00\.000Z\] \[ERROR\] \[Room\.applyCommand\] command failed/);
    assert.equal(rest.length, 2);
    assert.ok(rest.every((part) => part.startsWith('    ')));
  });
});

describe('logger redaction', () => {
  it('never writes resumeToken, token or team', () => {
    const { collector, log } = collectingLogger();
    log.info('attach', 'seat reattached', {
      resumeToken: 'secret-resume-token',
      token: 'secret-token',
      team: [{ species: 'glurak' }],
      seat: 1,
    });
    const line = collector.lines[0];
    assert.ok(!line.includes('secret'), `leaked secret in: ${line}`);
    assert.ok(!line.includes('glurak'), `leaked team in: ${line}`);
    assert.match(line, /resumeToken=\[Redacted\]/);
    assert.match(line, /token=\[Redacted\]/);
    assert.match(line, /team=\[Redacted\]/);
    assert.match(line, /seat=1$/);
  });

  it('redacts nested resume tokens', () => {
    const { collector, log } = collectingLogger();
    log.info('join', 'reattach', { conn: { resumeToken: 'nested-secret' } });
    const line = collector.lines[0];
    assert.ok(!line.includes('nested-secret'), `leaked nested token in: ${line}`);
    assert.match(line, /resumeToken/);
  });

  it('redacts sensitive keys two levels deep', () => {
    const { collector, log } = collectingLogger();
    log.info('attach', 'seat reattached', {
      conn: { auth: { resumeToken: 'two-level-secret', token: 'two-level-token' }, peer: 'p1' },
      seat: 1,
    });
    const line = collector.lines[0];
    assert.ok(!line.includes('two-level'), `leaked nested secret in: ${line}`);
    assert.ok(line.includes('"resumeToken":"[Redacted]"'), `missing redaction in: ${line}`);
    assert.ok(line.includes('"token":"[Redacted]"'), `missing redaction in: ${line}`);
    assert.match(line, /seat=1$/);
  });

  it('redacts sensitive keys three levels deep, including a team', () => {
    const { collector, log } = collectingLogger();
    log.info('setTeam', 'team received', {
      room: { conn: { auth: { team: [{ species: 'glurak' }], token: 'three-level-token' } } },
    });
    const line = collector.lines[0];
    assert.ok(!line.includes('three-level-token'), `leaked deep token in: ${line}`);
    assert.ok(!line.includes('glurak'), `leaked deep team in: ${line}`);
    assert.ok(line.includes('"token":"[Redacted]"'), `missing redaction in: ${line}`);
    assert.ok(line.includes('"team":"[Redacted]"'), `missing redaction in: ${line}`);
  });

  it('redacts inside arrays and survives cyclic context objects', () => {
    const { collector, log } = collectingLogger();
    const cyclic: Record<string, unknown> = { conns: [{ auth: { resumeToken: 'cyclic-secret' } }] };
    cyclic['self'] = cyclic;
    log.info('broadcast', 'sent', cyclic);
    const line = collector.lines[0];
    assert.ok(!line.includes('cyclic-secret'), `leaked cyclic token in: ${line}`);
    assert.ok(line.includes('"resumeToken":"[Redacted]"'), `missing redaction in: ${line}`);
  });

  it('does not mutate the caller\'s context object', () => {
    const { log } = collectingLogger();
    const ctx = { conn: { auth: { resumeToken: 'original-secret' } } };
    log.info('join', 'reattach', ctx);
    assert.equal((ctx.conn as { auth: { resumeToken: string } }).auth.resumeToken, 'original-secret');
  });
});

describe('root logger configuration', () => {
  it('emits JSON lines when format is json', () => {
    const collector = new LineCollector();
    const root = createRootLogger({ level: 'info', format: 'json', destination: collector });
    ServerLogger.for('Room', root).info('join', 'player joined', { room: 'K7XQ2M' });
    const parsed = JSON.parse(collector.lines[0]) as Record<string, unknown>;
    assert.equal(parsed['cls'], 'Room');
    assert.equal(parsed['method'], 'join');
    assert.equal(parsed['msg'], 'player joined');
    assert.equal(parsed['room'], 'K7XQ2M');
    assert.equal(parsed['level'], 30);
  });

  it('drops debug lines below the configured level', () => {
    const { collector, log } = collectingLogger('info');
    log.debug('tick', 'dropped');
    log.info('tick', 'kept');
    assert.equal(collector.lines.length, 1);
    assert.match(collector.lines[0], /\[INFO\]/);
  });

  it('uses the process root set with setRootLogger', () => {
    const collector = new LineCollector();
    setRootLogger(createRootLogger({ level: 'info', format: 'pretty', destination: collector }));
    ServerLogger.for('RoomManager').info('createRoom', 'room created', { room: 'ABC123' });
    assert.equal(collector.lines.length, 1);
    assert.match(collector.lines[0], /\[RoomManager\.createRoom\] room created room=ABC123$/);
  });
});
