/**
 * LAN wire framing: every message on a TCP stream is a 4-byte big-endian
 * length followed by that many payload bytes (JSON, see protocol.ts).
 * {@link FrameJoiner} reassembles frames from arbitrary stream chunks.
 */

/** Largest accepted frame payload (1 MiB) — guards against corrupt lengths. */
export const MAX_FRAME_BYTES = 1 << 20;

const HEADER_BYTES = 4;

/** Prefix `payload` with its 4-byte big-endian length. */
export function encodeFrame(payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(HEADER_BYTES + payload.length);
  new DataView(frame.buffer).setUint32(0, payload.length, false);
  frame.set(payload, HEADER_BYTES);
  return frame;
}

/**
 * Incremental frame decoder for a byte stream. Feed chunks with {@link push};
 * it returns the payloads of all frames completed by that chunk.
 */
export class FrameJoiner {
  private buf = new Uint8Array(0);

  push(chunk: Uint8Array): Uint8Array[] {
    if (chunk.length) {
      const merged = new Uint8Array(this.buf.length + chunk.length);
      merged.set(this.buf, 0);
      merged.set(chunk, this.buf.length);
      this.buf = merged;
    }
    const out: Uint8Array[] = [];
    for (;;) {
      if (this.buf.length < HEADER_BYTES) break;
      const len = new DataView(this.buf.buffer, this.buf.byteOffset, HEADER_BYTES).getUint32(0, false);
      if (len > MAX_FRAME_BYTES) throw new Error(`frame too large: ${len} bytes`);
      if (this.buf.length < HEADER_BYTES + len) break;
      out.push(this.buf.slice(HEADER_BYTES, HEADER_BYTES + len));
      this.buf = this.buf.slice(HEADER_BYTES + len);
    }
    return out;
  }

  /** Bytes buffered so far, waiting for a complete frame. */
  get pending(): number {
    return this.buf.length;
  }
}
