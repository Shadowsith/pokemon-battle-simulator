import { Injectable, computed, signal } from '@angular/core';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { environment } from '../../../environments/environment';

/** The signed-in account, as the server reports it (`/auth/me`). */
export interface Account {
  readonly id: string;
  readonly nickname: string;
  /** ISO timestamp of the account's creation. */
  readonly createdAt: string;
}

/** One login provider the server offers. */
export interface AuthProviderInfo {
  readonly id: string;
  readonly label: string;
}

/** Where the login is: not loaded yet, guest, or signed in. */
export type AuthStatus = 'unknown' | 'guest' | 'signed-in';

/** Query parameter the server puts the one-time code into. */
const AUTH_CODE_PARAM = 'auth_code';

/** Query parameter the server puts a failure reason into. */
const AUTH_ERROR_PARAM = 'auth_error';

/** Storage key of the session token. */
const TOKEN_KEY = 'pkmn-clash.auth-token';

/** Reasons the server reports back through `?auth_error=`. */
const ERROR_KEYS: Readonly<Record<string, string>> = {
  unavailable: 'auth.error.unavailable',
  state: 'auth.error.state',
  exchange: 'auth.error.exchange',
  userinfo: 'auth.error.userinfo',
  nickname: 'auth.error.nickname',
};

/** Answer of `POST /auth/nickname`: can this name still be registered? */
export interface NicknameAnswer {
  readonly available: boolean;
  /** The normalised name, when it is free. */
  readonly nickname?: string;
  readonly reason?: 'invalid' | 'taken';
}

/** Answer of `GET /auth/attempt/<id>` (app shells poll their login). */
interface AttemptAnswer {
  readonly status: 'pending' | 'done' | 'failed' | 'unknown';
  readonly token?: string;
  readonly user?: Account;
  readonly reason?: string;
}

