/**
 * JWT session tokens (docs/multiplayer-server-concept.md, "Login modes").
 *
 * A token is a signed HS256 JWT: `sub` is the user id, `jti` the session row,
 * `iss` / `aud` pin it to this server. Signing and verification go through
 * `jose` (OpenID-certified, no dependencies) instead of hand-written HMAC
 * code, so the algorithm is checked on verify and none of the classic JWT
 * mistakes (alg `none`, algorithm confusion) are available here.
 *
 * The token is self-contained, but *not* self-sufficient: {@link verify}
 * only proves the signature and the claims. Whether the session is still
 * valid (not revoked, not expired in the database) is decided by
 * `session-service.ts` — a JWT cannot be taken back on its own.
 */

import { jwtVerify, SignJWT, type JWTPayload } from 'jose';

/** Only symmetric HS256; the server issues and verifies its own tokens. */
export const JWT_ALGORITHM = 'HS256';

/** `iss` claim: tokens are only accepted from this server. */
export const JWT_ISSUER = 'pkmn-clash';

/** `aud` claim: a token issued for another service is rejected. */
export const JWT_AUDIENCE = 'pkmn-clash-server';

/** Minimum length of the shared secret (256 bit for HS256, as bytes → chars). */
export const MIN_SECRET_LENGTH = 32;

/** What a verified token states. */
export interface SessionClaims {
  /** `sub` — the user the session belongs to. */
  readonly userId: string;
  /** `jti` — the session row id. */
  readonly sessionId: string;
  /** `exp` as a date. */
  readonly expiresAt: Date;
  /** `iat` as a date. */
  readonly issuedAt: Date;
}

/** Thrown when a token is malformed, forged, expired or foreign. */
export class InvalidTokenError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'InvalidTokenError';
  }
}

/** Signs and verifies session tokens with one shared secret. */
export class SessionTokens {
  private readonly key: Uint8Array;

  /**
   * @param secret shared HMAC secret (config `JWT_SECRET`). At least
   *   {@link MIN_SECRET_LENGTH} characters; a shorter one throws, so a weak
   *   secret fails at startup instead of silently signing weak tokens.
   */
  constructor(secret: string) {
    if (secret.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `JWT secret must be at least ${MIN_SECRET_LENGTH} characters (got ${secret.length})`,
      );
    }
    this.key = new TextEncoder().encode(secret);
  }

  /** Issues a token for one session. */
  async sign(input: {
    userId: string;
    sessionId: string;
    issuedAt: Date;
    expiresAt: Date;
  }): Promise<string> {
    const issuedAtSeconds = Math.floor(input.issuedAt.getTime() / 1000);
    const expiresAtSeconds = Math.floor(input.expiresAt.getTime() / 1000);
    return new SignJWT({})
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setSubject(input.userId)
      .setJti(input.sessionId)
      .setIssuedAt(issuedAtSeconds)
      .setExpirationTime(expiresAtSeconds)
      .sign(this.key);
  }

  /**
   * Verifies signature, issuer, audience and expiry.
   *
   * @throws InvalidTokenError on any of them — callers treat a failed
   *   verification as "no session", never as a server error.
   */
  async verify(token: string): Promise<SessionClaims> {
    let payload: JWTPayload;
    let protectedHeader: { alg?: string };
    try {
      const verified = await jwtVerify(token, this.key, {
        algorithms: [JWT_ALGORITHM],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
      payload = verified.payload;
      protectedHeader = verified.protectedHeader;
    } catch (err) {
      throw new InvalidTokenError('token verification failed', { cause: err });
    }
    if (protectedHeader.alg !== JWT_ALGORITHM) {
      throw new InvalidTokenError('unexpected token algorithm');
    }
    const { sub: userId, jti: sessionId, exp: expiresAt, iat: issuedAt } = payload;
    if (typeof userId !== 'string' || userId.length === 0) {
      throw new InvalidTokenError('token has no subject');
    }
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw new InvalidTokenError('token has no session id');
    }
    if (typeof expiresAt !== 'number' || typeof issuedAt !== 'number') {
      throw new InvalidTokenError('token has no expiry');
    }
    return {
      userId,
      sessionId,
      expiresAt: new Date(expiresAt * 1000),
      issuedAt: new Date(issuedAt * 1000),
    };
  }
}
