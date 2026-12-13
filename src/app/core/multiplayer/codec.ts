import { decode as msgpackDecode, encode as msgpackEncode } from '@msgpack/msgpack';

/**
 * Wire codec for the online protocol (docs/multiplayer-server-concept.md,
 * section D): messages travel as MessagePack binary frames, with a JSON text
 * mode for debugging (`environment.wireFormat` / server `WIRE_FORMAT`).
 *
 * Pure TypeScript, no Angular; runs in the browser, Capacitor WebView and
 * Node. The decoder is bounded: {@link CODEC_LIMITS} caps the lengths a
 * hostile packet may claim, so a small frame cannot force a huge allocation.
 */

/** How messages are turned into bytes on the wire. */
export type WireFormat = 'msgpack' | 'json';

/**
 * Decoder limits (doc: "the decoder gets the same limits for string, array
 * and map lengths, so a small hostile packet cannot claim huge allocations").
 */
export const CODEC_LIMITS = {
  /** Longest decoded string (16 KiB). */
  maxStrLength: 16 * 1024,
  /** Most elements in one decoded array. */
  maxArrayLength: 2048,
  /** Most entries in one decoded object. */
  maxMapLength: 256,
  /** Longest decoded binary blob (64 KiB). */
  maxBinLength: 64 * 1024
} as const;

/** Typed codec failure: a value could not be encoded or decoded. */
export class CodecError extends Error {
  /** What the codec was doing when it failed. */
  readonly phase: 'encode' | 'decode';

  constructor(message: string, phase: 'encode' | 'decode', cause?: unknown) {
    super(message);
    this.name = 'CodecError';
    this.phase = phase;
    this.cause = cause;
  }
}

/** Successful or failed decode; failures never throw past the API. */
export type DecodeResult = { ok: true; value: unknown } | { ok: false; error: CodecError };

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * Turn one message into wire bytes. Throws a {@link CodecError} if the value
 * is not encodable (circular structure, unsupported value); protocol messages
 * are JSON-compatible by construction, so this should never fire for them.
 */
export function encode(msg: unknown, format: WireFormat): Uint8Array {
  try {
    if (format === 'msgpack') return msgpackEncode(msg);
    return textEncoder.encode(JSON.stringify(msg));
  } catch (e) {
    throw new CodecError(`encode failed (${format})`, 'encode', e);
  }
}

/**
 * Turn wire bytes (or a JSON text frame from an older build) back into a
 * value. Never throws: failures come back as `{ ok: false, error }` with a
 * typed {@link CodecError}. The caller must still validate the value
 * (Valibot schema) before anything looks at it.
 */
export function decode(bytes: Uint8Array | string, format: WireFormat): DecodeResult {
  try {
    if (format === 'msgpack') {
      if (typeof bytes === 'string') {
        return { ok: false, error: new CodecError('msgpack frames are binary, not text', 'decode') };
      }
      return { ok: true, value: msgpackDecode(bytes, CODEC_LIMITS) };
    }
    const text = typeof bytes === 'string' ? bytes : textDecoder.decode(bytes);
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: new CodecError(`decode failed (${format})`, 'decode', e) };
  }
}
