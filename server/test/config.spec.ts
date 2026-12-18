import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, loadConfig } from '../src/config';

describe('config defaults', () => {
  it('fills every default when the environment is empty', () => {
    const config = loadConfig({});
    assert.equal(config.port, 8787);
    assert.equal(config.host, '0.0.0.0');
    assert.equal(config.logLevel, 'info');
    assert.equal(config.logFormat, 'pretty');
    assert.equal(config.wireFormat, 'msgpack');
    assert.deepEqual(config.allowedOrigins, []);
    assert.deepEqual(config.trustedProxies, []);
    assert.equal(config.dataDir, undefined);
    assert.equal(config.databaseFile, 'data/pkmn-clash.db');
    assert.equal(config.jwtSecret, undefined);
    assert.equal(config.debugClient, false);
    assert.deepEqual(config.limits, {
      maxPayload: 65536,
      maxConnections: 1000,
      maxConnectionsPerIp: 8,
      helloTimeoutMs: 10000,
      idleRoomMs: 600000,
      finishedRoomMs: 120000,
      maxRooms: 500,
      maxBufferedBytes: 1048576,
    });
  });

  it('parses ports and comma lists and trims entries', () => {
    const config = loadConfig({
      PORT: '9000',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'debug',
      LOG_FORMAT: 'json',
      WIRE_FORMAT: 'json',
      ALLOWED_ORIGINS: 'https://play.example.org, https://app.example.org',
      TRUSTED_PROXIES: '10.0.0.1,10.0.0.2',
      MAX_CONNECTIONS_PER_IP: '4',
      HELLO_TIMEOUT_MS: '5000',
    });
    assert.equal(config.port, 9000);
    assert.equal(config.host, '127.0.0.1');
    assert.equal(config.logLevel, 'debug');
    assert.equal(config.logFormat, 'json');
    assert.equal(config.wireFormat, 'json');
    assert.deepEqual(config.allowedOrigins, ['https://play.example.org', 'https://app.example.org']);
    assert.deepEqual(config.trustedProxies, ['10.0.0.1', '10.0.0.2']);
    assert.equal(config.limits.maxConnectionsPerIp, 4);
    assert.equal(config.limits.helloTimeoutMs, 5000);
  });

  it('returns a deeply frozen config', () => {
    const config = loadConfig({});
    assert.ok(Object.isFrozen(config));
    assert.ok(Object.isFrozen(config.limits));
    assert.ok(Object.isFrozen(config.allowedOrigins));
  });
});

describe('config validation', () => {
  it('rejects a non-numeric PORT', () => {
    assert.throws(() => loadConfig({ PORT: 'achtundachtzig' }), ConfigError);
  });

  it('rejects a PORT outside the port range', () => {
    assert.throws(() => loadConfig({ PORT: '99999' }), ConfigError);
    assert.throws(() => loadConfig({ PORT: '-1' }), ConfigError);
  });

  it('rejects an empty or whitespace-only PORT instead of parsing it as 0', () => {
    assert.throws(() => loadConfig({ PORT: '' }), ConfigError);
    assert.throws(() => loadConfig({ PORT: '   ' }), ConfigError);
    assert.throws(() => loadConfig({ MAX_PAYLOAD: '' }), ConfigError);
  });

  it('rejects hex and exponential number strings', () => {
    assert.throws(() => loadConfig({ PORT: '0x10' }), ConfigError);
    assert.throws(() => loadConfig({ PORT: '1e3' }), ConfigError);
    assert.throws(() => loadConfig({ HELLO_TIMEOUT_MS: '0x10' }), ConfigError);
  });

  it('still accepts a padded digit string', () => {
    const config = loadConfig({ PORT: ' 9000 ' });
    assert.equal(config.port, 9000);
  });

  it('lists the offending variable in the error', () => {
    try {
      loadConfig({ LOG_LEVEL: 'loud' });
      assert.fail('expected ConfigError');
    } catch (err) {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /LOG_LEVEL/);
    }
  });

  it('rejects an unknown wire format', () => {
    assert.throws(() => loadConfig({ WIRE_FORMAT: 'xml' }), ConfigError);
  });

  it('parses DEBUG_CLIENT as a boolean flag', () => {
    for (const on of ['true', 'TRUE', '1', 'yes', ' on ']) assert.equal(loadConfig({ DEBUG_CLIENT: on }).debugClient, true, on);
    for (const off of ['false', '0', 'no', 'off', '', '  ']) assert.equal(loadConfig({ DEBUG_CLIENT: off }).debugClient, false, off);
    assert.throws(() => loadConfig({ DEBUG_CLIENT: 'maybe' }), /DEBUG_CLIENT/);
  });

  it('rejects a non-numeric limit', () => {
    assert.throws(() => loadConfig({ MAX_PAYLOAD: 'huge' }), ConfigError);
  });

  it('takes DATABASE_FILE as given and falls back on an empty value', () => {
    assert.equal(loadConfig({ DATABASE_FILE: '/app/var/pkmn.db' }).databaseFile, '/app/var/pkmn.db');
    assert.equal(loadConfig({ DATABASE_FILE: '  ' }).databaseFile, 'data/pkmn-clash.db');
    assert.equal(loadConfig({ DATABASE_FILE: ':memory:' }).databaseFile, ':memory:');
  });

  it('requires a JWT secret of at least 32 characters when one is set', () => {
    const secret = 'a'.repeat(32);
    assert.equal(loadConfig({ JWT_SECRET: secret }).jwtSecret, secret);
    assert.equal(loadConfig({ JWT_SECRET: '' }).jwtSecret, undefined);
    assert.throws(() => loadConfig({ JWT_SECRET: 'a'.repeat(31) }), /JWT_SECRET/);
  });
});
