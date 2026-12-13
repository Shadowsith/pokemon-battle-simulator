import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ConnectionRateLimiter,
  DEFAULT_RATE_LIMIT,
  MESSAGE_RATE_LIMITS,
  TokenBucket,
} from '../src/rate-limiter';

function fakeClock(startMs = 0): { now: () => number; advance: (ms: number) => void } {
  let current = startMs;
  return { now: () => current, advance: (ms: number): void => { current += ms; } };
}

describe('TokenBucket', () => {
  it('allows exactly the burst, then rejects until refilled', () => {
    const clock = fakeClock();
    const bucket = new TokenBucket({ ratePerSecond: 1, burst: 3 }, clock.now);
    assert.equal(bucket.tryConsume(), true);
    assert.equal(bucket.tryConsume(), true);
    assert.equal(bucket.tryConsume(), true);
    assert.equal(bucket.tryConsume(), false);
    clock.advance(1000);
    assert.equal(bucket.tryConsume(), true);
    assert.equal(bucket.tryConsume(), false);
  });

  it('refills fractionally (one token per 12 s at 5 per minute)', () => {
    const clock = fakeClock();
    const bucket = new TokenBucket({ ratePerSecond: 5 / 60, burst: 1 }, clock.now);
    assert.equal(bucket.tryConsume(), true);
    assert.equal(bucket.tryConsume(), false);
    clock.advance(11_999);
    assert.equal(bucket.tryConsume(), false);
    clock.advance(1);
    assert.equal(bucket.tryConsume(), true);
  });

  it('never refills beyond the burst', () => {
    const clock = fakeClock();
    const bucket = new TokenBucket({ ratePerSecond: 20, burst: 2 }, clock.now);
    clock.advance(60_000);
    assert.equal(bucket.tryConsume(), true);
    assert.equal(bucket.tryConsume(), true);
    assert.equal(bucket.tryConsume(), false);
  });

  it('treats a clock that jumps backwards as zero elapsed time', () => {
    const clock = fakeClock(10_000);
    const bucket = new TokenBucket({ ratePerSecond: 100, burst: 1 }, clock.now);
    assert.equal(bucket.tryConsume(), true);
    clock.advance(-5000);
    assert.equal(bucket.tryConsume(), false);
  });
});

describe('MESSAGE_RATE_LIMITS', () => {
  it('gives command and ack 20/s with burst 40', () => {
    assert.deepEqual(MESSAGE_RATE_LIMITS['command'], { ratePerSecond: 20, burst: 40 });
    assert.deepEqual(MESSAGE_RATE_LIMITS['ack'], { ratePerSecond: 20, burst: 40 });
  });

  it('keeps the doc per-minute caps (createRoom 5, setProfile/enterLobby/queueJoin 10)', () => {
    assert.deepEqual(MESSAGE_RATE_LIMITS['createRoom'], { ratePerSecond: 5 / 60, burst: 5 });
    assert.deepEqual(MESSAGE_RATE_LIMITS['setProfile'], { ratePerSecond: 10 / 60, burst: 10 });
    assert.deepEqual(MESSAGE_RATE_LIMITS['enterLobby'], { ratePerSecond: 10 / 60, burst: 10 });
    assert.deepEqual(MESSAGE_RATE_LIMITS['queueJoin'], { ratePerSecond: 10 / 60, burst: 10 });
  });

  it('uses the brief fallbacks for the unnamed types', () => {
    assert.deepEqual(MESSAGE_RATE_LIMITS['leaveLobby'], { ratePerSecond: 2, burst: 5 });
    assert.deepEqual(MESSAGE_RATE_LIMITS['joinRoom'], { ratePerSecond: 1, burst: 3 });
    assert.deepEqual(MESSAGE_RATE_LIMITS['pong'], { ratePerSecond: 2, burst: 2 });
    assert.deepEqual(DEFAULT_RATE_LIMIT, { ratePerSecond: 10, burst: 20 });
  });
});

describe('ConnectionRateLimiter', () => {
  it('keeps one independent bucket per message type', () => {
    const clock = fakeClock();
    const limiter = new ConnectionRateLimiter({ ready: { ratePerSecond: 0, burst: 1 } }, clock.now);
    assert.equal(limiter.allow('ready'), true);
    assert.equal(limiter.allow('ready'), false);
    assert.equal(limiter.allow('toLobby'), true); // different bucket, default spec
  });

  it('applies the default spec to unknown types', () => {
    const clock = fakeClock();
    const limiter = new ConnectionRateLimiter({}, clock.now);
    for (let i = 0; i < DEFAULT_RATE_LIMIT.burst; i++) {
      assert.equal(limiter.allow('leave'), true);
    }
    assert.equal(limiter.allow('leave'), false);
  });

  it('applies the doc/brief table by default', () => {
    const clock = fakeClock();
    const limiter = new ConnectionRateLimiter(undefined, clock.now);
    for (let i = 0; i < 3; i++) assert.equal(limiter.allow('joinRoom'), true);
    assert.equal(limiter.allow('joinRoom'), false);
    for (let i = 0; i < 40; i++) assert.equal(limiter.allow('command'), true);
    assert.equal(limiter.allow('command'), false);
  });
});
