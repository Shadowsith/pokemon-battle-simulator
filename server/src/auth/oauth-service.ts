/**
 * The OAuth login flow (docs/multiplayer-server-concept.md, "Login modes").
 *
 * One round trip, three steps:
 *
 *   1. `start(provider, returnTo)` — builds the provider's authorization URL
 *      and remembers `state`, the PKCE verifier and the app URL to return to.
 *   2. `complete(provider, code, state)` — checks `state`, exchanges the code
 *      for the provider's access token, reads only the user id and the display
 *      name (the token is dropped right after), finds or creates the user and
 *      opens a session. Instead of handing the JWT to the browser in the
 *      redirect, it returns a **one-time code**.
 *   3. `exchange(code)` — the app posts that code back over HTTPS and gets the
 *      JWT. The code is 30 s valid and single use, so a redirect URL that ends
 *      up in a log or a browser history entry is worthless.
 *
 * App shells (native WebView, Electron) cannot be a redirect target at all:
 * there `beginAttempt` opens the flow and the app polls `pollAttempt` for the
 * session, which then only ever travels over HTTPS in an API response.
 *
 * Nothing here trusts the client: `state` is random per attempt and single
 * use, PKCE binds the code exchange to the attempt, and `returnTo` is
 * restricted to the configured app origins (an open redirect would leak the
 * one-time code to a foreign site).
 */

import { createHash, randomBytes } from 'node:crypto';
import type { AuthProvider } from '../db/schema';
import { DEFAULT_NAME_RULES, validateProfileName } from '../names';
import type { SessionService } from './session-service';
import type { User, UserService } from './user-service';
import { InvalidNicknameError, NicknameTakenError } from './user-service';
import {
  authorizationUrl,
  PROVIDERS,
  redirectUri,
  type ConfiguredProvider,
  type ProviderCredentials,
  type ProviderIdentity,
} from './providers';

/** How long an unfinished login may sit in memory (doc: 10 minutes). */
export const DEFAULT_AUTHORIZATION_TTL_MS = 10 * 60 * 1000;

/** Lifetime of the one-time code that carries the session into the app. */
export const DEFAULT_HANDOFF_TTL_MS = 60 * 1000;

/** Upper bound on parallel unfinished logins (memory guard). */
const MAX_PENDING = 1000;

/** What can go wrong; the HTTP layer turns this into a client error. */
export type OAuthFailure = 'unavailable' | 'state' | 'exchange' | 'userinfo' | 'nickname' | 'unknown';

/** Thrown by every {@link OAuthService} step that fails. */
export class OAuthError extends Error {
  constructor(
    readonly reason: OAuthFailure,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'OAuthError';
  }
}

/** `fetch`, injectable so specs never touch the network. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** One unfinished login attempt. */
interface PendingAuthorization {
  readonly provider: AuthProvider;
  readonly verifier: string;
  /** Where the browser returns to; null for a shell attempt (the app polls). */
  readonly returnTo: string | null;
  /** Set when the attempt belongs to an app shell that polls ({@link ShellAttempt}). */
  readonly attemptId?: string;
  /** The nickname the player picked before the login, used for a new account. */
  readonly nickname?: string;
  readonly expiresAt: number;
}

/** One issued hand-off code, waiting to be exchanged for its token. */
interface Handoff {
  readonly token: string;
  readonly userId: string;
  readonly expiresAt: number;
}

/**
 * One shell login the app waits for. The WebView of a native app (and the
 * Electron shell) cannot be a redirect target, so it polls this instead.
 */
interface ShellAttempt {
  readonly status: 'pending' | 'done' | 'failed';
  readonly expiresAt: number;
  /** Set with `done`: the session the app is waiting for. */
  readonly token?: string;
  readonly userId?: string;
  /** Set with `failed`. */
  readonly reason?: OAuthFailure;
}

/** Answer of {@link OAuthService.pollAttempt}, mapped 1:1 onto the HTTP JSON. */
export type AttemptPoll =
  | { readonly status: 'pending' }
  | { readonly status: 'done'; readonly token: string; readonly user: User }
  | { readonly status: 'failed'; readonly reason: OAuthFailure }
  /** Unknown or expired: the app stops polling and offers a retry. */
  | { readonly status: 'unknown' };

