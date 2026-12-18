import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sql } from 'drizzle-orm';
import {
  MIGRATIONS_FOLDER,
  resolveMigrationsFolder,
  ServerDatabase,
} from '../src/db/database';
import { UserService } from '../src/auth/user-service';

const here = fileURLToPath(new URL('.', import.meta.url)); // server/test
const serverDir = join(here, '..');

/** Opens an in-memory database with every migration applied. */
function openMigrated(): ServerDatabase {
  const db = ServerDatabase.open(':memory:');
  db.migrate();
  return db;
}

/** Table and index names of a database, sorted. */
function objects(db: ServerDatabase, type: 'table' | 'index'): string[] {
  return db.orm
    .all<{ name: string }>(
      sql`select name from sqlite_master where type = ${type} and name not like 'sqlite_%' order by name`,
    )
    .map((row) => row.name);
}

describe('database migrations', () => {
  it('creates the users and sessions tables from an empty file', () => {
    const db = openMigrated();
    try {
      assert.deepEqual(objects(db, 'table').filter((name) => name !== '__drizzle_migrations'), [
        'sessions',
        'users',
      ]);
      assert.deepEqual(objects(db, 'index'), [
        'sessions_expires_at_idx',
        'sessions_user_id_idx',
        'users_auth_provider_id_key',
        'users_nickname_folded_key',
      ]);
    } finally {
      db.close();
    }
  });

  it('records the applied migrations and is idempotent', () => {
    const db = openMigrated();
    try {
      const applied = db.orm.all<{ hash: string }>(
        sql`select hash from __drizzle_migrations order by created_at`,
      );
      assert.equal(applied.length, 3);
      // A second run finds nothing pending and must not throw.
      db.migrate();
      assert.equal(
        db.orm.all(sql`select id from __drizzle_migrations`).length,
        3,
      );
    } finally {
      db.close();
    }
  });

  it('keeps the data in a file across a reopen (WAL, file layout)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pkmn-db-'));
    const file = join(dir, 'test.db');
    try {
      const first = ServerDatabase.open(file);
      first.migrate();
      new UserService(first.orm, { newId: () => 'user-1' }).create({ nickname: 'Ash' });
      first.close();

      const second = ServerDatabase.open(file);
      second.migrate();
      const user = new UserService(second.orm).findById('user-1');
      assert.equal(user?.nickname, 'Ash');
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves the migrations folder under tsx and with the package as cwd', () => {
    // tsx layout: module is server/src/db/database.ts -> server/drizzle.
    assert.equal(resolveMigrationsFolder(), join(serverDir, MIGRATIONS_FOLDER));
    // Bundled layout: the module sits in dist/ and the package is the cwd.
    const bundled = pathToFileURL(join(serverDir, 'dist', 'main.js'));
    assert.equal(
      resolveMigrationsFolder({ moduleUrl: bundled.href, cwd: serverDir }),
      join(serverDir, MIGRATIONS_FOLDER),
    );
    assert.throws(() => resolveMigrationsFolder({ cwd: tmpdir(), moduleUrl: bundled.href }));
  });
});

describe('database constraints', () => {
  it('cascades session rows when the user is deleted', () => {
    const db = openMigrated();
    try {
      const users = new UserService(db.orm, { newId: () => 'user-1' });
      users.create({ nickname: 'Ash' });
      db.orm.run(
        sql`insert into sessions (id, user_id, expires_at) values ('s1', 'user-1', 1)`,
      );
      users.delete('user-1');
      assert.equal(db.orm.all(sql`select id from sessions`).length, 0);
    } finally {
      db.close();
    }
  });

  it('rejects a second user with the same provider identity', () => {
    const db = openMigrated();
    try {
      const users = new UserService(db.orm);
      users.create({ nickname: 'Ash', provider: 'github', providerUserId: 'gh-1' });
      assert.throws(
        () => users.create({ nickname: 'Misty', provider: 'github', providerUserId: 'gh-1' }),
        /UNIQUE/,
      );
      // The same provider id on another provider is a different identity, and
      // accounts without a provider are not affected by the unique index.
      users.create({ nickname: 'Misty', provider: 'discord', providerUserId: 'gh-1' });
      users.create({ nickname: 'Brock' });
      users.create({ nickname: 'Gary' });
      assert.equal(users.findByNickname('brock')?.nickname, 'Brock');
    } finally {
      db.close();
    }
  });
});
