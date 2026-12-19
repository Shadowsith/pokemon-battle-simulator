/**
 * Server configuration from environment variables, parsed with Valibot into a
 * frozen `ServerConfig`. Invalid values fail fast with a clear message.
 * Defaults are applied to the raw environment before parsing (Valibot's
 * `optional` default is typed against a schema's input, not its output).
 */

import * as v from 'valibot';
import type { LogFormat, LogLevel } from './logger';
import { DEFAULT_DATABASE_FILE } from './db/database';
import type { AuthProvider } from './db/schema';

export interface ServerLimits {
  /** Maximum WebSocket message size in bytes (doc: 64 KiB). */
  readonly maxPayload: number;
  /** Global connection cap across all IPs. */
  readonly maxConnections: number;
  /** Open connections per client IP. */
  readonly maxConnectionsPerIp: number;
  /** A connection that sends no valid `hello` in this window is closed. */
  readonly helloTimeoutMs: number;
  /** A waiting room without a second player is closed after this long. */
  readonly idleRoomMs: number;
  /** A finished room is closed after this long. */
  readonly finishedRoomMs: number;
  /** Global cap on live rooms (defense in depth behind the per-player rule). */
  readonly maxRooms: number;
  /** Per-connection outbound buffer cap; over it the socket is closed (1008). */
  readonly maxBufferedBytes: number;
}

