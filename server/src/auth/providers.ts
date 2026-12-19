/**
 * Login providers (docs/multiplayer-server-concept.md, "Login modes").
 *
 * Plain OAuth 2.0 authorization-code flow, one entry per provider. Google,
 * Twitch and Microsoft are OIDC providers, GitHub, Discord and Reddit are
 * plain OAuth 2.0; the differences are only endpoints, scopes and the
 * user-info shape, which is why they live in one table instead of several
 * code paths.
 *
 * Every provider returns only what the server needs: the provider's user id
 * (`sub` / `id`) and a display name. No e-mail, no avatar, no token is stored.
 */

import type { AuthProvider } from '../db/schema';

/** What a provider's user-info endpoint has to yield. */
export interface ProviderIdentity {
  /** The provider's own user id — the value that is stored. */
  readonly providerUserId: string;
  /** Suggested display name (validated and made unique by the caller). */
  readonly name: string;
}

/** One provider: endpoints, scope and how to read its user info. */
export interface ProviderDefinition {
  readonly id: AuthProvider;
  /** Label for the dialog button; the client translates it itself. */
  readonly label: string;
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly userInfoUrl: string;
  readonly scope: string;
  /** Whether the authorization request carries a PKCE challenge. */
  readonly usesPkce: boolean;
  /** Whether the token endpoint wants HTTP Basic auth instead of credentials
   * in the request body (Reddit insists on Basic). */
  readonly tokenUsesBasicAuth?: boolean;
  /** Best-effort revocation of the access token after the identity was read
   * (Twitch expects apps to revoke tokens they no longer need). */
  readonly revokeUrl?: string;
  /** Extra headers for the user-info request (GitHub insists on a User-Agent). */
  readonly userInfoHeaders?: Readonly<Record<string, string>>;
  /** Reads the identity out of an unknown JSON body; null = unusable answer. */
  readonly parseUserInfo: (raw: unknown) => ProviderIdentity | null;
}

