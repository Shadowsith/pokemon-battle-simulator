import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { startServer, type RunningServer } from '../src/main';
import type { UpgradeHandler } from '../src/contracts';
import { createRootLogger, setRootLogger } from '../src/logger';
import { ServerDatabase } from '../src/db/database';
import { SessionTokens } from '../src/auth/jwt';
import { SessionService } from '../src/auth/session-service';
import { UserService } from '../src/auth/user-service';
import { OAuthService, type FetchLike } from '../src/auth/oauth-service';
import { AuthHttpApi } from '../src/http/auth-api';

const SECRET = 'a-test-secret-with-at-least-32-characters';
const PUBLIC_URL = 'https://clash.example.org';
const APP_ORIGIN = 'https://app.example.org';

/** A provider that answers token and user-info calls without the network. */
const fakeFetch: FetchLike = async (url) => {
  if (url.includes('token')) {
    return new Response(JSON.stringify({ access_token: 'provider-token' }), { status: 200 });
  }
  return new Response(JSON.stringify({ id: 'provider-1', sub: 'provider-1', name: 'Ash' }), {
    status: 200,
  });
};

const stubUpgrade: UpgradeHandler = {
  handleUpgrade: () => undefined,
};

interface Harness {
  readonly url: string;
  readonly db: ServerDatabase;
  readonly users: UserService;
  close(): Promise<void>;
}

/** Real HTTP server with the login API in front, no WebSocket gateway needed. */
async function startApi(options: { enabled?: boolean } = {}): Promise<Harness> {
  const config = loadConfig({
    PORT: '0',
    LOG_LEVEL: 'error',
    JWT_SECRET: SECRET,
    PUBLIC_URL,
    ALLOWED_ORIGINS: `${APP_ORIGIN},https://localhost`,
  });
  setRootLogger(createRootLogger({ level: config.logLevel }));
  const db = ServerDatabase.open(':memory:');
  db.migrate();
  const users = new UserService(db.orm);
  const sessions = new SessionService(db.orm, new SessionTokens(SECRET));
  const oauth =
    options.enabled === false
      ? undefined
      : new OAuthService(users, sessions, {
          providers: { github: { clientId: 'gh-id', clientSecret: 'gh-secret' } },
          publicUrl: PUBLIC_URL,
          allowedReturnOrigins: [...config.allowedOrigins],
          fetch: fakeFetch,
        });
  const api = new AuthHttpApi({ config, oauth });
  const running: RunningServer = await startServer(config, stubUpgrade, api);
  return {
    url: `http://127.0.0.1:${running.port}`,
    db,
    users,
    async close() {
      await running.close();
      db.close();
    },
  };
}

/** Runs start → callback, returns the app redirect URL. */
async function loginThroughProvider(base: string): Promise<string> {
  const start = await fetch(`${base}/auth/github/start?return=${encodeURIComponent(`${APP_ORIGIN}/`)}`, {
    redirect: 'manual',
  });
  assert.equal(start.status, 302);
  const authorizeUrl = new URL(start.headers.get('location') ?? '');
  const state = authorizeUrl.searchParams.get('state');
  assert.ok(state);
  const callback = await fetch(`${base}/auth/github/callback?code=abc&state=${state}`, {
    redirect: 'manual',
  });
  assert.equal(callback.status, 302);
  return callback.headers.get('location') ?? '';
}

describe('auth api: providers', () => {
  it('reports the configured providers', async () => {
    const harness = await startApi();
    try {
      const response = await fetch(`${harness.url}/auth/providers`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        enabled: true,
        providers: [{ id: 'github', label: 'GitHub' }],
      });
    } finally {
      await harness.close();
    }
  });

  it('stays disabled without credentials', async () => {
    const harness = await startApi({ enabled: false });
    try {
      const response = await fetch(`${harness.url}/auth/providers`);
      assert.deepEqual(await response.json(), { enabled: false, providers: [] });
      // Everything else refuses politely.
      const start = await fetch(`${harness.url}/auth/github/start`, { redirect: 'manual' });
      assert.equal(start.status, 404);
    } finally {
      await harness.close();
    }
  });

  it('leaves foreign paths to the server', async () => {
    const harness = await startApi();
    try {
      const response = await fetch(`${harness.url}/healthz`);
      assert.deepEqual(await response.json(), { ok: true });
    } finally {
      await harness.close();
    }
  });
});

