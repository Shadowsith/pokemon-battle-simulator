import { encodeFrame, FrameJoiner, MAX_FRAME_BYTES } from './framing';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('framing', () => {
  it('round-trips a single frame', () => {
    const joiner = new FrameJoiner();
    const frames = joiner.push(encodeFrame(enc('{"t":"ping"}')));
    expect(frames.map(dec)).toEqual(['{"t":"ping"}']);
    expect(joiner.pending).toBe(0);
  });

  it('splits one frame across several chunks', () => {
    const joiner = new FrameJoiner();
    const frame = encodeFrame(enc('hello world'));
    expect(joiner.push(frame.slice(0, 2))).toEqual([]); // header incomplete
    expect(joiner.push(frame.slice(2, 6))).toEqual([]); // payload partial
    expect(joiner.push(frame.slice(6)).map(dec)).toEqual(['hello world']);
  });

  it('joins several frames delivered in one chunk', () => {
    const joiner = new FrameJoiner();
    const a = encodeFrame(enc('a'));
    const b = encodeFrame(enc('bb'));
    const both = new Uint8Array(a.length + b.length);
    both.set(a, 0);
    both.set(b, a.length);
    expect(joiner.push(both).map(dec)).toEqual(['a', 'bb']);
  });

  it('handles an empty payload', () => {
    const joiner = new FrameJoiner();
    expect(joiner.push(encodeFrame(new Uint8Array(0))).map(dec)).toEqual(['']);
  });

  it('rejects frames above the size limit', () => {
    const joiner = new FrameJoiner();
    const evil = new Uint8Array(4);
    new DataView(evil.buffer).setUint32(0, MAX_FRAME_BYTES + 1, false);
    expect(() => joiner.push(evil)).toThrowError(/too large/);
  });

  it('accepts a frame exactly at the size limit once the bytes arrive', () => {
    const joiner = new FrameJoiner();
    const payload = new Uint8Array(MAX_FRAME_BYTES);
    const frame = encodeFrame(payload);
    expect(joiner.push(frame.slice(0, 100))).toEqual([]);
    expect(joiner.push(frame.slice(100)).length).toBe(1);
  });
});
