import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ServerDatabase } from '../src/db/database';
import { InvalidTokenError, MIN_SECRET_LENGTH, SessionTokens } from '../src/auth/jwt';
import { UserService } from '../src/auth/user-service';
import { SessionService } from '../src/auth/session-service';

const SECRET = 'a-test-secret-with-at-least-32-characters';
const OTHER_SECRET = 'another-secret-with-at-least-32-characters';

/** Database with migrations plus one user, and a session service on top. */
function setup(options: { now?: () => Date; ttlMs?: number } = {}) {
  const db = ServerDatabase.open(':memory:');
  db.migrate();
  const users = new UserService(db.orm, { newId: () => 'user-1' });
  users.create({ nickname: 'Ash' });
  const tokens = new SessionTokens(SECRET);
  const sessions = new SessionService(db.orm, tokens, {
    now: options.now,
    ttlMs: options.ttlMs,
    newId: (() => {
      let counter = 0;
      return () => `session-${++counter}`;
    })(),
  });
  return { db, users, tokens, sessions };
}

describe('session tokens (JWT)', () => {
  it('round-trips the claims it was signed with', async () => {
    const tokens = new SessionTokens(SECRET);
    const issuedAt = new Date('2027-01-01T10:00:00Z');
    const expiresAt = new Date('2027-01-31T10:00:00Z');
    const token = await tokens.sign({
      userId: 'user-1',
      sessionId: 'session-1',
      issuedAt,
      expiresAt,
    });
    const claims = await tokens.verify(token);
    assert.equal(claims.userId, 'user-1');
    assert.equal(claims.sessionId, 'session-1');
    assert.equal(claims.expiresAt.toISOString(), expiresAt.toISOString());
    assert.equal(claims.issuedAt.toISOString(), issuedAt.toISOString());
  });

  it('rejects a token signed with another secret', async () => {
    const token = await new SessionTokens(OTHER_SECRET).sign({
      userId: 'user-1',
      sessionId: 'session-1',
      issuedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await assert.rejects(() => new SessionTokens(SECRET).verify(token), InvalidTokenError);
  });

  it('rejects a tampered payload', async () => {
    const tokens = new SessionTokens(SECRET);
    const token = await tokens.sign({
      userId: 'user-1',
      sessionId: 'session-1',
      issuedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8'));
    claims.sub = 'user-2';
    const forged = [
      header,
      Buffer.from(JSON.stringify(claims)).toString('base64url'),
      signature,
    ].join('.');
    await assert.rejects(() => tokens.verify(forged), InvalidTokenError);
  });

  it('rejects an expired token', async () => {
    const tokens = new SessionTokens(SECRET);
    const token = await tokens.sign({
      userId: 'user-1',
      sessionId: 'session-1',
      issuedAt: new Date(Date.now() - 120_000),
      expiresAt: new Date(Date.now() - 60_000),
    });
    await assert.rejects(() => tokens.verify(token), InvalidTokenError);
  });

  it('refuses a secret that is too short', () => {
    assert.throws(() => new SessionTokens('short'), /at least 32 characters/);
    assert.doesNotThrow(() => new SessionTokens('x'.repeat(MIN_SECRET_LENGTH)));
  });
});

describe('session service', () => {
  it('issues a token whose row is verifiable', async () => {
    const { db, sessions } = setup();
    try {
      const { token, session } = await sessions.issue('user-1');
      assert.equal(session.userId, 'user-1');
      const verified = await sessions.verify(token);
      assert.equal(verified?.userId, 'user-1');
      assert.equal(verified?.sessionId, session.id);
    } finally {
      db.close();
    }
  });

  it('rejects a revoked session even though the JWT is still valid', async () => {
    const { db, sessions } = setup();
    try {
      const { token, session } = await sessions.issue('user-1');
      sessions.revoke(session.id);
      assert.equal(await sessions.verify(token), undefined);
    } finally {
      db.close();
    }
  });

  it('revokes every session of a user', async () => {
    const { db, sessions } = setup();
    try {
      const first = await sessions.issue('user-1');
      const second = await sessions.issue('user-1');
      sessions.revokeAllForUser('user-1');
      assert.equal(await sessions.verify(first.token), undefined);
      assert.equal(await sessions.verify(second.token), undefined);
      assert.equal(sessions.listForUser('user-1').every((row) => row.revokedAt !== null), true);
    } finally {
      db.close();
    }
  });

  it('rejects a session after its expiry', async () => {
    let current = new Date('2027-01-01T00:00:00Z');
    const { db, sessions } = setup({ now: () => current, ttlMs: 60_000 });
    try {
      const { token } = await sessions.issue('user-1');
      assert.notEqual(await sessions.verify(token), undefined);
      current = new Date('2027-01-01T00:02:00Z');
      assert.equal(await sessions.verify(token), undefined);
    } finally {
      db.close();
    }
  });

  it('rejects a token that expired before it was stored', async () => {
    const { db, sessions } = setup({ ttlMs: -1000 });
    try {
      const { token } = await sessions.issue('user-1');
      assert.equal(await sessions.verify(token), undefined);
    } finally {
      db.close();
    }
  });

  it('rejects garbage and empty tokens', async () => {
    const { db, sessions } = setup();
    try {
      assert.equal(await sessions.verify(''), undefined);
      assert.equal(await sessions.verify('not.a.token'), undefined);
    } finally {
      db.close();
    }
  });

  it('sweeps expired rows and keeps the live ones', async () => {
    let current = new Date('2027-01-01T00:00:00Z');
    const { db, sessions } = setup({ now: () => current, ttlMs: 60_000 });
    try {
      await sessions.issue('user-1');
      current = new Date('2027-01-01T00:02:00Z');
      await sessions.issue('user-1');
      assert.equal(sessions.deleteExpired(), 1);
      assert.equal(sessions.listForUser('user-1').length, 1);
    } finally {
      db.close();
    }
  });
});
