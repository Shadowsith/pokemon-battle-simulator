import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ServerDatabase } from '../src/db/database';
import { SessionTokens } from '../src/auth/jwt';
import { SessionService } from '../src/auth/session-service';
import { UserService } from '../src/auth/user-service';
import { OAuthError, OAuthService } from '../src/auth/oauth-service';
import { sql } from 'drizzle-orm';
import type { FetchLike } from '../src/auth/oauth-service';

const SECRET = 'a-test-secret-with-at-least-32-characters';
const PUBLIC_URL = 'https://clash.example.org';
const APP_ORIGIN = 'https://app.example.org';

/** A fake provider: answers the token and user-info calls with fixed bodies. */
function fakeProvider(input: {
  userId?: string;
  name?: string;
  /** Records the requests so a spec can assert on them. */
  calls?: { url: string; init?: RequestInit }[];
  tokenStatus?: number;
} = {}): FetchLike {
  return async (url, init) => {
    input.calls?.push({ url, init });
    if (url.includes('token')) {
      const status = input.tokenStatus ?? 200;
      return new Response(
        status === 200 ? JSON.stringify({ access_token: 'provider-token' }) : '{}',
        { status, headers: { 'content-type': 'application/json' } },
      );
    }
    // Both shapes the providers use: `sub` (OIDC) and `id` (GitHub, Discord).
    const userId = input.userId ?? 'provider-user-1';
    return new Response(JSON.stringify({ sub: userId, id: userId, name: input.name ?? 'Ash' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

function setup(
  options: {
    fetch?: FetchLike;
    now?: () => number;
    providers?: ('google' | 'github' | 'discord' | 'twitch' | 'microsoft' | 'reddit')[];
    name?: string;
  } = {},
) {
  const db = ServerDatabase.open(':memory:');
  db.migrate();
  const users = new UserService(db.orm);
  const sessions = new SessionService(db.orm, new SessionTokens(SECRET));
  const providerIds = options.providers ?? ['github'];
  const providers = Object.fromEntries(
    providerIds.map((id) => [id, { clientId: `${id}-client`, clientSecret: `${id}-secret` }]),
  );
  const oauth = new OAuthService(users, sessions, {
    providers,
    publicUrl: PUBLIC_URL,
    allowedReturnOrigins: [APP_ORIGIN],
    fetch: options.fetch ?? fakeProvider({ name: options.name }),
    now: options.now,
  });
  return { db, users, sessions, oauth };
}

/** Runs a full login: start → complete; returns the hand-off code. */
async function login(
  oauth: OAuthService,
  returnTo = `${APP_ORIGIN}/`,
  provider: 'github' | 'twitch' | 'reddit' = 'github',
): Promise<{ code: string; redirectUrl: string }> {
  const authorizeUrl = oauth.start(provider, returnTo);
  const state = new URL(authorizeUrl).searchParams.get('state');
  assert.ok(state);
  const completed = await oauth.complete({ provider, code: 'auth-code', state });
  const code = new URL(completed.redirectUrl).searchParams.get('auth_code');
  assert.ok(code);
  return { code, redirectUrl: completed.redirectUrl };
}

describe('oauth start', () => {
  it('builds the provider URL with state, PKCE and the registered redirect URI', () => {
    const { db, oauth } = setup();
    try {
      const url = new URL(oauth.start('github', `${APP_ORIGIN}/`));
      assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize');
      assert.equal(url.searchParams.get('client_id'), 'github-client');
      assert.equal(url.searchParams.get('redirect_uri'), `${PUBLIC_URL}/auth/github/callback`);
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
      assert.ok((url.searchParams.get('state') ?? '').length >= 20);
      assert.equal(url.searchParams.get('scope'), 'read:user');
    } finally {
      db.close();
    }
  });

  it('lists only the configured providers', () => {
    const { db, oauth } = setup({ providers: ['google', 'discord'] });
    try {
      assert.deepEqual(
        oauth.availableProviders().map((provider) => provider.id),
        ['google', 'discord'],
      );
      assert.equal(oauth.enabled, true);
    } finally {
      db.close();
    }
  });

  it('refuses a provider without credentials', () => {
    const { db, oauth } = setup({ providers: ['github'] });
    try {
      assert.throws(() => oauth.start('discord', `${APP_ORIGIN}/`), OAuthError);
    } finally {
      db.close();
    }
  });

  it('replaces a return URL from a foreign origin with the server origin', async () => {
    const { db, oauth } = setup();
    try {
      const authorizeUrl = oauth.start('github', 'https://evil.example.org/collect');
      const state = new URL(authorizeUrl).searchParams.get('state');
      assert.ok(state);
      const completed = await oauth.complete({ provider: 'github', code: 'c', state });
      assert.ok(completed.redirectUrl.startsWith(`${PUBLIC_URL}/`)
        || completed.redirectUrl.startsWith(PUBLIC_URL));
      assert.equal(completed.redirectUrl.includes('evil.example.org'), false);
    } finally {
      db.close();
    }
  });
});

describe('oauth complete', () => {
  it('creates the account, opens a session and hands over a one-time code', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const { db, users, oauth } = setup({ fetch: fakeProvider({ name: 'Ash', calls }) });
    try {
      const { code, redirectUrl } = await login(oauth);
      assert.ok(redirectUrl.startsWith(`${APP_ORIGIN}/`));
      const account = users.findByProvider('github', 'provider-user-1');
      assert.equal(account?.nickname, 'Ash');

      const exchanged = oauth.exchange(code);
      assert.equal(exchanged?.user.id, account?.id);
      // The token is a real session: it verifies against the session service.
      const claims = await oauth.sessions.verify(exchanged!.token);
      assert.equal(claims?.userId, account?.id);

      // The provider access token was used exactly once for the user info and
      // is not stored anywhere.
      assert.equal(calls.length, 2);
      const headers = calls[1]?.init?.headers as Record<string, string> | undefined;
      assert.equal(headers?.['authorization'], 'Bearer provider-token');
    } finally {
      db.close();
    }
  });

  it('uses the exchange code only once', async () => {
    const { db, oauth } = setup();
    try {
      const { code } = await login(oauth);
      assert.notEqual(oauth.exchange(code), undefined);
      assert.equal(oauth.exchange(code), undefined);
    } finally {
      db.close();
    }
  });

  it('rejects a reused or unknown state', async () => {
    const { db, oauth } = setup();
    try {
      const authorizeUrl = oauth.start('github', `${APP_ORIGIN}/`);
      const state = new URL(authorizeUrl).searchParams.get('state');
      assert.ok(state);
      await oauth.complete({ provider: 'github', code: 'c', state });
      await assert.rejects(
        () => oauth.complete({ provider: 'github', code: 'c', state }),
        /unknown or reused state/,
      );
      await assert.rejects(
        () => oauth.complete({ provider: 'github', code: 'c', state: 'nope' }),
        /unknown or reused state/,
      );
    } finally {
      db.close();
    }
  });

  it('builds the Twitch URL without PKCE and the Microsoft URL with it', () => {
    const { db, oauth } = setup({ providers: ['twitch', 'microsoft'] });
    try {
      const twitch = new URL(oauth.start('twitch', `${APP_ORIGIN}/`));
      assert.equal(twitch.origin + twitch.pathname, 'https://id.twitch.tv/oauth2/authorize');
      assert.equal(twitch.searchParams.get('code_challenge_method'), null);
      assert.equal(twitch.searchParams.get('scope'), 'openid');
      const microsoft = new URL(oauth.start('microsoft', `${APP_ORIGIN}/`));
      assert.equal(microsoft.searchParams.get('code_challenge_method'), 'S256');
      assert.equal(microsoft.searchParams.get('scope'), 'openid');
    } finally {
      db.close();
    }
  });

  it('sends the credentials as HTTP Basic auth where the provider requires it (Reddit)', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const { db, users, oauth } = setup({ providers: ['reddit'], fetch: fakeProvider({ calls }) });
    try {
      const { code } = await login(oauth, `${APP_ORIGIN}/`, 'reddit');
      assert.ok(code);
      const tokenCall = calls.find((call) => call.url.includes('access_token'));
      assert.ok(tokenCall);
      const headers = tokenCall.init?.headers as unknown as Record<string, string>;
      assert.ok(headers.authorization?.startsWith('Basic '));
      assert.equal(String(tokenCall.init?.body).includes('client_secret'), false);
      // The provider id is stored without the "t2_" prefix.
      assert.ok(users.findByProvider('reddit', 'provider-user-1'));
    } finally {
      db.close();
    }
  });

  it('revokes the provider token after reading the identity (Twitch)', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const { db, oauth } = setup({ providers: ['twitch'], fetch: fakeProvider({ calls }) });
    try {
      await login(oauth, `${APP_ORIGIN}/`, 'twitch');
      const revoke = calls.find((call) => call.url.endsWith('/revoke'));
      assert.ok(revoke);
      assert.equal(String(revoke.init?.body).includes('provider-token'), true);
    } finally {
      db.close();
    }
  });

  it('rejects a state that belongs to another provider', async () => {
    const { db, oauth } = setup({ providers: ['github', 'google'] });
    try {
      const authorizeUrl = oauth.start('google', `${APP_ORIGIN}/`);
      const state = new URL(authorizeUrl).searchParams.get('state');
      assert.ok(state);
      await assert.rejects(
        () => oauth.complete({ provider: 'github', code: 'c', state }),
        /unknown or reused state/,
      );
    } finally {
      db.close();
    }
  });

  it('rejects an expired login attempt', async () => {
    let now = 1_000_000;
    const { db, oauth } = setup({ now: () => now });
    try {
      const authorizeUrl = oauth.start('github', `${APP_ORIGIN}/`);
      const state = new URL(authorizeUrl).searchParams.get('state');
      assert.ok(state);
      now += 11 * 60 * 1000;
      await assert.rejects(
        () => oauth.complete({ provider: 'github', code: 'c', state }),
        /login attempt expired/,
      );
    } finally {
      db.close();
    }
  });

  it('lets a hand-off code expire', async () => {
    let now = 1_000_000;
    const { db, oauth } = setup({ now: () => now });
    try {
      const { code } = await login(oauth);
      now += 61_000;
      assert.equal(oauth.exchange(code), undefined);
    } finally {
      db.close();
    }
  });

  it('reports a failing token exchange', async () => {
    const { db, oauth } = setup({ fetch: fakeProvider({ tokenStatus: 400 }) });
    try {
      const authorizeUrl = oauth.start('github', `${APP_ORIGIN}/`);
      const state = new URL(authorizeUrl).searchParams.get('state');
      assert.ok(state);
      await assert.rejects(
        () => oauth.complete({ provider: 'github', code: 'c', state }),
        (err: unknown) => err instanceof OAuthError && err.reason === 'exchange',
      );
    } finally {
      db.close();
    }
  });

  it('signs the same account in again on a second login', async () => {
    const { db, users, oauth } = setup();
    try {
      await login(oauth);
      const first = users.findByProvider('github', 'provider-user-1');
      await login(oauth);
      // One account, a second session.
      assert.equal(db.orm.all(sql`select id from users`).length, 1);
      assert.equal(users.findById(first!.id)?.lastLoginAt !== null, true);
      assert.equal(oauth.sessions.listForUser(first!.id).length, 2);
    } finally {
      db.close();
    }
  });
});

describe('oauth nicknames', () => {
  it('makes a colliding display name unique instead of failing', async () => {
    // Two different provider accounts, both calling themselves "Ash".
    let userId = 'provider-1';
    const fetch: FetchLike = async (url) => {
      if (url.includes('token')) {
        return new Response(JSON.stringify({ access_token: 'provider-token' }), { status: 200 });
      }
      return new Response(JSON.stringify({ sub: userId, id: userId, name: 'Ash' }), {
        status: 200,
      });
    };
    const { db, users, oauth } = setup({ fetch });
    try {
      await login(oauth);
      userId = 'provider-2';
      await login(oauth);
      assert.equal(users.findByProvider('github', 'provider-1')?.nickname, 'Ash');
      assert.equal(users.findByProvider('github', 'provider-2')?.nickname, 'Ash 2');
    } finally {
      db.close();
    }
  });

  it('falls back to a neutral name when the provider name is unusable', async () => {
    const { db, users, oauth } = setup({ name: '!!!!' });
    try {
      await login(oauth);
      assert.equal(users.findByProvider('github', 'provider-user-1')?.nickname, 'Trainer');
    } finally {
      db.close();
    }
  });
});
