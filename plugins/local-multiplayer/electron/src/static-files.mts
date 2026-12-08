import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Static file delivery for the web server (docs/local-webserver-concept.md,
 * 4.2): the app's web build, with SPA fallback (path routing survives a
 * reload), the `pbsim-web-host` meta tag injected into index.html, Range
 * support for audio (Safari refuses `<audio>` without it) and cache headers
 * for hashed bundles. The web root is what @capawesome/capacitor-electron
 * loads the app from (`electron/app/` in development, inside `app.asar` when
 * packaged — `fs` reads asar contents transparently).
 */

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const AUDIO_VIDEO = /^audio\/|^video\//;
/** Angular emits hashed bundles (`main-ABC123.js`, `chunk-XYZ9.js`). */
const HASHED = /-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

export class StaticFiles {
  constructor(private readonly root: string) {}

  /** Serve one GET request; `pathname` is the already-parsed URL path. */
  async serve(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET' });
      res.end();
      return;
    }
    const rel = this.safeRel(pathname);
    if (rel === null) {
      res.writeHead(404);
      res.end();
      return;
    }
    const file = join(this.root, rel);
    let found: string | null = null;
    try {
      const s = await stat(file);
      found = s.isFile() ? file : null;
    } catch {
      found = null;
    }
    if (!found) {
      // SPA fallback: a path without an extension is a route, not a file.
      if (rel.split('/').pop()?.includes('.')) {
        res.writeHead(404);
        res.end();
        return;
      }
      await this.serveIndex(res, req);
      return;
    }
    if (rel === 'index.html') {
      await this.serveIndex(res, req);
      return;
    }
    const type = MIME[extension(rel)] ?? 'application/octet-stream';
    const cache = HASHED.test(rel)
      ? 'public, max-age=31536000, immutable'
      : rel.startsWith(`assets${sep}`) || rel.startsWith('assets/')
        ? 'public, max-age=86400'
        : 'no-cache';
    await this.serveFile(req, res, found, type, cache);
  }

  /** index.html with the web-host meta tag, so the guest app detects its role synchronously. */
  private async serveIndex(res: ServerResponse, req: IncomingMessage): Promise<void> {
    let html: string;
    try {
      html = await readFile(join(this.root, 'index.html'), 'utf8');
    } catch {
      res.writeHead(404);
      res.end();
      return;
    }
    const injected = html.includes('<head>')
      ? html.replace('<head>', '<head><meta name="pbsim-web-host" content="1">')
      : html;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Length': Buffer.byteLength(injected),
    });
    res.end(req.method === 'HEAD' ? undefined : injected);
  }

  /** Streams the file; `Range` on audio/video becomes a 206 partial response. */
  private serveFile(
    req: IncomingMessage,
    res: ServerResponse,
    file: string,
    type: string,
    cache: string,
  ): Promise<void> {
    const range = AUDIO_VIDEO.test(type) ? parseRange(req.headers.range) : null;
    const streamPart = async () => {
      const size = (await stat(file)).size;
      let status = 200;
      let start = 0;
      let end = size - 1;
      if (range) {
        // A suffix range ("bytes=-500") means the last `len` bytes.
        const startFromEnd = range.start < 0 ? Math.max(0, size + range.start) : range.start;
        if (startFromEnd >= size) {
          res.writeHead(416, { 'Content-Range': `bytes */${size}` });
          res.end();
          return;
        }
        start = startFromEnd;
        if (range.end >= 0 && range.end < size) end = Math.max(start, range.end);
        status = 206;
      }
      const head: Record<string, string | number> = {
        'Content-Type': type,
        'Cache-Control': cache,
        'Accept-Ranges': AUDIO_VIDEO.test(type) ? 'bytes' : 'none',
        'Content-Length': end - start + 1,
      };
      if (status === 206) head['Content-Range'] = `bytes ${start}-${end}/${size}`;
      res.writeHead(status, head);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = createReadStream(file, start > 0 || end !== size - 1 ? { start, end } : undefined);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    };
    return streamPart().catch(() => {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    });
  }

  /** `..`, absolute paths and anything leaving the web root are refused. */
  private safeRel(pathname: string): string | null {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    if (decoded.includes('\0')) return null;
    if (decoded.split(/[\\/]/).includes('..')) return null; // before normalize collapses it
    const rel = normalize(decoded).replace(/^([/\\])+/, '');
    if (resolve(this.root, rel) !== join(this.root, rel)) return null;
    return rel;
  }
}

function extension(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
}

/** `bytes=start-end` (end optional); null for absent or malformed headers. */
export function parseRange(header: string | undefined): { start: number; end: number } | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  const [, a, b] = m;
  if (a === '' && b === '') return null;
  if (a === '') {
    // suffix range: the last `b` bytes
    const len = Number(b);
    return len > 0 ? { start: -len, end: -1 } : null;
  }
  return { start: Number(a), end: b === '' ? -1 : Number(b) };
}
