/**
 * The login API on the server's own HTTP port (docs/multiplayer-server-concept.md,
 * "Login modes"). Everything lives under `/auth/`:
 *
 *   GET    /auth/providers          which providers are switched on (for the dialog)
 *   POST   /auth/nickname           { nickname } → { available, nickname? | reason? }
 *   GET    /auth/<provider>/start   redirects the browser to the provider
 *   GET    /auth/<provider>/callback provider comes back here, we redirect to the app
 *   POST   /auth/session            { code } → { token, user }  (the hand-off exchange)
 *   GET    /auth/me                 the account behind a bearer token
 *   POST   /auth/logout             ends this session
 *   DELETE /auth/account            deletes the account and every session
 *   POST   /auth/attempt            { provider } → { id, url }  (app shells: poll instead)
 *   GET    /auth/attempt/<id>       { status: 'pending' | 'done' | 'failed' | 'unknown' }
 *   GET    /auth/done               the "you can close this window" page
 *
 * The session token never travels in a URL: the redirect carries a one-time
 * code (`oauth-service.ts`), and only the POST above yields the JWT. App
 * shells (native WebView, Electron) have no URL to return to, so they poll
 * their attempt instead. The app shells call these routes cross-origin, so
 * responses carry CORS headers for the configured app origins — and only for
 * those.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ServerConfig } from '../config';
import type { RequestRouter } from '../contracts';
import type { User } from '../auth/user-service';
import { OAuthError, type OAuthFailure, type OAuthService } from '../auth/oauth-service';
import { AUTH_PROVIDERS, type AuthProvider } from '../db/schema';
import { ServerLogger } from '../logger';

/** Largest accepted JSON body of a login request (a code and nothing else). */
const MAX_BODY_BYTES = 1024;

/** What the client may see of a user. */
export interface ClientUser {
  readonly id: string;
  readonly nickname: string;
  /** ISO timestamp. */
  readonly createdAt: string;
}

/**
 * Dependencies of the API. `oauth` carries the user and session services with
 * it; `undefined` means the login is switched off (no database or no JWT
 * secret), and then only `/auth/providers` answers — with `enabled: false`.
 */
export interface AuthApiDeps {
  readonly config: ServerConfig;
  readonly oauth: OAuthService | undefined;
}

/** Routes `/auth/*` on the server's HTTP port. */
export class AuthHttpApi implements RequestRouter {
  private readonly log = ServerLogger.for('AuthApi');
  /** The login service; undefined when the feature is switched off. */
  readonly oauth: OAuthService | undefined;

  constructor(private readonly deps: AuthApiDeps) {
    this.oauth = deps.oauth;
  }

  handle(request: IncomingMessage, response: ServerResponse): boolean {
    const method = request.method ?? 'GET';
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/auth/')) return false;

    // CORS: the app shells live on another origin (capacitor://localhost, …),
    // the web build on the same one. Preflight is answered here.
    const origin = this.applyCors(request, response);
    if (method === 'OPTIONS') {
      response.writeHead(204).end();
      return true;
    }
    if (origin === 'forbidden') {
      writeJson(response, 403, { error: 'origin not allowed' });
      return true;
    }

    const parts = url.pathname.split('/').filter((part) => part.length > 0);
    // parts[0] is 'auth' for every route below.
    if (parts.length === 2 && parts[1] === 'providers') {
      writeJson(response, 200, this.providersView());
      return true;
    }
    if (parts.length === 2 && parts[1] === 'session' && method === 'POST') {
      void this.exchangeHandoff(request, response);
      return true;
    }
    if (parts.length === 2 && parts[1] === 'me' && method === 'GET') {
      void this.me(request, response);
      return true;
    }
    if (parts.length === 2 && parts[1] === 'logout' && method === 'POST') {
      void this.logout(request, response);
      return true;
    }
    if (parts.length === 2 && parts[1] === 'account' && method === 'DELETE') {
      void this.deleteAccount(request, response);
      return true;
    }
    if (parts.length === 2 && parts[1] === 'nickname' && method === 'POST') {
      void this.checkNickname(request, response);
      return true;
    }
    if (parts.length === 2 && parts[1] === 'attempt' && method === 'POST') {
      void this.beginAttempt(request, response);
      return true;
    }
    if (parts.length === 3 && parts[1] === 'attempt' && parts[2] !== undefined && method === 'GET') {
      this.pollAttempt(parts[2], response);
      return true;
    }
    if (parts.length === 2 && parts[1] === 'done' && method === 'GET') {
      this.donePage(url, response);
      return true;
    }
    if (parts.length === 3 && parts[1] !== undefined && parts[2] === 'start' && method === 'GET') {
      this.start(parts[1], url, response, request);
      return true;
    }
    if (
      parts.length === 3 &&
      parts[1] !== undefined &&
      parts[2] === 'callback' &&
      method === 'GET'
    ) {
      void this.callback(parts[1], url, response);
      return true;
    }
    writeJson(response, 404, { error: 'not found' });
    return true;
  }

