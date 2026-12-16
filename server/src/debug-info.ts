/**
 * The `serverDebug` message (`DEBUG_CLIENT=true`): what the server knows about
 * one accepted connection and its own configuration, sent once after `hello`
 * so a deployment can be debugged from the client (browser console). Pure:
 * the gateway hands in everything; nothing here touches sockets.
 *
 * Never put tokens, secrets or other players' data in here: every client
 * receives this report.
 */

import type { IncomingHttpHeaders } from 'node:http';
import type { ServerConfig } from './config';
import type { PlayerProfile } from './contracts';
import { normalizeIp } from './client-ip';
import { PROTOCOL_VERSION } from '../../src/app/core/multiplayer/protocol';
import type { ServerDebugInfo, ServerDebugMessage } from '../../src/app/core/multiplayer/protocol-online';

/** Process start, for `startedAt` / `uptimeSec`. */
const STARTED_AT = new Date();

/** Upgrade request details the gateway keeps for the report. */
export interface UpgradeDetails {
  readonly headers: IncomingHttpHeaders;
  readonly remoteAddress: string;
}

/** The accepted connection as the gateway sees it after `hello`. */
export interface DebugConnection {
  readonly id: string;
  readonly ip: string;
  readonly clientId: string | undefined;
  readonly profile: PlayerProfile;
  readonly appVersion: string;
}

/** Live counts at the time of the report. */
export interface DebugStats {
  readonly connections: number;
  readonly connectionsFromIp: number;
  readonly rooms: number | null;
}

/** Longest header value copied into the report (user-supplied input). */
const MAX_HEADER_CHARS = 512;

export class ClientDebugReport {
  constructor(
    private readonly config: ServerConfig,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Builds the message for one connection. */
  build(upgrade: UpgradeDetails, conn: DebugConnection, stats: DebugStats): ServerDebugMessage {
    return { v: PROTOCOL_VERSION, t: 'serverDebug', info: this.info(upgrade, conn, stats) };
  }

  private info(upgrade: UpgradeDetails, conn: DebugConnection, stats: DebugStats): ServerDebugInfo {
    const now = this.now();
    const { headers } = upgrade;
    return {
      server: {
        node: process.version,
        protocol: PROTOCOL_VERSION,
        wireFormat: this.config.wireFormat,
        logLevel: this.config.logLevel,
        startedAt: STARTED_AT.toISOString(),
        uptimeSec: Math.max(0, Math.round((now.getTime() - STARTED_AT.getTime()) / 1000)),
        now: now.toISOString(),
      },
      connection: {
        id: conn.id,
        ip: conn.ip,
        remoteAddress: upgrade.remoteAddress,
        viaTrustedProxy: this.config.trustedProxies.some(
          (proxy) => normalizeIp(proxy) === normalizeIp(upgrade.remoteAddress),
        ),
        origin: header(headers, 'origin'),
        userAgent: header(headers, 'user-agent'),
        forwardedFor: header(headers, 'x-forwarded-for'),
        realIp: header(headers, 'x-real-ip'),
        host: header(headers, 'host'),
        clientId: conn.clientId ?? null,
        appVersion: conn.appVersion,
        name: conn.profile.name,
        avatarId: conn.profile.avatarId,
      },
      config: {
        allowedOrigins: [...this.config.allowedOrigins],
        trustedProxyCount: this.config.trustedProxies.length,
        limits: { ...this.config.limits },
      },
      stats: { ...stats },
    };
  }
}

/** One header as a single trimmed, length-capped string (lists joined). */
function header(headers: IncomingHttpHeaders, name: string): string | null {
  const value = headers[name];
  if (value === undefined) return null;
  const joined = Array.isArray(value) ? value.join(', ') : value;
  return joined.slice(0, MAX_HEADER_CHARS);
}