/** Answer of {@link OAuthService.checkNickname}, mapped onto the HTTP JSON. */
export type NicknameCheck =
  | { readonly available: true; readonly nickname: string }
  | { readonly available: false; readonly reason: 'invalid' | 'taken' };

export interface OAuthServiceOptions {
  /** Credentials of the providers that are switched on (from the environment). */
  readonly providers: Readonly<Partial<Record<AuthProvider, ProviderCredentials>>>;
  /** Public base URL of this server, e.g. `https://clash.devmay.de`. */
  readonly publicUrl: string;
  /** App origins a login may return to (open-redirect guard). */
  readonly allowedReturnOrigins: readonly string[];
  readonly fetch?: FetchLike;
  /** Clock in milliseconds, injectable for specs. */
  readonly now?: () => number;
  readonly authorizationTtlMs?: number;
  readonly handoffTtlMs?: number;
}

/** Outcome of {@link OAuthService.complete}: where to send the browser, and the code. */
export interface CompletedLogin {
  readonly redirectUrl: string;
  readonly user: User;
}

/** Drives the OAuth flow and owns its short-lived in-memory state. */
export class OAuthService {
  private readonly pending = new Map<string, PendingAuthorization>();
  private readonly handoffs = new Map<string, Handoff>();
  private readonly attempts = new Map<string, ShellAttempt>();
  private readonly fetch: FetchLike;
  private readonly now: () => number;
  private readonly authorizationTtlMs: number;
  private readonly handoffTtlMs: number;

  constructor(
    /** Users the login reads and creates; also used by the HTTP routes. */
    readonly users: UserService,
    /** Sessions this flow opens; also used by the HTTP routes. */
    readonly sessions: SessionService,
    private readonly options: OAuthServiceOptions,
  ) {
    this.fetch = options.fetch ?? ((url, init) => fetch(url, init));
    this.now = options.now ?? (() => Date.now());
    this.authorizationTtlMs = options.authorizationTtlMs ?? DEFAULT_AUTHORIZATION_TTL_MS;
    this.handoffTtlMs = options.handoffTtlMs ?? DEFAULT_HANDOFF_TTL_MS;
  }

  /** The providers the server is configured for, in a stable order. */
  availableProviders(): { id: AuthProvider; label: string }[] {
    return Object.entries(this.options.providers)
      .filter(([, credentials]) => credentials !== undefined)
      .map(([id]) => ({ id: id as AuthProvider, label: PROVIDERS[id as AuthProvider].label }));
  }

  /** True when at least one provider can be used. */
  get enabled(): boolean {
    return this.availableProviders().length > 0;
  }

  /**
   * Starts a login: returns the provider URL to send the browser to.
   *
   * `nickname` is the name the player picked in the app; it is checked here and
   * becomes the account's name if this login creates one. A returning account
   * keeps its registered name either way.
   *
   * @throws OAuthError `unavailable` when the provider is not configured,
   *   `nickname` when the chosen name is not usable.
   */
  start(provider: AuthProvider, returnTo: string, nickname?: string): string {
    const configured = this.configured(provider);
    this.prune();
    return this.beginAuthorization(configured, {
      returnTo: this.safeReturnTo(returnTo),
      nickname: this.usableNickname(nickname),
    });
  }

  /**
   * Starts a login for an app shell (native WebView, Electron): its browser
   * window cannot redirect back into the app, so the app polls
   * {@link pollAttempt} instead. Returns the provider URL for the system
   * browser and the attempt id — which never appears in a browser URL.
   *
   * @throws OAuthError `unavailable` when the provider is not configured,
   *   `nickname` when the chosen name is not usable.
   */
  beginAttempt(provider: AuthProvider, nickname?: string): { id: string; url: string } {
    const configured = this.configured(provider);
    this.prune();
    const chosen = this.usableNickname(nickname);
    const id = randomBytes(32).toString('base64url');
    const url = this.beginAuthorization(configured, { returnTo: null, attemptId: id, nickname: chosen });
    this.capMap(this.attempts, MAX_PENDING);
    this.attempts.set(id, { status: 'pending', expiresAt: this.now() + this.authorizationTtlMs });
    return { id, url };
  }