  /** `{ enabled, providers }` — the dialog shows only what can work. */
  private providersView(): { enabled: boolean; providers: { id: string; label: string }[] } {
    const providers = this.deps.oauth?.availableProviders() ?? [];
    return { enabled: providers.length > 0, providers };
  }

  /** Redirects to the provider; `?return=<app url>` limits where we may land. */
  private start(
    rawProvider: string,
    url: URL,
    response: ServerResponse,
    request: IncomingMessage,
  ): void {
    const provider = asProvider(rawProvider);
    if (provider === null || this.deps.oauth === undefined) {
      writeJson(response, 404, { error: 'unknown provider' });
      return;
    }
    const fallback = this.deps.config.publicUrl ?? `https://${request.headers.host ?? 'localhost'}`;
    const returnTo = url.searchParams.get('return') ?? fallback;
    const nickname = url.searchParams.get('nickname') ?? undefined;
    try {
      const target = this.deps.oauth.start(provider, returnTo, nickname);
      redirect(response, target);
    } catch (err) {
      const reason = err instanceof OAuthError ? err.reason : 'unknown';
      this.log.warn('start', 'login start failed', { provider, reason });
      redirect(response, this.deps.oauth.errorRedirect(returnTo, reason));
    }
  }

  /** Provider callback: finish the login and hand a one-time code to the app. */
  private async callback(rawProvider: string, url: URL, response: ServerResponse): Promise<void> {
    const provider = asProvider(rawProvider);
    const oauth = this.deps.oauth;
    const fallback = this.deps.config.publicUrl ?? '/';
    if (provider === null || oauth === undefined) {
      writeJson(response, 404, { error: 'unknown provider' });
      return;
    }
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    // A shell login (POST /auth/attempt) reports back by polling; its browser
    // window only shows the "close me" page.
    const attemptId = state === null ? undefined : oauth.attemptIdOf(state);
    if (url.searchParams.get('error') !== null || code === null || state === null) {
      // The player cancelled at the provider, or the provider refused.
      this.log.info('callback', 'login aborted by the provider', { provider });
      oauth.failAttempt(attemptId, 'exchange');
      redirect(
        response,
        attemptId === undefined ? oauth.errorRedirect(fallback, 'exchange') : oauth.donePageUrl('error'),
      );
      return;
    }
    try {
      const completed = await oauth.complete({ provider, code, state });
      this.log.info('callback', 'login completed', { provider, userId: completed.user.id });
      redirect(response, completed.redirectUrl);
    } catch (err) {
      const reason: OAuthFailure = err instanceof OAuthError ? err.reason : 'unknown';
      this.log.warn('callback', 'login failed', {
        provider,
        reason,
        err: reason === 'unknown' ? err : undefined,
      });
      oauth.failAttempt(attemptId, reason);
      redirect(
        response,
        attemptId === undefined ? oauth.errorRedirect(fallback, reason) : oauth.donePageUrl('error'),
      );
    }
  }