/**
 * Account login for the online lobby (`docs/multiplayer-server-concept.md`,
 * "Login modes"). The server owns the OAuth flow; this service only
 *
 *  - asks which providers are configured (`GET /auth/providers`),
 *  - starts the browser hop to the provider — in the web build the page itself
 *    goes there and comes back with a one-time code, in an app shell (native
 *    WebView, Electron) the provider page opens in the system browser and the
 *    app polls its attempt (`POST /auth/attempt`, `GET /auth/attempt/<id>`),
 *  - trades the one-time code for the session token (`POST /auth/session`) and
 *    keeps the token,
 *  - restores the account on the next start (`GET /auth/me`),
 *  - signs out (`POST /auth/logout`) and deletes the account
 *    (`DELETE /auth/account`).
 *
 * Playing never depends on this: without a login the lobby stays in guest
 * mode, exactly as before.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly account = signal<Account | null>(null);
  readonly providers = signal<readonly AuthProviderInfo[]>([]);
  /** The server has a login configured (secret + at least one provider). */
  readonly enabled = signal(false);
  readonly status = signal<AuthStatus>('unknown');
  readonly busy = signal(false);
  /** The current session token, or null (guest). The transport reads it per hello. */
  readonly sessionToken = signal<string | null>(null);
  /** i18n key of the last failure, or null. */
  readonly error = signal<string | null>(null);

  readonly signedIn = computed(() => this.account() !== null);
  /** Display name of the account, or null when playing as a guest. */
  readonly nickname = computed(() => this.account()?.nickname ?? null);

  private token: string | null = null;

  /**
   * Whether the login has to run outside the app: native WebView and Electron
   * have no URL to return to, so they poll their attempt. Specs flip this.
   */
  shell = runsInShell();
  /** Delay between two polls of a shell login; specs shorten it. */
  pollIntervalMs = 2000;
  /** How long a shell login may stay open before the dialog reports a timeout. */
  pollTimeoutMs = 5 * 60 * 1000;

  /**
   * Base URL of the login API: the online server's HTTP origin. Derived from
   * the WebSocket endpoint (`wss://host` → `https://host`), so a deployment
   * only configures `serverUrl`. Null when online play is switched off.
   */
  readonly baseUrl = httpBaseOf(environment.serverUrl);

  /** Loads the provider list once; safe to call repeatedly. */
  async loadProviders(): Promise<void> {
    if (this.baseUrl === null) {
      this.enabled.set(false);
      this.providers.set([]);
      this.status.set('guest');
      return;
    }
    try {
      const response = await fetch(`${this.baseUrl}/auth/providers`, { credentials: 'omit' });
      if (!response.ok) throw new Error(`providers: ${response.status}`);
      const body = (await response.json()) as {
        enabled?: boolean;
        providers?: { id: string; label: string }[];
      };
      this.enabled.set(body.enabled === true);
      this.providers.set(
        (body.providers ?? []).map((provider) => ({ id: provider.id, label: provider.label }))
      );
    } catch {
      // A server without the login (or offline) simply offers no providers.
      this.enabled.set(false);
      this.providers.set([]);
    }
    if (this.account() === null) this.status.set('guest');
  }

  /**
   * Called at startup: restores a stored session and consumes a login return
   * (`?auth_code=` / `?auth_error=`), which the OAuth flow leaves in the URL.
   * Returns true when a stored or fresh login is active.
   */
  async restore(): Promise<boolean> {
    const outcome = await this.completePendingLogin();
    if (outcome) return true;
    const token = this.readToken();
    if (token === null) {
      this.status.set('guest');
      return false;
    }
    const account = await this.me(token);
    if (account === null) {
      this.clearToken();
      this.status.set('guest');
      return false;
    }
    this.token = token;
    this.sessionToken.set(token);
    this.account.set(account);
    this.status.set('signed-in');
    return true;
  }

  /**
   * Starts a login with the nickname the player picked (the dialog checks it
   * with {@link checkNickname} beforehand; the server checks it again). The web
   * build sends the page to the provider, which comes back to this app's URL
   * with the one-time code that {@link completePendingLogin} picks up on the
   * next start. An app shell (native WebView, Electron) has no URL to come back
   * to, so the provider page opens in the system browser and the app polls for
   * the session.
   */
  async startSignIn(provider: string, nickname = ''): Promise<void> {
    this.error.set(null);
    if (this.baseUrl === null) {
      this.error.set('auth.error.unavailable');
      return;
    }
    const chosen = nickname.trim();
    if (!this.shell) {
      window.location.assign(this.startUrl(provider, chosen));
      return;
    }
    await this.signInFromShell(provider, chosen);
  }

  /** `GET /auth/<provider>/start?return=<this app>&nickname=<chosen>`. */
  private startUrl(provider: string, nickname: string): string {
    const returnTo = currentAppUrl();
    const chosen = nickname.length === 0 ? '' : `&nickname=${encodeURIComponent(nickname)}`;
    return `${this.baseUrl}/auth/${encodeURIComponent(provider)}/start?return=${encodeURIComponent(
      returnTo
    )}${chosen}`;
  }

  /**
   * Asks the server whether a nickname can still be registered: the lobby's
   * name rules plus the unique index. Null when the server cannot be reached —
   * the caller may still try, the server checks again.
   */
  async checkNickname(nickname: string): Promise<NicknameAnswer | null> {
    if (this.baseUrl === null) return null;
    try {
      const response = await fetch(`${this.baseUrl}/auth/nickname`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nickname }),
        credentials: 'omit',
      });
      if (!response.ok) return null;
      const body = (await response.json()) as {
        available?: boolean;
        nickname?: string;
        reason?: 'invalid' | 'taken';
      };
      return { available: body.available === true, nickname: body.nickname, reason: body.reason };
    } catch {
      return null;
    }
  }

  /**
   * Shell login: open the provider page in the system browser, poll the
   * attempt until the server has the session, close the browser again. The
   * token only ever travels in an API response, never through a URL.
   */
  private async signInFromShell(provider: string, nickname: string): Promise<void> {
    this.busy.set(true);
    try {
      const attempt = await this.beginAttempt(provider, nickname);
      if (attempt === 'nickname') {
        this.error.set('auth.error.nickname');
        return;
      }
      if (attempt === null) {
        this.error.set('auth.error.unavailable');
        return;
      }
      await loginWindow.open(attempt.url);
      const account = await this.awaitAttempt(attempt.id);
      await loginWindow.close();
      // awaitAttempt raised the error (and left guest mode) on failure.
      if (account === null) return;
      this.sessionToken.set(this.token);
      this.account.set(account);
      this.status.set('signed-in');
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * `POST /auth/attempt` — the URL for the system browser plus the poll id;
   * `'nickname'` when the server refuses the chosen name.
   */
  private async beginAttempt(
    provider: string,
    nickname: string
  ): Promise<{ id: string; url: string } | 'nickname' | null> {
    if (this.baseUrl === null) return null;
    try {
      const response = await fetch(`${this.baseUrl}/auth/attempt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider, nickname }),
        credentials: 'omit',
      });
      if (response.status === 400) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        return body.error === 'nickname' ? 'nickname' : null;
      }
      if (!response.ok) return null;
      const body = (await response.json()) as { id?: string; url?: string };
      if (typeof body.id !== 'string' || typeof body.url !== 'string') return null;
      return { id: body.id, url: body.url };
    } catch {
      return null;
    }
  }

  /** Polls the attempt until it is done, failed or out of time. */
  private async awaitAttempt(id: string): Promise<Account | null> {
    const deadline = Date.now() + this.pollTimeoutMs;
    for (;;) {
      const answer = await this.pollAttempt(id);
      if (answer?.status === 'done' && answer.token !== undefined && answer.user !== undefined) {
        this.token = answer.token;
        this.storeToken(answer.token);
        return {
          id: answer.user.id,
          nickname: answer.user.nickname,
          createdAt: answer.user.createdAt,
        };
      }
      if (answer?.status === 'failed') {
        this.error.set(ERROR_KEYS[answer.reason ?? ''] ?? 'auth.error.unknown');
        this.status.set('guest');
        return null;
      }
      if (answer?.status === 'unknown') {
        // Unknown or expired: the login window was open for too long.
        this.error.set('auth.error.state');
        this.status.set('guest');
        return null;
      }
      if (Date.now() >= deadline) {
        this.error.set('auth.error.state');
        this.status.set('guest');
        return null;
      }
      await delay(this.pollIntervalMs);
    }
  }

  /** `GET /auth/attempt/<id>`; null on a network hiccup (the poll continues). */
  private async pollAttempt(id: string): Promise<AttemptAnswer | null> {
    if (this.baseUrl === null) return null;
    try {
      const response = await fetch(`${this.baseUrl}/auth/attempt/${encodeURIComponent(id)}`, {
        credentials: 'omit',
      });
      if (!response.ok) return null;
      return (await response.json()) as AttemptAnswer;
    } catch {
      return null;
    }
  }

  /**
   * Reads `?auth_code=` / `?auth_error=` out of the current URL, trades the
   * code for a token and cleans the URL afterwards (so a reload or a shared
   * link cannot replay it). Returns true when a login was completed.
   */
  async completePendingLogin(): Promise<boolean> {
    const url = new URL(window.location.href);
    const code = url.searchParams.get(AUTH_CODE_PARAM);
    const failure = url.searchParams.get(AUTH_ERROR_PARAM);
    if (code === null && failure === null) return false;
    url.searchParams.delete(AUTH_CODE_PARAM);
    url.searchParams.delete(AUTH_ERROR_PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
    if (failure !== null) {
      this.error.set(ERROR_KEYS[failure] ?? 'auth.error.unknown');
      this.status.set('guest');
      return false;
    }
    this.busy.set(true);
    try {
      const account = await this.exchange(code!);
      if (account === null) {
        this.error.set('auth.error.exchange');
        this.status.set('guest');
        return false;
      }
      this.sessionToken.set(this.token);
      this.account.set(account);
      this.status.set('signed-in');
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  /** Ends the session on the server and forgets the token. */
  async signOut(): Promise<void> {
    const token = this.token;
    this.token = null;
    this.sessionToken.set(null);
    this.clearToken();
    this.account.set(null);
    this.status.set('guest');
    if (token === null || this.baseUrl === null) return;
    try {
      await fetch(`${this.baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      });
    } catch {
      // The local logout already happened; the server session expires anyway.
    }
  }

  /** Deletes the account on the server (sessions cascade), then signs out. */
  async deleteAccount(): Promise<boolean> {
    const token = this.token;
    if (token === null || this.baseUrl === null) return false;
    this.busy.set(true);
    try {
      const response = await fetch(`${this.baseUrl}/auth/account`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        this.error.set('auth.error.unknown');
        return false;
      }
      this.token = null;
      this.sessionToken.set(null);
      this.clearToken();
      this.account.set(null);
      this.status.set('guest');
      return true;
    } catch {
      this.error.set('auth.error.unknown');
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** Trades the one-time code for the session token. */
  private async exchange(code: string): Promise<Account | null> {
    if (this.baseUrl === null) return null;
    try {
      const response = await fetch(`${this.baseUrl}/auth/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { token?: string; user?: Account };
      if (typeof body.token !== 'string' || body.user === undefined) return null;
      this.token = body.token;
      this.storeToken(body.token);
      return { id: body.user.id, nickname: body.user.nickname, createdAt: body.user.createdAt };
    } catch {
      return null;
    }
  }

  /** `GET /auth/me` for a stored token. */
  private async me(token: string): Promise<Account | null> {
    if (this.baseUrl === null) return null;
    try {
      const response = await fetch(`${this.baseUrl}/auth/me`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { user?: Account };
      if (body.user === undefined) return null;
      return { id: body.user.id, nickname: body.user.nickname, createdAt: body.user.createdAt };
    } catch {
      return null;
    }
  }

  /**
   * Stores the token. `localStorage` on purpose: the login has to survive a
   * reload. On native platforms this moves to the platform keystore together
   * with the Capacitor Preferences plugin (docs, "Login modes").
   */
  private storeToken(token: string): void {
    try {
      globalThis.localStorage?.setItem(TOKEN_KEY, token);
    } catch {
      // private mode / storage disabled: the session lasts this page only
    }
  }

  private readToken(): string | null {
    try {
      return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
    } catch {
      return null;
    }
  }

  private clearToken(): void {
    try {
      globalThis.localStorage?.removeItem(TOKEN_KEY);
    } catch {
      // nothing to do
    }
  }
}

/** `wss://host` → `https://host`; null when no server is configured. */
export function httpBaseOf(serverUrl: string): string | null {
  const trimmed = serverUrl.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith('wss://')) return `https://${trimmed.slice('wss://'.length)}`;
  if (trimmed.startsWith('ws://')) return `http://${trimmed.slice('ws://'.length)}`;
  return trimmed.replace(/\/+$/, '');
}

/** The URL to return to after the provider redirect: origin plus app path. */
function currentAppUrl(): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}`;
}

/**
 * True in an app shell — the native WebView (Android, iOS) and Electron. Those
 * cannot be a redirect target: the provider page opens in the system browser
 * and the app polls for the session instead.
 */
function runsInShell(): boolean {
  return Capacitor.isNativePlatform() || Capacitor.getPlatform() === 'electron';
}

/**
 * The window the shell login opens outside the app. An object rather than two
 * functions so specs can replace it (the Capacitor plugin itself is a proxy).
 */
export const loginWindow = {
  /** Opens the provider page outside the app. */
  async open(url: string): Promise<void> {
    try {
      await Browser.open({ url });
    } catch {
      // Electron has no Browser plugin: `window.open` is the next best window.
      window.open(url, '_blank', 'noopener');
    }
  },

  /** Closes the login window again, if one is still open. */
  async close(): Promise<void> {
    try {
      await Browser.close();
    } catch {
      // already closed, or the shell has no Browser plugin
    }
  },
};

/** Waits `ms` milliseconds. */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
