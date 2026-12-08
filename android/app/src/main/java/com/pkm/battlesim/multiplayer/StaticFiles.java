package com.pkm.battlesim.multiplayer;

import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Static file delivery from the app's web build for the web server (docs/
 * local-webserver-concept.md, 4.2). `npx cap sync` copies the web build into
 * the assets under {@code public/}. Serves the MIME table Safari needs, Range
 * requests (Safari refuses <audio> without them), cache headers and the SPA
 * fallback; index.html gets the web-host meta tag injected, so the guest app
 * detects its role synchronously at startup.
 */
final class StaticFiles {
    /** The web build's root inside the app's assets. */
    static final String WEB_ROOT = "public";
    /** Injected into index.html; the guest app's WebHostContext looks for it. */
    static final String META_TAG = "<meta name=\"pbsim-web-host\" content=\"1\">";

    private final AssetManager assets;

    StaticFiles(AssetManager assets) {
        this.assets = assets;
    }

    /** Writes the response for one GET into the socket stream. */
    boolean serve(String path, String rangeHeader, boolean headOnly, Response out) throws IOException {
        if (path.endsWith("/")) path = path + "index.html";
        String rel = safeRelPath(path);
        if (rel == null) {
            out.status(404, "Not Found").send();
            return true;
        }
        if (rel.equals("index.html")) {
            serveIndex(rangeHeader, headOnly, out);
            return true;
        }
        // Uncompressed assets (MP3, PNG, WebP — aapt keeps them as they are) are
        // streamed straight from the APK with their known length; compressed ones
        // (html, js, json) are small and read into memory, so both support ranges.
        AssetFileDescriptor fd = null;
        try {
            fd = assets.openFd(WEB_ROOT + "/" + rel);
        } catch (IOException ignored) {
            // compressed (or missing) asset: fall through
        }
        if (fd != null) {
            long length = fd.getLength();
            if (headOnly) fd.close();
            out.status(200, "OK")
                    .header("Content-Type", mime(rel))
                    .header("Cache-Control", cacheControl(rel))
                    .header("Accept-Ranges", "bytes")
                    .range(rangeHeader, length)
                    .body(headOnly ? null : new AssetSource(fd, length))
                    .headIf(headOnly)
                    .send();
            return true;
        }
        byte[] all;
        try (InputStream in = assets.open(WEB_ROOT + "/" + rel)) {
            all = readAll(in);
        } catch (IOException e) {
            // SPA fallback: a path without an extension is a route, not a file.
            String last = rel.substring(rel.lastIndexOf('/') + 1);
            if (last.contains(".")) {
                out.status(404, "Not Found").send();
                return true;
            }
            serveIndex(rangeHeader, headOnly, out);
            return true;
        }
        out.status(200, "OK")
                .header("Content-Type", mime(rel))
                .header("Cache-Control", cacheControl(rel))
                .header("Accept-Ranges", "bytes")
                .range(rangeHeader, all.length)
                .body(all) // HEAD: headIf skips the write, Content-Length stays right
                .headIf(headOnly)
                .send();
        return true;
    }

    /** index.html with the injected meta tag; small enough to serve from memory. */
    private void serveIndex(String rangeHeader, boolean headOnly, Response out) throws IOException {
        byte[] html;
        try (InputStream in = assets.open(WEB_ROOT + "/index.html")) {
            html = readAll(in);
        } catch (IOException e) {
            out.status(404, "Not Found").send();
            return;
        }
        String injected = new String(html, java.nio.charset.StandardCharsets.UTF_8);
        injected = injected.contains("<head>")
                ? injected.replaceFirst("<head>", "<head>" + META_TAG)
                : injected;
        byte[] body = injected.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        // index.html is re-read after every host update: never cache it.
        out.status(200, "OK")
                .header("Content-Type", "text/html; charset=utf-8")
                .header("Cache-Control", "no-cache")
                .header("Accept-Ranges", "bytes")
                .range(rangeHeader, body.length)
                .body(body)
                .headIf(headOnly)
                .send();
    }