  /** `POST /auth/nickname`: is this name free? Asked before the provider hop. */
  private async checkNickname(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    const raw = body?.['nickname'];
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      writeJson(response, 400, { error: 'nickname required' });
      return;
    }
    const oauth = this.deps.oauth;
    if (oauth === undefined) {
      // Without a login there is nothing to register either.
      writeJson(response, 404, { error: 'login disabled' });
      return;
    }
    writeJson(response, 200, oauth.checkNickname(raw));
  }

  /** `POST /auth/attempt`: an app shell asks for a login it can poll. */
  private async beginAttempt(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const body = await readJson(request);
    const raw = body?.['provider'];
    const provider = typeof raw === 'string' ? asProvider(raw) : null;
    const chosen = body?.['nickname'];
    const nickname = typeof chosen === 'string' ? chosen : undefined;
    const oauth = this.deps.oauth;
    if (provider === null || oauth === undefined) {
      writeJson(response, 404, { error: 'unknown provider' });
      return;
    }
    try {
      const attempt = oauth.beginAttempt(provider, nickname);
      this.log.info('beginAttempt', 'shell login started', { provider });
      writeJson(response, 200, attempt);
    } catch (err) {
      const reason: OAuthFailure = err instanceof OAuthError ? err.reason : 'unknown';
      this.log.warn('beginAttempt', 'login start failed', { provider, reason });
      writeJson(response, 400, { error: reason });
    }
  }

  /** `GET /auth/attempt/<id>`: the app asks whether its login is done. */
  private pollAttempt(id: string, response: ServerResponse): void {
    const result = this.deps.oauth?.pollAttempt(id) ?? { status: 'unknown' as const };
    if (result.status === 'done') {
      writeJson(response, 200, {
        status: 'done',
        token: result.token,
        user: clientUser(result.user),
      });
      return;
    }
    writeJson(response, 200, result);
  }

  /** The page the system browser shows after a shell login. */
  private donePage(url: URL, response: ServerResponse): void {
    writeHtml(response, 200, donePageHtml(url.searchParams.get('status') !== 'error'));
  }

  /** Posts the one-time code, receives the session token. */
  private async exchangeHandoff(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const body = await readJson(request);
    const code = typeof body?.['code'] === 'string' ? body['code'] : null;
    if (code === null) {
      writeJson(response, 400, { error: 'code required' });
      return;
    }
    const exchanged = this.deps.oauth?.exchange(code);
    if (exchanged === undefined) {
      // Unknown, already used or expired: the same answer for all three.
      writeJson(response, 400, { error: 'invalid code' });
      return;
    }
    writeJson(response, 200, { token: exchanged.token, user: clientUser(exchanged.user) });
  }

  /** The account behind the bearer token. */
  private async me(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const session = await this.authenticate(request);
    if (session === null) {
      writeJson(response, 401, { error: 'unauthorized' });
      return;
    }
    writeJson(response, 200, { user: clientUser(session.user) });
  }

  /** Ends the presented session (idempotent). */
  private async logout(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const session = await this.authenticate(request);
    if (session === null) {
      writeJson(response, 401, { error: 'unauthorized' });
      return;
    }
    this.deps.oauth?.sessions.revoke(session.sessionId);
    writeJson(response, 200, { ok: true });
  }

  /** Deletes the account: sessions cascade, the nickname is free again. */
  private async deleteAccount(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const session = await this.authenticate(request);
    if (session === null) {
      writeJson(response, 401, { error: 'unauthorized' });
      return;
    }
    this.deps.oauth?.sessions.revokeAllForUser(session.user.id);
    this.deps.oauth?.users.delete(session.user.id);
    this.log.info('deleteAccount', 'account deleted', { userId: session.user.id });
    writeJson(response, 200, { ok: true });
  }

  /** Resolves `Authorization: Bearer <jwt>` to a live session and its user. */
  private async authenticate(
    request: IncomingMessage,
  ): Promise<{ sessionId: string; user: User } | null> {
    const header = request.headers.authorization;
    if (header === undefined || !header.toLowerCase().startsWith('bearer ')) return null;
    const token = header.slice('bearer '.length).trim();
    if (token.length === 0) return null;
    const oauth = this.deps.oauth;
    if (oauth === undefined) return null;
    const session = await oauth.sessions.verify(token);
    if (session === undefined) return null;
    const user = oauth.users.findById(session.userId);
    if (user === undefined) return null;
    return { sessionId: session.sessionId, user };
  }

  /**
   * Sets the CORS headers for a known app origin. Returns the request origin,
   * an empty string when the request carries none, or `forbidden` when the
   * origin is not configured — the caller then answers 403.
   */
  private applyCors(
    request: IncomingMessage,
    response: ServerResponse,
  ): string | 'forbidden' {
    const origin = request.headers.origin;
    response.setHeader('vary', 'origin');
    if (origin === undefined) return '';
    const allowed = this.allowedOrigins();
    if (!allowed.includes(origin.toLowerCase())) return 'forbidden';
    response.setHeader('access-control-allow-origin', origin);
    response.setHeader('access-control-allow-methods', 'GET, POST, DELETE, OPTIONS');
    response.setHeader('access-control-allow-headers', 'authorization, content-type');
    response.setHeader('access-control-max-age', '600');
    return origin;
  }

  /** App origins: the configured `ALLOWED_ORIGINS` plus the public URL's own. */
  private allowedOrigins(): string[] {
    const self = this.deps.config.publicUrl;
    const origins = this.deps.config.allowedOrigins.map((entry) => entry.toLowerCase());
    if (self !== undefined) {
      try {
        origins.push(new URL(self).origin.toLowerCase());
      } catch {
        // an invalid public URL is already rejected by the config
      }
    }
    return origins;
  }
}

