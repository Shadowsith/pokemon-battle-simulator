import { AuthService, httpBaseOf, loginWindow } from './auth.service';

/** Minimal `Response` stand-in: the service only reads `ok` and `json()`. */
function jsonResponse(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 400, json: async () => body } as unknown as Response;
}

const TOKEN_KEY = 'pkmn-clash.auth-token';

describe('httpBaseOf', () => {
  it('maps the WebSocket endpoint to its HTTP origin', () => {
    expect(httpBaseOf('wss://clash.devmay.de')).toBe('https://clash.devmay.de');
    expect(httpBaseOf('ws://localhost:8787')).toBe('http://localhost:8787');
  });

  it('returns null when online play is switched off', () => {
    expect(httpBaseOf('')).toBeNull();
    expect(httpBaseOf('   ')).toBeNull();
  });
});

describe('AuthService', () => {
  let service: AuthService;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    localStorage.removeItem(TOKEN_KEY);
    service = new AuthService();
    fetchSpy = spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    localStorage.removeItem(TOKEN_KEY);
  });

  it('starts as an unknown guest', () => {
    expect(service.status()).toBe('unknown');
    expect(service.signedIn()).toBeFalse();
    expect(service.nickname()).toBeNull();
  });

  it('adopts the provider list the server offers', async () => {
    fetchSpy.and.resolveTo(
      jsonResponse({ enabled: true, providers: [{ id: 'github', label: 'GitHub' }] })
    );

    await service.loadProviders();

    expect(service.enabled()).toBeTrue();
    expect(service.providers().map((provider) => provider.id)).toEqual(['github']);
    expect(service.status()).toBe('guest');
  });

  it('stays in guest mode when the server has no login', async () => {
    fetchSpy.and.rejectWith(new Error('offline'));

    await service.loadProviders();

    expect(service.enabled()).toBeFalse();
    expect(service.providers()).toEqual([]);
    expect(service.status()).toBe('guest');
  });

  it('restores a stored session', async () => {
    localStorage.setItem(TOKEN_KEY, 'stored-token');
    fetchSpy.and.resolveTo(
      jsonResponse({ user: { id: 'u1', nickname: 'Ash', createdAt: '2027-01-01T00:00:00.000Z' } })
    );

    const restored = await service.restore();

    expect(restored).toBeTrue();
    expect(service.status()).toBe('signed-in');
    expect(service.nickname()).toBe('Ash');
    const [url, init] = fetchSpy.calls.mostRecent().args;
    expect(String(url)).toContain('/auth/me');
    expect((init as RequestInit).headers).toEqual({ authorization: 'Bearer stored-token' });
  });

  it('drops a stored token the server rejects', async () => {
    localStorage.setItem(TOKEN_KEY, 'expired-token');
    fetchSpy.and.resolveTo(jsonResponse({ error: 'unauthorized' }, false));

    const restored = await service.restore();

    expect(restored).toBeFalse();
    expect(service.status()).toBe('guest');
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('signs out locally even when the server call fails', async () => {
    localStorage.setItem(TOKEN_KEY, 'stored-token');
    fetchSpy.and.resolveTo(
      jsonResponse({ user: { id: 'u1', nickname: 'Ash', createdAt: '2027-01-01T00:00:00.000Z' } })
    );
    await service.restore();
    fetchSpy.and.rejectWith(new Error('offline'));

    await service.signOut();

    expect(service.signedIn()).toBeFalse();
    expect(service.status()).toBe('guest');
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('reports an account deletion failure without logging out', async () => {
    localStorage.setItem(TOKEN_KEY, 'stored-token');
    fetchSpy.and.resolveTo(
      jsonResponse({ user: { id: 'u1', nickname: 'Ash', createdAt: '2027-01-01T00:00:00.000Z' } })
    );
    await service.restore();
    fetchSpy.and.resolveTo(jsonResponse({ error: 'unauthorized' }, false));

    const deleted = await service.deleteAccount();

    expect(deleted).toBeFalse();
    expect(service.signedIn()).toBeTrue();
    expect(service.error()).toBe('auth.error.unknown');
  });
});

describe('AuthService nickname check', () => {
  let service: AuthService;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    service = new AuthService();
    fetchSpy = spyOn(globalThis, 'fetch');
  });

  it('asks the server whether a name can be registered', async () => {
    fetchSpy.and.resolveTo(jsonResponse({ available: true, nickname: 'Misty' }));

    const answer = await service.checkNickname('Misty');

    expect(answer?.available).toBeTrue();
    expect(answer?.nickname).toBe('Misty');
    const [url, init] = fetchSpy.calls.mostRecent().args;
    expect(String(url)).toContain('/auth/nickname');
    expect((init as RequestInit).method).toBe('POST');
    expect((init as RequestInit).body).toContain('Misty');
  });

  it('reports a taken name', async () => {
    fetchSpy.and.resolveTo(jsonResponse({ available: false, reason: 'taken' }));

    const answer = await service.checkNickname('Ash');

    expect(answer).toEqual({ available: false, nickname: undefined, reason: 'taken' });
  });

  it('returns null when the server cannot be reached', async () => {
    fetchSpy.and.rejectWith(new Error('offline'));

    expect(await service.checkNickname('Ash')).toBeNull();
  });
});