  /**
   * Validate a nickname the player wants to register: the lobby's name rules
   * plus the unique index. The app asks this before it sends anyone to a
   * provider, so a name clash does not surface after the OAuth round trip.
   */
  checkNickname(raw: string): NicknameCheck {
    const validation = this.users.validateNickname(raw);
    if (!validation.ok) return { available: false, reason: 'invalid' };
    if (this.users.isNicknameTaken(validation.name)) return { available: false, reason: 'taken' };
    return { available: true, nickname: validation.name };
  }

  /** The shell attempt behind an OAuth `state`, if that state belongs to one. */
  attemptIdOf(state: string): string | undefined {
    return this.pending.get(state)?.attemptId;
  }

  /** Marks an attempt as failed, so a polling app stops waiting for it. */
  failAttempt(attemptId: string | undefined, reason: OAuthFailure): void {
    if (attemptId === undefined) return;
    const attempt = this.attempts.get(attemptId);
    if (attempt === undefined) return;
    this.attempts.set(attemptId, { status: 'failed', reason, expiresAt: attempt.expiresAt });
  }

  /**
   * Answers a polling app: still waiting, the finished session, or why the
   * login failed. Single use — a finished or failed attempt is dropped, so the
   * token can be read exactly once.
   */
  pollAttempt(id: string): AttemptPoll {
    this.prune();
    const attempt = this.attempts.get(id);
    if (attempt === undefined) return { status: 'unknown' };
    if (attempt.status === 'pending') return { status: 'pending' };
    this.attempts.delete(id);
    if (attempt.status === 'failed') return { status: 'failed', reason: attempt.reason ?? 'unknown' };
    const user = attempt.userId === undefined ? undefined : this.users.findById(attempt.userId);
    if (attempt.token === undefined || user === undefined) return { status: 'failed', reason: 'unknown' };
    return { status: 'done', token: attempt.token, user };
  }

  /** The page the system browser lands on after a shell login. */
  donePageUrl(status: 'ok' | 'error' = 'ok'): string {
    return `${this.options.publicUrl.replace(/\/+$/, '')}/auth/done?status=${status}`;
  }

  /** Remembers `state` + PKCE verifier and builds the provider URL. */
  private beginAuthorization(
    configured: ConfiguredProvider,
    target: {
      readonly returnTo: string | null;
      readonly attemptId?: string;
      readonly nickname?: string;
    },
  ): string {
    this.capMap(this.pending, MAX_PENDING);
    const state = randomBytes(16).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    this.pending.set(state, {
      provider: configured.definition.id,
      verifier,
      returnTo: target.returnTo,
      attemptId: target.attemptId,
      nickname: target.nickname,
      expiresAt: this.now() + this.authorizationTtlMs,
    });
    return authorizationUrl({
      provider: configured.definition,
      credentials: configured.credentials,
      redirectUri: redirectUri(this.options.publicUrl, configured.definition.id),
      state,
      codeChallenge: codeChallenge(verifier),
    });
  }

  /**
   * Normalises a chosen nickname and refuses it unless it is free; undefined
   * stays undefined (the account is then named after the provider profile).
   */
  private usableNickname(raw: string | undefined): string | undefined {
    if (raw === undefined) return undefined;
    const check = this.checkNickname(raw);
    if (!check.available) {
      throw new OAuthError('nickname', `chosen nickname is ${check.reason}`);
    }
    return check.nickname;
  }

  /**
   * Finishes a login: code exchange, user lookup/creation, session, hand-off
   * code, redirect URL back to the app.
   */
  async complete(input: {
    provider: AuthProvider;
    code: string;
    state: string;
  }): Promise<CompletedLogin> {
    const configured = this.configured(input.provider);
    const pending = this.pending.get(input.state);
    // One attempt per state, whatever happens next (single use).
    this.pending.delete(input.state);
    if (pending === undefined || pending.provider !== input.provider) {
      throw new OAuthError('state', 'unknown or reused state');
    }
    if (pending.expiresAt < this.now()) {
      throw new OAuthError('state', 'login attempt expired');
    }
    const attemptId = pending.attemptId;
    const returnTo = pending.returnTo;
    if (attemptId === undefined && returnTo === null) {
      throw new OAuthError('unknown', 'pending login has no return target');
    }
    const accessToken = await this.exchangeCode(configured, input.code, pending.verifier);
    const identity = await this.readIdentity(configured, accessToken);
    const user = this.upsertUser(input.provider, identity, pending.nickname);
    const session = await this.sessions.issue(user.id);
    if (returnTo === null) {
      // Shell login: the token waits for the app to poll it, nothing goes
      // into the browser URL.
      const attempt = attemptId === undefined ? undefined : this.attempts.get(attemptId);
      if (attempt !== undefined && attemptId !== undefined) {
        this.attempts.set(attemptId, {
          status: 'done',
          token: session.token,
          userId: user.id,
          expiresAt: attempt.expiresAt,
        });
      }
      return { redirectUrl: this.donePageUrl('ok'), user };
    }
    const code = randomBytes(32).toString('base64url');
    this.handoffs.set(code, {
      token: session.token,
      userId: user.id,
      expiresAt: this.now() + this.handoffTtlMs,
    });
    return {
      redirectUrl: this.returnUrl(returnTo, code),
      user,
    };
  }

