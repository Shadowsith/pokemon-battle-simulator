/**
 * Client-IP resolution (docs/multiplayer-server-concept.md, "Security and
 * abuse"): `X-Real-IP` / `X-Forwarded-For` are only honoured when the socket
 * peer itself is a trusted proxy, so a client cannot spoof its IP to dodge
 * the per-IP connection cap. Pure functions, no I/O.
 */

/** Header lookup as `IncomingMessage.headers` provides it. */
export type HeaderLookup = { readonly [name: string]: string | readonly string[] | undefined };

/** IPv4 with 0-255 octets. */
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * Normalises an IP for comparisons: lower-case, trimmed, IPv6-mapped IPv4
 * (`::ffff:127.0.0.1`, what Node reports for IPv4 peers) becomes `127.0.0.1`.
 */
export function normalizeIp(ip: string): string {
  const lowered = ip.trim().toLowerCase();
  if (lowered.startsWith('::ffff:') && lowered.includes('.')) return lowered.slice('::ffff:'.length);
  return lowered;
}

/** One IPv6 group: 1-4 hex digits. */
const IPV6_GROUP_RE = /^[0-9a-f]{1,4}$/i;

function isValidIpv4(value: string): boolean {
  const match = IPV4_RE.exec(value);
  if (match === null) return false;
  return match.slice(1).every((octet) => Number(octet) <= 255);
}

/**
 * Structural IPv6 check: 1-4-digit hex groups, at most one `::` elision,
 * ≤ 7 groups with elision, exactly 8 without. Dotted-quad tails
 * (`::ffff:1.2.3.4`) are unwrapped by {@link normalizeIp} beforehand.
 */
function isValidIpv6(value: string): boolean {
  if (!/^[0-9a-f:]+$/i.test(value) || !value.includes(':')) return false;
  const halves = value.split('::');
  if (halves.length > 2) return false;
  const elided = halves.length === 2;
  const head = halves[0] === '' ? [] : halves[0].split(':');
  const tail = elided && halves[1] !== '' ? halves[1].split(':') : [];
  const groups = elided ? [...head, ...tail] : head;
  if (!groups.every((group) => IPV6_GROUP_RE.test(group))) return false;
  if (elided) return groups.length <= 7;
  return groups.length === 8;
}

/** True for a plausible IPv4 or IPv6 address (host names are rejected). */
export function isValidIp(value: string): boolean {
  return isValidIpv4(value) || isValidIpv6(value);
}

/** First value of a header that Node may have delivered as a list. */
function firstHeaderValue(headers: HeaderLookup, name: string): string | undefined {
  const value = headers[name];
  if (value === undefined) return undefined;
  if (typeof value === 'string') return value;
  return value[0];
}

/**
 * The right-most `X-Forwarded-For` hop that is not itself a trusted proxy:
 * that is the address the nearest trusted proxy appended about its peer.
 * The first (left-most) entry is client-controlled and must never be used
 * (REVIEW-OS-W2-security M3). Falls back to the left-most entry when every
 * hop is trusted, so a proxy typo cannot break the per-IP cap.
 */
export function rightMostUntrustedHop(forwarded: string, trustedProxies: readonly string[]): string | undefined {
  const trusted = new Set(trustedProxies.map(normalizeIp));
  const hops = forwarded.split(',').map((hop) => hop.trim()).filter((hop) => hop !== '');
  for (let i = hops.length - 1; i >= 0; i--) {
    const hop = hops[i]!;
    if (!trusted.has(normalizeIp(hop))) {
      const candidate = normalizeIp(hop);
      if (isValidIp(candidate)) return candidate;
    }
  }
  const first = hops[0];
  if (first !== undefined) {
    const candidate = normalizeIp(first);
    if (isValidIp(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Resolves the client IP of an upgrade request.
 *
 * - The peer address wins unless it is listed in `trustedProxies`
 *   (both sides compared through {@link normalizeIp}).
 * - For a trusted peer, `X-Real-IP` wins (the proxy must *overwrite* it, never
 *   pass a client-supplied value through) over the right-most untrusted
 *   `X-Forwarded-For` hop; a syntactically invalid header is ignored and the
 *   next source is tried.
 */
export function resolveClientIp(
  headers: HeaderLookup,
  peerIp: string,
  trustedProxies: readonly string[],
): string {
  const peer = normalizeIp(peerIp);
  const trusted = new Set(trustedProxies.map(normalizeIp));
  if (!trusted.has(peer)) return peer;

  const realIp = firstHeaderValue(headers, 'x-real-ip');
  if (realIp !== undefined) {
    const candidate = normalizeIp(realIp);
    if (isValidIp(candidate)) return candidate;
  }
  const forwarded = firstHeaderValue(headers, 'x-forwarded-for');
  if (forwarded !== undefined) {
    const candidate = rightMostUntrustedHop(forwarded, trustedProxies);
    if (candidate !== undefined) return candidate;
  }
  return peer;
}