/** Client credentials of one login provider (`OAUTH_<PROVIDER>_…`). */
export interface OAuthProviderConfig {
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface ServerConfig {
  /** 0 picks a free port (used by tests). */
  readonly port: number;
  readonly host: string;
  readonly logLevel: LogLevel;
  readonly logFormat: LogFormat;
  readonly wireFormat: 'msgpack' | 'json';
  /** Allowed browser origins (empty: no origin check, dev only). */
  readonly allowedOrigins: readonly string[];
  /** Proxy IPs whose `X-Real-IP` header is trusted. */
  readonly trustedProxies: readonly string[];
  /**
   * Data directory holding `assets/data/learnsets-gen6.json`; overrides the
   * auto-detected location (repo root or `server/` cwd) of the learnsets file
   * in the bundled build. Undefined = auto-detect.
   */
  readonly dataDir: string | undefined;
  /**
   * SQLite database file (created on first start, migrated before the server
   * listens). `:memory:` gives a throwaway database, which only the specs use.
   */
  readonly databaseFile: string;
  /**
   * Shared HMAC secret for session JWTs (at least 32 characters). Undefined
   * until the login mode is switched on: without it the server still runs,
   * but cannot issue sessions.
   */
  readonly jwtSecret: string | undefined;
  /**
   * Public base URL of this server (`https://clash.devmay.de`), used for the
   * OAuth redirect URIs. Undefined = no callbacks can be registered.
   */
  readonly publicUrl: string | undefined;
  /** Configured login providers; a provider without both credentials is off. */
  readonly oauth: Readonly<Partial<Record<AuthProvider, OAuthProviderConfig>>>;
  /**
   * Sends every client a `serverDebug` message after its `hello` (origin,
   * IP / proxy resolution, limits, counts). Off by default; for debugging a
   * deployment only, it reveals the server's configuration to every client.
   */
  readonly debugClient: boolean;
  readonly limits: Readonly<ServerLimits>;
}

/** Thrown by {@link loadConfig} on any invalid environment value. */
export class ConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`invalid server configuration: ${issues.join('; ')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Integer within `min..max`. The input string is trimmed first and must be
 * plain digits: empty strings (`Number('')` is 0) and hex / exponential forms
 * (`0x10`, `1e3`) are rejected instead of being silently parsed.
 */
function intRange(min: number, max: number) {
  return v.pipe(
    v.string(),
    v.transform((raw) => raw.trim()),
    v.regex(/^[0-9]+$/, 'must be a non-negative integer'),
    v.transform((digits) => Number(digits)),
    v.minValue(min, `must be >= ${min}`),
    v.maxValue(max, `must be <= ${max}`),
  );
}

/** Boolean flag: `true` / `1` / `yes` / `on` or `false` / `0` / `no` / `off` (any case). */
function flag() {
  return v.pipe(
    v.string(),
    v.transform((raw) => raw.trim().toLowerCase()),
    v.picklist(['true', '1', 'yes', 'on', 'false', '0', 'no', 'off'], 'must be true or false'),
    v.transform((word) => ['true', '1', 'yes', 'on'].includes(word)),
  );
}

/** Optional trimmed string; an empty value counts as "not set". */
function optionalText() {
  return v.optional(v.pipe(v.string(), v.transform((raw) => raw.trim())));
}

/** Comma-separated list: trimmed, empty entries dropped. */
function csvList() {
  return v.pipe(
    v.string(),
    v.transform((raw) =>
      raw
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0),
    ),
  );
}

const EnvSchema = v.object({
  PORT: intRange(0, 65535),
  HOST: v.pipe(v.string(), v.transform((raw) => raw.trim())),
  LOG_LEVEL: v.picklist(['debug', 'info', 'warn', 'error']),
  LOG_FORMAT: v.picklist(['pretty', 'json']),
  WIRE_FORMAT: v.picklist(['msgpack', 'json']),
  ALLOWED_ORIGINS: csvList(),
  TRUSTED_PROXIES: csvList(),
  DATA_DIR: v.optional(v.pipe(v.string(), v.transform((raw) => raw.trim()))),
  DATABASE_FILE: v.pipe(v.string(), v.transform((raw) => raw.trim())),
  PUBLIC_URL: v.optional(
    v.pipe(
      v.string(),
      v.transform((raw) => raw.trim().replace(/\/+$/, '')),
      v.regex(/^https?:\/\/[^\s]+$/, 'must be an http(s) URL'),
    ),
  ),
  OAUTH_GOOGLE_CLIENT_ID: optionalText(),
  OAUTH_GOOGLE_CLIENT_SECRET: optionalText(),
  OAUTH_GITHUB_CLIENT_ID: optionalText(),
  OAUTH_GITHUB_CLIENT_SECRET: optionalText(),
  OAUTH_DISCORD_CLIENT_ID: optionalText(),
  OAUTH_DISCORD_CLIENT_SECRET: optionalText(),
  OAUTH_TWITCH_CLIENT_ID: optionalText(),
  OAUTH_TWITCH_CLIENT_SECRET: optionalText(),
  OAUTH_MICROSOFT_CLIENT_ID: optionalText(),
  OAUTH_MICROSOFT_CLIENT_SECRET: optionalText(),
  OAUTH_REDDIT_CLIENT_ID: optionalText(),
  OAUTH_REDDIT_CLIENT_SECRET: optionalText(),
  JWT_SECRET: v.optional(
    v.pipe(
      v.string(),
      v.minLength(32, 'must be at least 32 characters (HS256 secret)'),
    ),
  ),
  DEBUG_CLIENT: flag(),
  LIMITS: v.object({
    MAX_PAYLOAD: intRange(1, 16 * 1024 * 1024),
    MAX_CONNECTIONS: intRange(1, 1_000_000),
    MAX_CONNECTIONS_PER_IP: intRange(1, 1000),
    HELLO_TIMEOUT_MS: intRange(1000, 600_000),
    IDLE_ROOM_MS: intRange(1000, 86_400_000),
    FINISHED_ROOM_MS: intRange(1000, 86_400_000),
    MAX_ROOMS: intRange(1, 1_000_000),
    MAX_BUFFERED_BYTES: intRange(1024, 1024 * 1024 * 1024),
  }),
});

/** Both credentials or nothing: a half-configured provider stays off. */
function providerCredentials(
  clientId: string | undefined,
  clientSecret: string | undefined,
): OAuthProviderConfig | undefined {
  const id = clientId?.trim() ?? '';
  const secret = clientSecret?.trim() ?? '';
  return id.length > 0 && secret.length > 0 ? { clientId: id, clientSecret: secret } : undefined;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const nested of Object.values(value)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}

/**
 * Parses the environment into a frozen {@link ServerConfig}. `env` defaults to
 * `process.env` and is a parameter so specs can cover invalid values.
 *
 * @throws ConfigError listing every invalid value.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const raw = {
    PORT: env['PORT'] ?? '8787',
    HOST: env['HOST'] ?? '0.0.0.0',
    LOG_LEVEL: env['LOG_LEVEL'] ?? 'info',
    LOG_FORMAT: env['LOG_FORMAT'] ?? 'pretty',
    WIRE_FORMAT: env['WIRE_FORMAT'] ?? 'msgpack',
    ALLOWED_ORIGINS: env['ALLOWED_ORIGINS'] ?? '',
    TRUSTED_PROXIES: env['TRUSTED_PROXIES'] ?? '',
    DATA_DIR: env['DATA_DIR']?.trim() === '' ? undefined : env['DATA_DIR'],
    DATABASE_FILE: env['DATABASE_FILE']?.trim()
      ? env['DATABASE_FILE']
      : DEFAULT_DATABASE_FILE,
    PUBLIC_URL: env['PUBLIC_URL']?.trim() ? env['PUBLIC_URL'] : undefined,
    OAUTH_GOOGLE_CLIENT_ID: env['OAUTH_GOOGLE_CLIENT_ID'] ?? '',
    OAUTH_GOOGLE_CLIENT_SECRET: env['OAUTH_GOOGLE_CLIENT_SECRET'] ?? '',
    OAUTH_GITHUB_CLIENT_ID: env['OAUTH_GITHUB_CLIENT_ID'] ?? '',
    OAUTH_GITHUB_CLIENT_SECRET: env['OAUTH_GITHUB_CLIENT_SECRET'] ?? '',
    OAUTH_DISCORD_CLIENT_ID: env['OAUTH_DISCORD_CLIENT_ID'] ?? '',
    OAUTH_DISCORD_CLIENT_SECRET: env['OAUTH_DISCORD_CLIENT_SECRET'] ?? '',
    OAUTH_TWITCH_CLIENT_ID: env['OAUTH_TWITCH_CLIENT_ID'] ?? '',
    OAUTH_TWITCH_CLIENT_SECRET: env['OAUTH_TWITCH_CLIENT_SECRET'] ?? '',
    OAUTH_MICROSOFT_CLIENT_ID: env['OAUTH_MICROSOFT_CLIENT_ID'] ?? '',
    OAUTH_MICROSOFT_CLIENT_SECRET: env['OAUTH_MICROSOFT_CLIENT_SECRET'] ?? '',
    OAUTH_REDDIT_CLIENT_ID: env['OAUTH_REDDIT_CLIENT_ID'] ?? '',
    OAUTH_REDDIT_CLIENT_SECRET: env['OAUTH_REDDIT_CLIENT_SECRET'] ?? '',
    JWT_SECRET: env['JWT_SECRET']?.trim() ? env['JWT_SECRET'] : undefined,
    DEBUG_CLIENT: env['DEBUG_CLIENT']?.trim() ? env['DEBUG_CLIENT'] : 'false',
    LIMITS: {
      MAX_PAYLOAD: env['MAX_PAYLOAD'] ?? '65536',
      MAX_CONNECTIONS: env['MAX_CONNECTIONS'] ?? '1000',
      MAX_CONNECTIONS_PER_IP: env['MAX_CONNECTIONS_PER_IP'] ?? '8',
      HELLO_TIMEOUT_MS: env['HELLO_TIMEOUT_MS'] ?? '10000',
      IDLE_ROOM_MS: env['IDLE_ROOM_MS'] ?? '600000',
      FINISHED_ROOM_MS: env['FINISHED_ROOM_MS'] ?? '120000',
      MAX_ROOMS: env['MAX_ROOMS'] ?? '500',
      MAX_BUFFERED_BYTES: env['MAX_BUFFERED_BYTES'] ?? String(1024 * 1024),
    },
  };
  const parsed = v.safeParse(EnvSchema, raw);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.issues.map((issue) => `${(issue.path ?? []).map((item) => item.key).join('.')}: ${issue.message}`),
    );
  }
  const value = parsed.output;
  return deepFreeze({
    port: value.PORT,
    host: value.HOST,
    logLevel: value.LOG_LEVEL,
    logFormat: value.LOG_FORMAT,
    wireFormat: value.WIRE_FORMAT,
    allowedOrigins: [...value.ALLOWED_ORIGINS],
    trustedProxies: [...value.TRUSTED_PROXIES],
    dataDir: value.DATA_DIR,
    databaseFile: value.DATABASE_FILE,
    jwtSecret: value.JWT_SECRET,
    publicUrl: value.PUBLIC_URL,
    oauth: {
      google: providerCredentials(value.OAUTH_GOOGLE_CLIENT_ID, value.OAUTH_GOOGLE_CLIENT_SECRET),
      github: providerCredentials(value.OAUTH_GITHUB_CLIENT_ID, value.OAUTH_GITHUB_CLIENT_SECRET),
      discord: providerCredentials(value.OAUTH_DISCORD_CLIENT_ID, value.OAUTH_DISCORD_CLIENT_SECRET),
      twitch: providerCredentials(value.OAUTH_TWITCH_CLIENT_ID, value.OAUTH_TWITCH_CLIENT_SECRET),
      microsoft: providerCredentials(value.OAUTH_MICROSOFT_CLIENT_ID, value.OAUTH_MICROSOFT_CLIENT_SECRET),
      reddit: providerCredentials(value.OAUTH_REDDIT_CLIENT_ID, value.OAUTH_REDDIT_CLIENT_SECRET),
    },
    debugClient: value.DEBUG_CLIENT,
    limits: {
      maxPayload: value.LIMITS.MAX_PAYLOAD,
      maxConnections: value.LIMITS.MAX_CONNECTIONS,
      maxConnectionsPerIp: value.LIMITS.MAX_CONNECTIONS_PER_IP,
      helloTimeoutMs: value.LIMITS.HELLO_TIMEOUT_MS,
      idleRoomMs: value.LIMITS.IDLE_ROOM_MS,
      finishedRoomMs: value.LIMITS.FINISHED_ROOM_MS,
      maxRooms: value.LIMITS.MAX_ROOMS,
      maxBufferedBytes: value.LIMITS.MAX_BUFFERED_BYTES,
    },
  });
}