  /**
   * Trades a hand-off code for the session token. Single use: a second call
   * with the same code fails, which is what a leaked redirect URL runs into.
   */
  exchange(code: string): { token: string; user: User } | undefined {
    this.prune();
    const handoff = this.handoffs.get(code);
    if (handoff === undefined) return undefined;
    this.handoffs.delete(code);
    const user = this.users.findById(handoff.userId);
    if (user === undefined) return undefined;
    return { token: handoff.token, user };
  }

  /** Builds the app URL for an error return (`?auth_error=<reason>`). */
  errorRedirect(returnTo: string, reason: OAuthFailure): string {
    return this.returnUrl(this.safeReturnTo(returnTo), null, reason);
  }

  private configured(provider: AuthProvider): ConfiguredProvider {
    const credentials = this.options.providers[provider];
    if (credentials === undefined) {
      throw new OAuthError('unavailable', `provider ${provider} is not configured`);
    }
    return { definition: PROVIDERS[provider], credentials };
  }

  /** Exchanges the authorization code; returns the provider's access token. */
  private async exchangeCode(
    configured: ConfiguredProvider,
    code: string,
    verifier: string,
  ): Promise<string> {
    // Reddit wants the credentials as HTTP Basic auth instead of the body.
    const basicAuth = configured.definition.tokenUsesBasicAuth
      ? `Basic ${Buffer.from(
          `${configured.credentials.clientId}:${configured.credentials.clientSecret}`,
        ).toString('base64')}`
      : undefined;
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(this.options.publicUrl, configured.definition.id),
      ...(basicAuth === undefined
        ? {
            client_id: configured.credentials.clientId,
            client_secret: configured.credentials.clientSecret,
          }
        : {}),
      ...(configured.definition.usesPkce ? { code_verifier: verifier } : {}),
    });
    let payload: unknown;
    try {
      const response = await this.fetch(configured.definition.tokenUrl, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
          ...(basicAuth === undefined ? {} : { authorization: basicAuth }),
        },
        body: body.toString(),
      });
      if (!response.ok) {
        throw new OAuthError('exchange', `token endpoint answered ${response.status}`);
      }
      payload = await response.json();
    } catch (err) {
      if (err instanceof OAuthError) throw err;
      throw new OAuthError('exchange', 'token exchange failed', { cause: err });
    }
    const token =
      payload !== null && typeof payload === 'object'
        ? (payload as Record<string, unknown>)['access_token']
        : undefined;
    if (typeof token !== 'string' || token.length === 0) {
      throw new OAuthError('exchange', 'token endpoint returned no access token');
    }
    return token;
  }

  /** Reads the provider identity; the access token is not kept. */
  private async readIdentity(
    configured: ConfiguredProvider,
    accessToken: string,
  ): Promise<ProviderIdentity> {
    let payload: unknown;
    try {
      const response = await this.fetch(configured.definition.userInfoUrl, {
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
          ...configured.definition.userInfoHeaders,
        },
      });
      if (!response.ok) {
        throw new OAuthError('userinfo', `user info endpoint answered ${response.status}`);
      }
      payload = await response.json();
    } catch (err) {
      if (err instanceof OAuthError) throw err;
      throw new OAuthError('userinfo', 'user info request failed', { cause: err });
    }
    const identity = configured.definition.parseUserInfo(payload);
    if (identity === null) throw new OAuthError('userinfo', 'user info had no usable id');
    if (configured.definition.revokeUrl !== undefined) {
      // Twitch expects apps to revoke tokens they no longer need. Best effort:
      // a failing call never fails the login — the token is dropped either way.
      await this
        .fetch(configured.definition.revokeUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: configured.credentials.clientId,
            token: accessToken,
          }).toString(),
        })
        .catch(() => undefined);
    }
    return identity;
  }

  /**
   * Finds the user of that provider identity, or creates one. A returning
   * account keeps its registered name; a new one takes the nickname the player
   * picked in the app (`chosen`), or — for a login started without one — the
   * provider's display name made unique.
   */
  private upsertUser(
    provider: AuthProvider,
    identity: ProviderIdentity,
    chosen: string | undefined,
  ): User {
    const existing = this.users.findByProvider(provider, identity.providerUserId);
    if (existing !== undefined) {
      this.users.touchLogin(existing.id);
      return existing;
    }
    if (chosen !== undefined) {
      try {
        return this.users.create({
          nickname: chosen,
          provider,
          providerUserId: identity.providerUserId,
        });
      } catch (err) {
        // Somebody else registered the same name between the check in the app
        // and this insert: report it instead of silently renaming the account.
        if (err instanceof NicknameTakenError || err instanceof InvalidNicknameError) {
          throw new OAuthError('nickname', 'chosen nickname is no longer available', { cause: err });
        }
        throw err;
      }
    }
    const base = this.baseNickname(identity.name);
    for (let attempt = 1; attempt <= 99; attempt++) {
      const candidate = suffixName(base, attempt);
      try {
        return this.users.create({
          nickname: candidate,
          provider,
          providerUserId: identity.providerUserId,
        });
      } catch (err) {
        // Taken: try the next suffix. Anything else is a real error.
        if (err instanceof NicknameTakenError) continue;
        throw err;
      }
    }
    throw new OAuthError('unknown', 'no free nickname for the new account');
  }

  /** Turns a provider display name into something the lobby rules accept. */
  private baseNickname(name: string): string {
    const cleaned = name
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N} _-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const validation = validateProfileName(cleaned, DEFAULT_NAME_RULES);
    if (validation.ok) return validation.name;
    // Too short / blocked: fall back to a neutral name, the suffix loop makes
    // it unique.
    return validateProfileName('Trainer', DEFAULT_NAME_RULES).ok ? 'Trainer' : 'Player';
  }

  /**
   * Only app origins may receive the one-time code. Anything else falls back
   * to the server's own origin (the web build), never to the foreign URL.
   */
  private safeReturnTo(returnTo: string): string {
    const fallback = this.options.publicUrl.replace(/\/+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(returnTo);
    } catch {
      return fallback;
    }
    const allowed = this.options.allowedReturnOrigins.map((origin) => origin.toLowerCase());
    return allowed.includes(parsed.origin.toLowerCase()) ? parsed.toString() : fallback;
  }

  /** `<returnTo>?auth_code=…` or `<returnTo>?auth_error=…`. */
  private returnUrl(returnTo: string, code: string | null, error?: OAuthFailure): string {
    const url = new URL(returnTo);
    if (code === null) url.searchParams.set('auth_error', error ?? 'unknown');
    else url.searchParams.set('auth_code', code);
    return url.toString();
  }

  /** Drops expired attempts and codes; called on every start/exchange. */
  private prune(): void {
    const now = this.now();
    for (const [state, pending] of this.pending) {
      if (pending.expiresAt < now) this.pending.delete(state);
    }
    for (const [code, handoff] of this.handoffs) {
      if (handoff.expiresAt < now) this.handoffs.delete(code);
    }
    for (const [id, attempt] of this.attempts) {
      if (attempt.expiresAt < now) this.attempts.delete(id);
    }
  }

  /** Keeps an in-memory map bounded: drops the entry that expires first. */
  private capMap(map: Map<string, { readonly expiresAt: number }>, limit: number): void {
    if (map.size < limit) return;
    const oldest = [...map.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0];
    if (oldest !== undefined) map.delete(oldest[0]);
  }
}

/** Base64url SHA-256 of the PKCE verifier. */
function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/** `base`, `base 2`, `base 3` … within the name length limit. */
function suffixName(base: string, attempt: number): string {
  if (attempt === 1) return base;
  const suffix = ` ${attempt}`;
  const room = Math.max(1, DEFAULT_NAME_RULES.maxLength - suffix.length);
  const trimmed = [...base].slice(0, room).join('');
  return `${trimmed}${suffix}`;
}
