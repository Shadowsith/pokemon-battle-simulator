import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { ServerDatabase } from '../src/db/database';
import {
  InvalidNicknameError,
  NicknameTakenError,
  UserService,
} from '../src/auth/user-service';

/** Database with migrations applied and a user service with fixed ids. */
function setup() {
  const db = ServerDatabase.open(':memory:');
  db.migrate();
  let counter = 0;
  const users = new UserService(db.orm, {
    now: () => new Date('2027-01-01T00:00:00Z'),
    newId: () => `user-${++counter}`,
  });
  return { db, users };
}

describe('user names', () => {
  it('stores the typed name with its folded form', () => {
    const { db, users } = setup();
    try {
      const user = users.create({ nickname: 'Ash' });
      assert.equal(user.nickname, 'Ash');
      assert.equal(user.nicknameFolded, 'ash');
      assert.equal(user.createdAt.toISOString(), '2027-01-01T00:00:00.000Z');
      assert.equal(user.lastLoginAt, null);
    } finally {
      db.close();
    }
  });

  it('rejects names that break the lobby rules', () => {
    const { db, users } = setup();
    try {
      assert.throws(() => users.create({ nickname: 'a' }), InvalidNicknameError);
      assert.throws(() => users.create({ nickname: 'Ash!' }), InvalidNicknameError);
      assert.throws(() => users.create({ nickname: 'Idiot' }), InvalidNicknameError);
    } finally {
      db.close();
    }
  });

  it('rejects a second account with the same name in another case', () => {
    const { db, users } = setup();
    try {
      users.create({ nickname: 'Ash' });
      assert.throws(() => users.create({ nickname: 'ash' }), NicknameTakenError);
      assert.throws(() => users.create({ nickname: 'ASH' }), NicknameTakenError);
    } finally {
      db.close();
    }
  });

  it('rejects a look-alike name (Cyrillic А instead of Latin A)', () => {
    const { db, users } = setup();
    try {
      users.create({ nickname: 'Ash' });
      assert.throws(() => users.create({ nickname: '\u0410sh' }), NicknameTakenError);
    } finally {
      db.close();
    }
  });

  it('allows a name that only looks similar', () => {
    const { db, users } = setup();
    try {
      users.create({ nickname: 'Ash' });
      assert.equal(users.create({ nickname: 'Ashe' }).nickname, 'Ashe');
      // The check is on the folded form, not a substring: names that merely
      // contain another one stay available.
      assert.equal(users.create({ nickname: 'Ash Ketchum' }).nickname, 'Ash Ketchum');
    } finally {
      db.close();
    }
  });

  it('finds a name independent of case and reports it as taken', () => {
    const { db, users } = setup();
    try {
      users.create({ nickname: 'Misty' });
      assert.equal(users.findByNickname('MISTY')?.nickname, 'Misty');
      assert.equal(users.isNicknameTaken('misty'), true);
      assert.equal(users.isNicknameTaken('Brock'), false);
      assert.equal(users.findByNickname('Brock'), undefined);
    } finally {
      db.close();
    }
  });

  it('keeps the unique index as the last line of defence', () => {
    const { db, users } = setup();
    try {
      users.create({ nickname: 'Gary' });
      // Bypassing the service must not be able to duplicate a name either.
      assert.throws(
        () =>
          db.orm.run(
            sql`insert into users (id, nickname, nickname_folded, created_at) values ('x', 'GARY', 'gary', 0)`,
          ),
        // Drizzle wraps the driver error, so the SQLite message sits in `cause`.
        (err: unknown) =>
          err instanceof Error &&
          /UNIQUE constraint failed: users\.nickname_folded/.test(
            `${err.message} ${String(err.cause)}`,
          ),
      );
    } finally {
      db.close();
    }
  });
});

describe('user lookups', () => {
  it('resolves a provider identity and records the last login', () => {
    const { db, users } = setup();
    try {
      const created = users.create({
        nickname: 'Brock',
        provider: 'discord',
        providerUserId: 'discord-42',
      });
      assert.equal(users.findByProvider('discord', 'discord-42')?.id, created.id);
      assert.equal(users.findByProvider('google', 'discord-42'), undefined);

      users.touchLogin(created.id);
      assert.equal(
        users.findById(created.id)?.lastLoginAt?.toISOString(),
        '2027-01-01T00:00:00.000Z',
      );
    } finally {
      db.close();
    }
  });

  it('frees the name again when the account is deleted', () => {
    const { db, users } = setup();
    try {
      const user = users.create({ nickname: 'Sabrina' });
      users.delete(user.id);
      assert.equal(users.isNicknameTaken('sabrina'), false);
      assert.equal(users.create({ nickname: 'Sabrina' }).nickname, 'Sabrina');
    } finally {
      db.close();
    }
  });
});
