import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isValidIp, normalizeIp, resolveClientIp, type HeaderLookup } from '../src/client-ip';

describe('normalizeIp', () => {
  it('unwraps IPv6-mapped IPv4 addresses', () => {
    assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeIp('::FFFF:192.168.0.5'), '192.168.0.5');
  });

  it('keeps plain IPv4 and IPv6 (mapped form stays only with dots)', () => {
    assert.equal(normalizeIp('127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeIp('2001:DB8::1'), '2001:db8::1');
    assert.equal(normalizeIp('::ffff:dead:beef'), '::ffff:dead:beef');
  });

  it('trims surrounding whitespace', () => {
    assert.equal(normalizeIp('  127.0.0.1 '), '127.0.0.1');
  });
});

describe('isValidIp', () => {
  it('accepts valid IPv4 and rejects out-of-range octets', () => {
    assert.equal(isValidIp('203.0.113.7'), true);
    assert.equal(isValidIp('999.0.0.1'), false);
  });

  it('accepts valid IPv6 and rejects junk / host names', () => {
    assert.equal(isValidIp('2001:db8::1'), true);
    assert.equal(isValidIp('::1'), true);
    assert.equal(isValidIp(':::'), false);
    assert.equal(isValidIp('evil.example'), false);
    assert.equal(isValidIp('203.0.113.7\r\nx'), false);
  });
});

describe('resolveClientIp', () => {
  const headers = (entries: Record<string, string>): HeaderLookup => entries;

  it('ignores forwarded headers when the peer is not a trusted proxy', () => {
    const h = headers({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.8' });
    assert.equal(resolveClientIp(h, '198.51.100.2', ['10.0.0.1']), '198.51.100.2');
  });

  it('uses X-Real-IP when the peer is trusted', () => {
    const h = headers({ 'x-real-ip': '203.0.113.7' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '203.0.113.7');
  });

  it('uses X-Real-IP ahead of X-Forwarded-For when both exist', () => {
    const h = headers({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.9, 10.0.0.1' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '203.0.113.7');
  });

  it('takes the right-most X-Forwarded-For hop that is not a trusted proxy', () => {
    // The client-controlled left-most entry must never win (security M3):
    // the appending proxy added 198.51.100.9 about its peer.
    const h = headers({ 'x-forwarded-for': '1.2.3.4, 203.0.113.9, 10.0.0.1' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '203.0.113.9');
  });

  it('skips every trusted hop and falls back to the left-most entry when all are trusted', () => {
    const h = headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1, 10.0.0.2' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1', '10.0.0.2']), '203.0.113.9');
  });

  it('ignores syntactically invalid hops while walking from the right', () => {
    const h = headers({ 'x-forwarded-for': '203.0.113.9, garbage' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '203.0.113.9');
  });

  it('falls back to X-Forwarded-For when X-Real-IP is invalid', () => {
    const h = headers({ 'x-real-ip': 'not-an-ip', 'x-forwarded-for': '203.0.113.9' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '203.0.113.9');
  });

  it('falls back to the peer when no header is valid', () => {
    const h = headers({ 'x-real-ip': 'garbage', 'x-forwarded-for': ', ,' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '10.0.0.1');
  });

  it('matches trusted proxies through the mapped-IPv4 form', () => {
    const h = headers({ 'x-real-ip': '203.0.113.7' });
    assert.equal(resolveClientIp(h, '::ffff:10.0.0.1', ['10.0.0.1']), '203.0.113.7');
  });

  it('normalises the resolved header value itself', () => {
    const h = headers({ 'x-real-ip': '::ffff:203.0.113.7' });
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '203.0.113.7');
  });

  it('handles header values Node delivers as arrays', () => {
    const h: HeaderLookup = { 'x-real-ip': ['203.0.113.7', '203.0.113.8'] };
    assert.equal(resolveClientIp(h, '10.0.0.1', ['10.0.0.1']), '203.0.113.7');
  });
});