/** Reads a string field of an unknown object. */
function field(raw: unknown, key: string): string | null {
  if (raw === null || typeof raw !== 'object') return null;
  const value = (raw as Record<string, unknown>)[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Reads a numeric or string id field and returns it as a string. */
function idField(raw: unknown, key: string): string | null {
  if (raw === null || typeof raw !== 'object') return null;
  const value = (raw as Record<string, unknown>)[key];
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

const GOOGLE: ProviderDefinition = {
  id: 'google',
  label: 'Google',
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  userInfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
  scope: 'openid profile',
  usesPkce: true,
  parseUserInfo: (raw) => {
    const providerUserId = idField(raw, 'sub');
    if (providerUserId === null) return null;
    return {
      providerUserId,
      name: field(raw, 'name') ?? field(raw, 'given_name') ?? 'Trainer',
    };
  },
};

const GITHUB: ProviderDefinition = {
  id: 'github',
  label: 'GitHub',
  authorizeUrl: 'https://github.com/login/oauth/authorize',
  tokenUrl: 'https://github.com/login/oauth/access_token',
  userInfoUrl: 'https://api.github.com/user',
  scope: 'read:user',
  usesPkce: true,
  userInfoHeaders: { Accept: 'application/vnd.github+json', 'User-Agent': 'pkmn-clash-server' },
  parseUserInfo: (raw) => {
    const providerUserId = idField(raw, 'id');
    if (providerUserId === null) return null;
    return {
      providerUserId,
      name: field(raw, 'name') ?? field(raw, 'login') ?? 'Trainer',
    };
  },
};

const DISCORD: ProviderDefinition = {
  id: 'discord',
  label: 'Discord',
  authorizeUrl: 'https://discord.com/oauth2/authorize',
  tokenUrl: 'https://discord.com/api/oauth2/token',
  userInfoUrl: 'https://discord.com/api/users/@me',
  scope: 'identify',
  usesPkce: true,
  parseUserInfo: (raw) => {
    const providerUserId = idField(raw, 'id');
    if (providerUserId === null) return null;
    return {
      providerUserId,
      name: field(raw, 'global_name') ?? field(raw, 'username') ?? 'Trainer',
    };
  },
};

const TWITCH: ProviderDefinition = {
  id: 'twitch',
  label: 'Twitch',
  authorizeUrl: 'https://id.twitch.tv/oauth2/authorize',
  tokenUrl: 'https://id.twitch.tv/oauth2/token',
  userInfoUrl: 'https://id.twitch.tv/oauth2/userinfo',
  revokeUrl: 'https://id.twitch.tv/oauth2/revoke',
  scope: 'openid',
  usesPkce: false, // not documented by Twitch; state protects the flow
  parseUserInfo: (raw) => {
    const providerUserId = idField(raw, 'sub');
    if (providerUserId === null) return null;
    return { providerUserId, name: field(raw, 'preferred_username') ?? 'Trainer' };
  },
};

const MICROSOFT: ProviderDefinition = {
  id: 'microsoft',
  label: 'Microsoft',
  authorizeUrl: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize',
  tokenUrl: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
  userInfoUrl: 'https://graph.microsoft.com/oidc/userinfo',
  scope: 'openid',
  usesPkce: true,
  parseUserInfo: (raw) => {
    const providerUserId = idField(raw, 'sub');
    if (providerUserId === null) return null;
    return { providerUserId, name: field(raw, 'name') ?? 'Trainer' };
  },
};

const REDDIT: ProviderDefinition = {
  id: 'reddit',
  label: 'Reddit',
  authorizeUrl: 'https://www.reddit.com/api/v1/authorize',
  tokenUrl: 'https://www.reddit.com/api/v1/access_token',
  userInfoUrl: 'https://oauth.reddit.com/api/v1/me',
  scope: 'identity',
  usesPkce: false, // Reddit: state protects the flow
  tokenUsesBasicAuth: true, // the token endpoint wants HTTP Basic, not body credentials
  userInfoHeaders: { 'User-Agent': 'pkmn-clash-server' },
  parseUserInfo: (raw) => {
    const rawId = idField(raw, 'id');
    if (rawId === null) return null;
    return {
      // The base36 id is stored without the "t2_" prefix (docs, provider table).
      providerUserId: rawId.replace(/^t2_/, ''),
      name: field(raw, 'name') ?? 'Trainer',
    };
  },
};

/** All providers, keyed by their id. */
export const PROVIDERS: Readonly<Record<AuthProvider, ProviderDefinition>> = {
  google: GOOGLE,
  github: GITHUB,
  discord: DISCORD,
  twitch: TWITCH,
  microsoft: MICROSOFT,
  reddit: REDDIT,
};

/** Client credentials of one configured provider. */
export interface ProviderCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** A provider that is switched on: definition plus credentials. */
export interface ConfiguredProvider {
  readonly definition: ProviderDefinition;
  readonly credentials: ProviderCredentials;
}

/** The redirect URI registered at each provider (one per provider, no wildcards). */
export function redirectUri(publicUrl: string, provider: AuthProvider): string {
  return `${publicUrl.replace(/\/+$/, '')}/auth/${provider}/callback`;
}

/**
 * Builds the authorization URL of one login attempt: `state` (CSRF) and a
 * PKCE challenge where the provider supports it.
 */
export function authorizationUrl(input: {
  readonly provider: ProviderDefinition;
  readonly credentials: ProviderCredentials;
  readonly redirectUri: string;
  readonly state: string;
  readonly codeChallenge: string;
}): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.credentials.clientId,
    redirect_uri: input.redirectUri,
    scope: input.provider.scope,
    state: input.state,
    ...(input.provider.usesPkce
      ? { code_challenge: input.codeChallenge, code_challenge_method: 'S256' }
      : {}),
  });
  return `${input.provider.authorizeUrl}?${params.toString()}`;
}
