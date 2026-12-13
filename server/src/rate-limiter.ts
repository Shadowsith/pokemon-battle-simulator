/**
 * Token-bucket rate limiting per connection and message type
 * (docs/multiplayer-server-concept.md, "Limits"). A bucket starts full with
 * `burst` tokens and refills at `ratePerSecond`; every message consumes one
 * token, an exhausted bucket closes the connection (policy violation 1008).
 *
 * Pure classes with an injectable clock, so specs need no real waiting.
 */

/** One bucket: sustained `ratePerSecond`, an immediate burst of `burst`. */
export interface BucketSpec {
  /** Sustained rate; may be fractional (e.g. 5 per minute → 5/60). */
  readonly ratePerSecond: number;
  /** Capacity: how many messages may arrive at once. */
  readonly burst: number;
}

/** Classic token bucket with an injectable millisecond clock. */
export class TokenBucket {
  private tokens: number;
  private lastMs: number;

  constructor(
    private readonly spec: BucketSpec,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.tokens = spec.burst;
    this.lastMs = now();
  }

  /** Consumes one token if the bucket holds one; false = exhausted. */
  tryConsume(): boolean {
    const currentMs = this.now();
    const elapsedMs = Math.max(0, currentMs - this.lastMs);
    this.lastMs = currentMs;
    this.tokens = Math.min(
      this.spec.burst,
      this.tokens + (elapsedMs / 1000) * this.spec.ratePerSecond,
    );
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** A doc per-minute cap (e.g. "createRoom at most 5 per minute"). */
function perMinute(cap: number): BucketSpec {
  return { ratePerSecond: cap / 60, burst: cap };
}

/**
 * Limits per message type. Doc values where it gives them ("Rate limits:
 * createRoom 5/min, setProfile 10/min, enterLobby 10/min, queueJoin 10/min"
 * — the whole per-minute budget may arrive as one burst, refilling at the
 * per-minute rate); the brief's fallbacks otherwise:
 * command/ack 20/s burst 40, lobby/profile 2/s burst 5,
 * createRoom/joinRoom/queueJoin 1/s burst 3 (queueLeave and closeRoom share
 * that room/queue-mutation family), ping/pong 2/s, default 10/s burst 20.
 */
export const MESSAGE_RATE_LIMITS: Readonly<Record<string, BucketSpec>> = {
  // doc values
  createRoom: perMinute(5),
  setProfile: perMinute(10),
  enterLobby: perMinute(10),
  queueJoin: perMinute(10),
  // brief fallbacks
  command: { ratePerSecond: 20, burst: 40 },
  ack: { ratePerSecond: 20, burst: 40 },
  leaveLobby: { ratePerSecond: 2, burst: 5 },
  joinRoom: { ratePerSecond: 1, burst: 3 },
  queueLeave: { ratePerSecond: 1, burst: 3 },
  closeRoom: { ratePerSecond: 1, burst: 3 },
  pong: { ratePerSecond: 2, burst: 2 },
};

/** Every message type the doc and brief do not name: 10/s, burst 20. */
export const DEFAULT_RATE_LIMIT: BucketSpec = { ratePerSecond: 10, burst: 20 };

/** One connection's limiter: an independent bucket per message type. */
export class ConnectionRateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(
    private readonly specs: Readonly<Record<string, BucketSpec>> = MESSAGE_RATE_LIMITS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** True when a message of this type may pass; false = exhausted, close. */
  allow(type: string): boolean {
    let bucket = this.buckets.get(type);
    if (bucket === undefined) {
      bucket = new TokenBucket(this.specs[type] ?? DEFAULT_RATE_LIMIT, this.now);
      this.buckets.set(type, bucket);
    }
    return bucket.tryConsume();
  }
}