    /**
     * Only paths inside the web root: rejects ".." segments (before they are
     * normalized away) and absolute paths. Returns "index.html" for "/".
     */
    static String safeRelPath(String path) {
        if (path == null || !path.startsWith("/")) return null;
        String rel = path.substring(1);
        if (rel.isEmpty()) rel = "index.html";
        if (rel.contains("\0")) return null;
        for (String segment : rel.split("/")) {
            if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) return null;
        }
        return rel;
    }

    /**
     * `bytes=start-end` (end optional), `bytes=-suffix`; null for absent or
     * malformed headers. Returned as {start, end}; end = -1 means "to the end",
     * start &lt; 0 means a suffix range of -start bytes.
     */
    static long[] parseRange(String header) {
        if (header == null) return null;
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^bytes=(\\d*)-(\\d*)$").matcher(header.trim());
        if (!m.matches()) return null;
        String first = m.group(1);
        String last = m.group(2);
        if (first.isEmpty() && last.isEmpty()) return null;
        if (first.isEmpty()) {
            long suffix = Long.parseLong(last);
            return suffix > 0 ? new long[]{-suffix, -1} : null;
        }
        long start = Long.parseLong(first);
        long end = last.isEmpty() ? -1 : Long.parseLong(last);
        return new long[]{start, end};
    }

    private static String cacheControl(String rel) {
        // Angular emits hashed bundles (main-ABC123.js): immutable forever.
        if (rel.matches(".+-[A-Za-z0-9_-]{8,}\\.[a-z0-9]+")) return "public, max-age=31536000, immutable";
        if (rel.startsWith("assets/")) return "public, max-age=86400";
        return "no-cache";
    }

    private static String mime(String rel) {
        String name = rel.substring(rel.lastIndexOf('/') + 1);
        String ext = "";
        int dot = name.lastIndexOf('.');
        if (dot >= 0) ext = name.substring(dot).toLowerCase();
        switch (ext) {
            case ".html": return "text/html; charset=utf-8";
            case ".js":
            case ".mjs": return "text/javascript; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            case ".webmanifest": return "application/manifest+json";
            case ".svg": return "image/svg+xml";
            case ".png": return "image/png";
            case ".webp": return "image/webp";
            case ".gif": return "image/gif";
            case ".jpg": return "image/jpeg";
            case ".ico": return "image/x-icon";
            case ".mp3": return "audio/mpeg";
            case ".ogg": return "audio/ogg";
            case ".wav": return "audio/wav";
            case ".woff": return "font/woff";
            case ".woff2": return "font/woff2";
            case ".ttf": return "font/ttf";
            default: return "application/octet-stream";
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        int got;
        while ((got = in.read(buf)) >= 0) out.write(buf, 0, got);
        return out.toByteArray();
    }

    /** A lazily streamed, uncompressed asset (its descriptor already points at the data). */
    private static final class AssetSource {
        private final AssetFileDescriptor fd;
        private final long length;

        AssetSource(AssetFileDescriptor fd, long length) {
            this.fd = fd;
            this.length = length;
        }

        /**
         * Copies the asset (or a byte range of it) to the response stream.
         * `createInputStream()` starts at the asset's data (the APK start
         * offset is applied inside), so only the range start is skipped.
         */
        void writeTo(OutputStream out, long start, long end) throws IOException {
            try (InputStream in = fd.createInputStream()) {
                long skipped = 0;
                while (skipped < start) {
                    long got = in.skip(start - skipped);
                    if (got <= 0) throw new IOException("asset shorter than expected");
                    skipped += got;
                }
                long remaining = Math.min(length, end - start + 1);
                byte[] buf = new byte[16 * 1024];
                while (remaining > 0) {
                    int got = in.read(buf, 0, (int) Math.min(buf.length, remaining));
                    if (got < 0) break;
                    out.write(buf, 0, got);
                    remaining -= got;
                }
            } finally {
                fd.close();
            }
        }
    }

    /** The response a connection writes: status line, headers, then the body. */
    static final class Response {
        private final OutputStream out;
        private int status = 200;
        private String reason = "OK";
        private final java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
        private Long rangeStart;
        private Long rangeEnd;
        private Long total;
        private byte[] inline;
        private AssetSource source;
        private boolean headOnly;

        Response(OutputStream out) {
            this.out = out;
        }

        Response status(int status, String reason) {
            this.status = status;
            this.reason = reason;
            return this;
        }

        Response header(String name, String value) {
            headers.put(name, value);
            return this;
        }

        /** Applies a Range request; answers 416 for a start beyond the size. */
        Response range(String rangeHeader, long total) {
            this.total = total;
            long[] range = parseRange(rangeHeader);
            if (range == null) return this;
            long start;
            long end;
            if (range[0] < 0) {
                start = Math.max(0, total + range[0]); // suffix: the last n bytes
                end = total - 1;
            } else {
                start = range[0];
                end = range[1] < 0 || range[1] >= total ? total - 1 : range[1];
            }
            if (start > end || start >= total) {
                headers.put("Content-Range", "bytes */" + total);
                status = 416;
                reason = "Range Not Satisfiable";
                inline = new byte[0];
                return this;
            }
            rangeStart = start;
            rangeEnd = end;
            status = 206;
            reason = "Partial Content";
            return this;
        }

        /** `null` body = stream the asset; an array = write it in one go. */
        Response body(byte[] inline) {
            this.inline = inline;
            return this;
        }

        Response body(AssetSource source) {
            this.source = source;
            return this;
        }

        Response headIf(boolean headOnly) {
            this.headOnly = headOnly;
            return this;
        }

        void send() throws IOException {
            long length;
            if (inline != null) {
                length = rangeStart != null ? rangeEnd - rangeStart + 1 : inline.length;
            } else if (source != null || (headOnly && total != null)) {
                // HEAD of a streamed asset: no source, but the length is known.
                length = rangeStart != null ? rangeEnd - rangeStart + 1 : total;
            } else {
                length = 0;
            }
            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n");
            for (java.util.Map.Entry<String, String> h : headers.entrySet()) {
                head.append(h.getKey()).append(": ").append(h.getValue()).append("\r\n");
            }
            if (rangeStart != null) {
                head.append("Content-Range: bytes ").append(rangeStart).append('-').append(rangeEnd).append('/').append(total).append("\r\n");
            }
            head.append("Content-Length: ").append(length).append("\r\n");
            head.append("\r\n");
            out.write(head.toString().getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            if (headOnly) {
                out.flush();
                return;
            }
            if (inline != null && inline.length > 0) {
                // A range of an in-memory body: only the requested bytes (the
                // Content-Length above already counts just them).
                if (rangeStart != null) out.write(inline, rangeStart.intValue(), (int) (rangeEnd - rangeStart + 1));
                else out.write(inline);
            } else if (source != null) {
                long start = rangeStart != null ? rangeStart : 0;
                long end = rangeStart != null ? rangeEnd : total - 1;
                if (end >= start) source.writeTo(out, start, end);
            }
            out.flush();
        }
    }
}