/** User → wire shape (never provider ids or internal timestamps). */
function clientUser(user: User): ClientUser {
  return { id: user.id, nickname: user.nickname, createdAt: user.createdAt.toISOString() };
}

/** Narrow a path segment to a provider id. */
function asProvider(raw: string): AuthProvider | null {
  return (AUTH_PROVIDERS as readonly string[]).includes(raw) ? (raw as AuthProvider) : null;
}

/** 302 to `target`. */
function redirect(response: ServerResponse, target: string): void {
  response.writeHead(302, { location: target, 'content-length': 0 }).end();
}

/** JSON reply with the request's CORS headers already set by the caller. */
function writeJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  response.end(payload);
}

/** HTML reply (the login return page). */
function writeHtml(response: ServerResponse, status: number, html: string): void {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  });
  response.end(html);
}

/**
 * The page the system browser lands on after a shell login: the app polls for
 * the session, so all this window has to say is that it can be closed. German,
 * like the rest of the UI; it is the one page without the app's i18n.
 */
function donePageHtml(ok: boolean): string {
  const title = ok ? 'Anmeldung abgeschlossen' : 'Anmeldung nicht abgeschlossen';
  const text = ok
    ? 'Du kannst dieses Fenster schließen und zurück zur App wechseln.'
    : 'Du kannst dieses Fenster schließen und es in der App erneut versuchen.';
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; background: #f4f5f8;
    color: #1c1c1e; padding: 24px; text-align: center; }
  main { max-width: 22rem; }
  h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
  p { margin: 0; opacity: 0.75; }
  @media (prefers-color-scheme: dark) {
    body { background: #16181d; color: #f2f2f7; }
  }
</style>
</head>
<body><main><h1>${title}</h1><p>${text}</p></main></body>
</html>
`;
}

/** Reads a small JSON body; undefined for anything unusable. */
async function readJson(request: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(buffer);
  }
  if (size === 0) return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed !== null && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}