/** App shells (native, Electron) open the provider page and poll for the session. */
describe('AuthService in a shell', () => {
  let service: AuthService;
  let fetchSpy: jasmine.Spy;
  let openSpy: jasmine.Spy;
  let closeSpy: jasmine.Spy;
  /** Answers `GET /auth/attempt/<id>` in order; the last one repeats. */
  let polls: unknown[];

  const account = { id: 'u1', nickname: 'Ash', createdAt: '2027-01-01T00:00:00.000Z' };

  beforeEach(() => {
    localStorage.removeItem(TOKEN_KEY);
    service = new AuthService();
    service.shell = true;
    service.pollIntervalMs = 1;
    polls = [{ status: 'pending' }];
    fetchSpy = spyOn(globalThis, 'fetch').and.callFake(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/auth/attempt')) {
        return jsonResponse({ id: 'attempt-1', url: 'https://github.com/login/oauth' });
      }
      return jsonResponse(polls.length > 1 ? polls.shift() : polls[0]);
    });
    openSpy = spyOn(loginWindow, 'open').and.resolveTo();
    closeSpy = spyOn(loginWindow, 'close').and.resolveTo();
  });

  afterEach(() => {
    localStorage.removeItem(TOKEN_KEY);
  });

  it('opens the provider page and adopts the polled session', async () => {
    polls = [{ status: 'pending' }, { status: 'done', token: 'shell-token', user: account }];

    await service.startSignIn('github', 'Ash');

    expect(openSpy).toHaveBeenCalledOnceWith('https://github.com/login/oauth');
    expect(service.signedIn()).toBeTrue();
    expect(service.nickname()).toBe('Ash');
    expect(service.sessionToken()).toBe('shell-token');
    expect(localStorage.getItem(TOKEN_KEY)).toBe('shell-token');
    expect(service.busy()).toBeFalse();
    expect(closeSpy).toHaveBeenCalled();
    // The provider sees the sink, never this app's URL.
    const [attemptUrl, attemptInit] = fetchSpy.calls.first().args;
    expect(String(attemptUrl)).toContain('/auth/attempt');
    expect((attemptInit as RequestInit).method).toBe('POST');
    expect((attemptInit as RequestInit).body).toContain('github');
    expect((attemptInit as RequestInit).body).toContain('Ash');
  });

  it('refuses the login when the server rejects the nickname', async () => {
    fetchSpy.and.resolveTo(jsonResponse({ error: 'nickname' }, false));

    await service.startSignIn('github', 'Ash');

    expect(openSpy).not.toHaveBeenCalled();
    expect(service.signedIn()).toBeFalse();
    expect(service.error()).toBe('auth.error.nickname');
  });

  it('reports a rejected login and closes the window', async () => {
    polls = [{ status: 'failed', reason: 'exchange' }];

    await service.startSignIn('github');

    expect(service.signedIn()).toBeFalse();
    expect(service.status()).toBe('guest');
    expect(service.error()).toBe('auth.error.exchange');
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(closeSpy).toHaveBeenCalled();
  });

  it('gives up when the attempt is gone', async () => {
    polls = [{ status: 'unknown' }];

    await service.startSignIn('github');

    expect(service.error()).toBe('auth.error.state');
    expect(service.busy()).toBeFalse();
  });

  it('reports an unconfigured login without opening a window', async () => {
    fetchSpy.and.resolveTo(jsonResponse({ error: 'unknown provider' }, false));

    await service.startSignIn('myspace');

    expect(openSpy).not.toHaveBeenCalled();
    expect(service.error()).toBe('auth.error.unavailable');
  });
});
