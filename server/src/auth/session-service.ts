/**
 * Login sessions backed by signed JWTs (docs/multiplayer-server-concept.md,
 * "Login modes").
 *
 * The token is a JWT (`jwt.ts`) *and* a row in `sessions`. The signature alone
 * would be enough to trust the claims, but not to take them back: a logout, a
 * "sign out everywhere" or a deleted account has to invalidate tokens that are
 * still unexpired. The row is that switch — verification always checks it.
 *
 * The token never travels in a URL and, in the app, never into `localStorage`
 * on native platforms: the client stores it in the platform keystore and sends
 * it in the `hello` message over the established `wss://` connection.
 */

import { randomUUID } from 'node:crypto';
import { and, eq, isNull, lt } from 'drizzle-orm';
import type { ServerOrm } from '../db/database';
import { sessions } from '../db/schema';
import { InvalidTokenError, SessionTokens } from './jwt';

/** Lifetime of a session; a login is expected to last this long without use. */
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** One row of `sessions`. */
export interface Session {
  readonly id: string;
  readonly userId: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
}

/** What a successfully verified token resolves to. */
export interface AuthenticatedSession {
  /** The token's user (`sub`). */
  readonly userId: string;
  /** The session row (`jti`). */
  readonly sessionId: string;
  /** When the token expires (JWT `exp`, mirrored in the row). */
  readonly expiresAt: Date;
}

export interface SessionServiceOptions {
  /** Clock, injectable for specs. */
  now?: () => Date;
  /** Session lifetime; defaults to {@link DEFAULT_SESSION_TTL_MS}. */
  ttlMs?: number;
  /** Session id generator, injectable for specs. */
  newId?: () => string;
}

/** Issues, verifies and revokes session tokens. */
export class SessionService {
  private readonly now: () => Date;
  private readonly ttlMs: number;
  private readonly newId: () => string;

  constructor(
    private readonly db: ServerOrm,
    private readonly tokens: SessionTokens,
    options: SessionServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.ttlMs = options.ttlMs ?? DEFAULT_SESSION_TTL_MS;
    this.newId = options.newId ?? randomUUID;
  }

  /**
   * Opens a session for a user: one row plus the signed token for the client.
   * Called once per successful login; the previous session is *not* deleted,
   * so the same account can be signed in on the phone and the desktop.
   */
  async issue(userId: string): Promise<{ token: string; session: Session }> {
    const createdAt = this.now();
    const expiresAt = new Date(createdAt.getTime() + this.ttlMs);
    const session: Session = {
      id: this.newId(),
      userId,
      createdAt,
      expiresAt,
      revokedAt: null,
    };
    this.db
      .insert(sessions)
      .values({
        id: session.id,
        userId: session.userId,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        revokedAt: null,
      })
      .run();
    const token = await this.tokens.sign({
      userId,
      sessionId: session.id,
      issuedAt: createdAt,
      expiresAt,
    });
    return { token, session };
  }

  /**
   * Verifies a token and its session row. Returns undefined for anything that
   * is not a live session (bad signature, expired, revoked, user deleted), so
   * callers can treat every failure the same way: as "guest".
   */
  async verify(token: string): Promise<AuthenticatedSession | undefined> {
    let claims;
    try {
      claims = await this.tokens.verify(token);
    } catch (err) {
      if (err instanceof InvalidTokenError) return undefined;
      throw err;
    }
    const row = this.db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.id, claims.sessionId),
          eq(sessions.userId, claims.userId),
          isNull(sessions.revokedAt),
        ),
      )
      .get();
    if (row === undefined) return undefined;
    if (row.expiresAt.getTime() <= this.now().getTime()) return undefined;
    return { userId: row.userId, sessionId: row.id, expiresAt: row.expiresAt };
  }

  /** Ends one session (logout). Idempotent. */
  revoke(sessionId: string): void {
    this.db
      .update(sessions)
      .set({ revokedAt: this.now() })
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
      .run();
  }

  /** Ends every session of a user ("sign out everywhere", account deletion). */
  revokeAllForUser(userId: string): void {
    this.db
      .update(sessions)
      .set({ revokedAt: this.now() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
      .run();
  }

  /** Sessions of a user, newest first (no tokens, just the rows). */
  listForUser(userId: string): Session[] {
    return this.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, userId))
      .all()
      .map(toSession)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  /**
   * Deletes expired session rows. Revoked rows are kept until they expire, so
   * "sign out everywhere" leaves a trace for the duration of a session.
   * Returns the number of deleted rows.
   */
  deleteExpired(): number {
    const result = this.db
      .delete(sessions)
      .where(lt(sessions.expiresAt, this.now()))
      .run();
    return result.changes;
  }
}

/** Narrows a row into the {@link Session} interface. */
function toSession(row: typeof sessions.$inferSelect): Session {
  return {
    id: row.id,
    userId: row.userId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt ?? null,
  };
}