describe('auth api: login flow', () => {
  it('runs start → callback → exchange → me → logout', async () => {
    const harness = await startApi();
    try {
      const redirectUrl = await loginThroughProvider(harness.url);
      assert.ok(redirectUrl.startsWith(`${APP_ORIGIN}/`));
      const code = new URL(redirectUrl).searchParams.get('auth_code');
      assert.ok(code);

      const exchange = await fetch(`${harness.url}/auth/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      assert.equal(exchange.status, 200);
      const body = (await exchange.json()) as { token: string; user: { nickname: string } };
      assert.equal(body.user.nickname, 'Ash');
      assert.ok(body.token.length > 20);

      // The same code cannot be used twice.
      const again = await fetch(`${harness.url}/auth/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      assert.equal(again.status, 400);

      const me = await fetch(`${harness.url}/auth/me`, {
        headers: { authorization: `Bearer ${body.token}` },
      });
      assert.equal(me.status, 200);
      assert.equal(((await me.json()) as { user: { nickname: string } }).user.nickname, 'Ash');

      const logout = await fetch(`${harness.url}/auth/logout`, {
        method: 'POST',
        headers: { authorization: `Bearer ${body.token}` },
      });
      assert.equal(logout.status, 200);

      const afterLogout = await fetch(`${harness.url}/auth/me`, {
        headers: { authorization: `Bearer ${body.token}` },
      });
      assert.equal(afterLogout.status, 401);
    } finally {
      await harness.close();
    }
  });

  it('rejects a request without or with a bad token', async () => {
    const harness = await startApi();
    try {
      assert.equal((await fetch(`${harness.url}/auth/me`)).status, 401);
      assert.equal(
        (
          await fetch(`${harness.url}/auth/me`, {
            headers: { authorization: 'Bearer nonsense' },
          })
        ).status,
        401,
      );
    } finally {
      await harness.close();
    }
  });

  it('deletes the account and frees the name', async () => {
    const harness = await startApi();
    try {
      const redirectUrl = await loginThroughProvider(harness.url);
      const code = new URL(redirectUrl).searchParams.get('auth_code') ?? '';
      const exchange = await fetch(`${harness.url}/auth/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const { token } = (await exchange.json()) as { token: string };

      const deleted = await fetch(`${harness.url}/auth/account`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
      });
      assert.equal(deleted.status, 200);
      assert.equal(harness.users.isNicknameTaken('ash'), false);
      assert.equal(
        (await fetch(`${harness.url}/auth/me`, { headers: { authorization: `Bearer ${token}` } }))
          .status,
        401,
      );
    } finally {
      await harness.close();
    }
  });

  it('returns the error to the app when the provider aborts', async () => {
    const harness = await startApi();
    try {
      const callback = await fetch(`${harness.url}/auth/github/callback?error=access_denied`, {
        redirect: 'manual',
      });
      assert.equal(callback.status, 302);
      const location = callback.headers.get('location') ?? '';
      assert.ok(location.startsWith(`${PUBLIC_URL}/`));
      assert.equal(new URL(location).searchParams.get('auth_error'), 'exchange');
    } finally {
      await harness.close();
    }
  });
});

describe('auth api: shell login attempt', () => {
  /** `POST /auth/attempt` for GitHub; returns the attempt id and provider URL. */
  async function beginAttempt(base: string): Promise<{ id: string; url: string }> {
    const response = await fetch(`${base}/auth/attempt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'github' }),
    });
    assert.equal(response.status, 200);
    return (await response.json()) as { id: string; url: string };
  }

  it('hands the session to the polling app instead of the browser', async () => {
    const harness = await startApi();
    try {
      const attempt = await beginAttempt(harness.url);
      assert.ok(attempt.id.length > 20);
      // The provider URL carries the OAuth state, never the attempt id.
      const state = new URL(attempt.url).searchParams.get('state') ?? '';
      assert.ok(state.length > 0);
      assert.equal(attempt.url.includes(attempt.id), false);

      const pending = await fetch(`${harness.url}/auth/attempt/${attempt.id}`);
      assert.deepEqual(await pending.json(), { status: 'pending' });

      const callback = await fetch(
        `${harness.url}/auth/github/callback?code=abc&state=${state}`,
        { redirect: 'manual' },
      );
      assert.equal(callback.status, 302);
      // The browser window only sees the "close me" page, no code, no token.
      assert.equal(callback.headers.get('location'), `${PUBLIC_URL}/auth/done?status=ok`);

      const done = await fetch(`${harness.url}/auth/attempt/${attempt.id}`);
      const body = (await done.json()) as {
        status: string;
        token: string;
        user: { nickname: string };
      };
      assert.equal(body.status, 'done');
      assert.equal(body.user.nickname, 'Ash');

      const me = await fetch(`${harness.url}/auth/me`, {
        headers: { authorization: `Bearer ${body.token}` },
      });
      assert.equal(me.status, 200);

      // Single use: a second poll no longer yields the token.
      const again = await fetch(`${harness.url}/auth/attempt/${attempt.id}`);
      assert.deepEqual(await again.json(), { status: 'unknown' });
    } finally {
      await harness.close();
    }
  });

  it('reports a failed login to the polling app', async () => {
    const harness = await startApi();
    try {
      const attempt = await beginAttempt(harness.url);
      const state = new URL(attempt.url).searchParams.get('state') ?? '';
      const callback = await fetch(
        `${harness.url}/auth/github/callback?error=access_denied&state=${state}`,
        { redirect: 'manual' },
      );
      assert.equal(callback.headers.get('location'), `${PUBLIC_URL}/auth/done?status=error`);

      const polled = await fetch(`${harness.url}/auth/attempt/${attempt.id}`);
      assert.deepEqual(await polled.json(), { status: 'failed', reason: 'exchange' });
      // The failure is reported once as well.
      assert.deepEqual(
        await (await fetch(`${harness.url}/auth/attempt/${attempt.id}`)).json(),
        { status: 'unknown' },
      );
    } finally {
      await harness.close();
    }
  });

  it('answers unknown attempts and providers', async () => {
    const harness = await startApi();
    try {
      const unknown = await fetch(`${harness.url}/auth/attempt/nope`);
      assert.deepEqual(await unknown.json(), { status: 'unknown' });
      const foreign = await fetch(`${harness.url}/auth/attempt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'myspace' }),
      });
      assert.equal(foreign.status, 404);
    } finally {
      await harness.close();
    }
  });

  it('serves the close-this-window page', async () => {
    const harness = await startApi();
    try {
      const ok = await fetch(`${harness.url}/auth/done`);
      assert.match(ok.headers.get('content-type') ?? '', /text\/html/);
      assert.match(await ok.text(), /Anmeldung abgeschlossen/);
      const failed = await fetch(`${harness.url}/auth/done?status=error`);
      assert.match(await failed.text(), /Anmeldung nicht abgeschlossen/);
    } finally {
      await harness.close();
    }
  });
});

describe('auth api: cors', () => {
  it('allows the configured app origins', async () => {
    const harness = await startApi();
    try {
      const response = await fetch(`${harness.url}/auth/providers`, {
        headers: { origin: APP_ORIGIN },
      });
      assert.equal(response.headers.get('access-control-allow-origin'), APP_ORIGIN);
      assert.equal(response.headers.get('vary'), 'origin');
    } finally {
      await harness.close();
    }
  });

  it('refuses an unknown origin', async () => {
    const harness = await startApi();
    try {
      const response = await fetch(`${harness.url}/auth/providers`, {
        headers: { origin: 'https://evil.example.org' },
      });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('access-control-allow-origin'), null);
    } finally {
      await harness.close();
    }
  });

  it('answers the preflight', async () => {
    const harness = await startApi();
    try {
      const response = await fetch(`${harness.url}/auth/session`, {
        method: 'OPTIONS',
        headers: { origin: APP_ORIGIN },
      });
      assert.equal(response.status, 204);
      assert.equal(response.headers.get('access-control-allow-origin'), APP_ORIGIN);
      assert.match(response.headers.get('access-control-allow-methods') ?? '', /POST/);
    } finally {
      await harness.close();
    }
  });
});

describe('auth api: chosen nickname', () => {
  /** `GET /auth/<provider>/start` with a chosen nickname, no redirect followed. */
  async function startWith(base: string, nickname: string): Promise<Response> {
    return fetch(
      `${base}/auth/github/start?return=${encodeURIComponent(`${APP_ORIGIN}/`)}&nickname=${encodeURIComponent(nickname)}`,
      { redirect: 'manual' },
    );
  }

  /** start → callback, returns the app redirect URL of that login. */
  async function loginWith(base: string, nickname: string | null): Promise<string> {
    const query = nickname === null ? '' : `&nickname=${encodeURIComponent(nickname)}`;
    const start = await fetch(
      `${base}/auth/github/start?return=${encodeURIComponent(`${APP_ORIGIN}/`)}${query}`,
      { redirect: 'manual' },
    );
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? '';
    const callback = await fetch(`${base}/auth/github/callback?code=abc&state=${state}`, {
      redirect: 'manual',
    });
    assert.equal(callback.status, 302);
    return callback.headers.get('location') ?? '';
  }

  /** Posts the one-time code of a redirect URL and returns the account. */
  async function exchange(base: string, redirectUrl: string): Promise<{ nickname: string }> {
    const code = new URL(redirectUrl).searchParams.get('auth_code') ?? '';
    const response = await fetch(`${base}/auth/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    assert.equal(response.status, 200);
    return ((await response.json()) as { user: { nickname: string } }).user;
  }

  it('reports whether a nickname can still be registered', async () => {
    const harness = await startApi();
    try {
      const free = await fetch(`${harness.url}/auth/nickname`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nickname: 'Misty' }),
      });
      assert.deepEqual(await free.json(), { available: true, nickname: 'Misty' });

      const invalid = await fetch(`${harness.url}/auth/nickname`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nickname: 'a' }),
      });
      assert.deepEqual(await invalid.json(), { available: false, reason: 'invalid' });

      // Taken, and the folded form counts: "ASH" is the same name as "Ash".
      harness.users.create({ nickname: 'Ash' });
      const taken = await fetch(`${harness.url}/auth/nickname`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nickname: 'ASH' }),
      });
      assert.deepEqual(await taken.json(), { available: false, reason: 'taken' });
    } finally {
      await harness.close();
    }
  });

  it('registers a new account under the chosen name, not the provider name', async () => {
    const harness = await startApi();
    try {
      const account = await exchange(harness.url, await loginWith(harness.url, 'Misty'));
      // The provider profile calls the player "Ash"; the app's choice wins.
      assert.equal(account.nickname, 'Misty');
      assert.equal(harness.users.findByNickname('misty')?.nickname, 'Misty');
    } finally {
      await harness.close();
    }
  });

  it('keeps the registered name when a returning account picks another', async () => {
    const harness = await startApi();
    try {
      assert.equal((await exchange(harness.url, await loginWith(harness.url, 'Misty'))).nickname, 'Misty');
      // Same provider id, different chosen name: the account keeps "Misty".
      const again = await exchange(harness.url, await loginWith(harness.url, 'Brock'));
      assert.equal(again.nickname, 'Misty');
      assert.equal(harness.users.findByNickname('brock'), undefined);
    } finally {
      await harness.close();
    }
  });

  it('refuses to start a login for a taken nickname', async () => {
    const harness = await startApi();
    try {
      harness.users.create({ nickname: 'Ash' });
      const start = await startWith(harness.url, 'ash');
      assert.equal(start.status, 302);
      const location = start.headers.get('location') ?? '';
      // Back to the app with the reason, not to the provider.
      assert.ok(location.startsWith(`${APP_ORIGIN}/`));
      assert.equal(new URL(location).searchParams.get('auth_error'), 'nickname');
    } finally {
      await harness.close();
    }
  });

  it('refuses an attempt with a nickname that is already gone', async () => {
    const harness = await startApi();
    try {
      harness.users.create({ nickname: 'Ash' });
      const attempt = await fetch(`${harness.url}/auth/attempt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'github', nickname: 'Ash' }),
      });
      assert.equal(attempt.status, 400);
      assert.deepEqual(await attempt.json(), { error: 'nickname' });
    } finally {
      await harness.close();
    }
  });

  it('carries the chosen name through the polling flow', async () => {
    const harness = await startApi();
    try {
      const begin = await fetch(`${harness.url}/auth/attempt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'github', nickname: 'Misty' }),
      });
      assert.equal(begin.status, 200);
      const { id, url } = (await begin.json()) as { id: string; url: string };
      const state = new URL(url).searchParams.get('state') ?? '';
      await fetch(`${harness.url}/auth/github/callback?code=abc&state=${state}`, {
        redirect: 'manual',
      });
      const polled = (await (await fetch(`${harness.url}/auth/attempt/${id}`)).json()) as {
        status: string;
        user: { nickname: string };
      };
      assert.equal(polled.status, 'done');
      assert.equal(polled.user.nickname, 'Misty');
    } finally {
      await harness.close();
    }
  });
});
