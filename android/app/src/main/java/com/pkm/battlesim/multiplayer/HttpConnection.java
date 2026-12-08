package com.pkm.battlesim.multiplayer;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/**
 * One HTTP/1.1 connection of the web host (docs/local-webserver-concept.md,
 * 4.4): parses the request line and headers with keep-alive, then routes —
 * `/api/session` and the WebSocket upgrade are the web host's, everything
 * else is a static file of the web build.
 */
final class HttpConnection {
    /**
     * An idle keep-alive connection is closed after this long. Browsers simply
     * open a new one; without it, connections of reloaded or frozen Safari tabs
     * (half-open after the iPhone slept) held their thread forever.
     */
    static final int IDLE_TIMEOUT_MS = 15000;

    private final Socket socket;
    private final StaticFiles files;
    private final WebHost host;

    HttpConnection(Socket socket, StaticFiles files, WebHost host) {
        this.socket = socket;
        this.files = files;
        this.host = host;
    }

    /** Serves requests until the client closes or asks for the WebSocket. */
    void serve() {
        // True once the socket became a WebSocket: the WsPeer owns it, so the
        // finally must not close it (that was the 1006 right after the 101).
        boolean websocket = false;
        try {
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(IDLE_TIMEOUT_MS);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII), 8 * 1024);
            while (!socket.isClosed()) {
                Request request = Request.parse(reader);
                if (request == null) return; // client closed the connection
                if (!"GET".equals(request.method) && !"HEAD".equals(request.method)) {
                    writeSimple(405, "Method Not Allowed", "Allow: GET\r\n");
                    return;
                }
                if ("/api/session".equals(request.path)) {
                    host.writeSession(request.headOnly(), socket.getOutputStream());
                    if (!request.keepAlive()) return;
                    continue;
                }
                if ("/ws".equals(request.path) && "websocket".equalsIgnoreCase(request.websocketVersion())) {
                    // The access token from the QR URL is mandatory (concept, 7).
                    if (!host.token().equals(request.query("k")) || !originAllowed(request)) {
                        writeSimple(403, "Forbidden", "");
                        return;
                    }
                    socket.setSoTimeout(0); // the WsPeer sets its own read timeout
                    websocket = host.upgrade(socket, request);
                    return; // from here the socket belongs to the WsPeer
                }
                files.serve(request.path, request.header("Range"), request.headOnly(),
                        new StaticFiles.Response(socket.getOutputStream()));
                if (!request.keepAlive()) return;
            }
        } catch (IOException ignored) {
            // connection dropped, idle timeout or malformed request
        } finally {
            if (!websocket) {
                try {
                    socket.close();
                } catch (IOException ignored) {
                    // already gone
                }
            }
        }
    }

    /** The socket, when the request became a WebSocket (the WsPeer takes it over). */
    Socket socket() {
        return socket;
    }

    /**
     * Only pages served by this server may open the socket (concept, 7): the
     * Origin must be one of this device's addresses on our port. Browsers
     * always send the header; plain clients (tests, tools) may omit it.
     */
    private boolean originAllowed(HttpConnection.Request request) {
        String origin = request.header("Origin");
        if (origin == null || origin.isEmpty()) return true;
        java.net.URI uri;
        try {
            uri = new java.net.URI(origin);
        } catch (java.net.URISyntaxException e) {
            return false;
        }
        if (!"http".equalsIgnoreCase(uri.getScheme())) return false;
        int port = uri.getPort();
        if (port != host.port()) return false;
        String hostname = uri.getHost();
        if (hostname == null) return false;
        if (hostname.equals("localhost") || hostname.equals("127.0.0.1")) return true;
        for (LanAddresses.Address address : LanAddresses.list()) {
            if (address.ip.equals(hostname)) return true;
        }
        return false;
    }

    private void writeSimple(int status, String reason, String extraHeaders) throws IOException {
        String head = "HTTP/1.1 " + status + " " + reason + "\r\n"
                + extraHeaders
                + "Content-Length: 0\r\n"
                + "Connection: close\r\n"
                + "\r\n";
        socket.getOutputStream().write(head.getBytes(StandardCharsets.US_ASCII));
        socket.getOutputStream().flush();
    }

    /** One parsed request of the keep-alive loop. */
    static final class Request {
        final String method;
        /** The path without query string, percent-decoded (rejects malformed escapes). */
        final String path;
        /** Query parameters of the request line ("k" carries the access token). */
        final java.util.Map<String, String> query;
        final java.util.Map<String, String> headers;

        private Request(String method, String path, java.util.Map<String, String> query, java.util.Map<String, String> headers) {
            this.method = method;
            this.path = path;
            this.query = query;
            this.headers = headers;
        }

        String header(String name) {
            return headers.get(name.toLowerCase());
        }

        String query(String name) {
            return query.get(name);
        }

        boolean headOnly() {
            return "HEAD".equals(method);
        }

        boolean keepAlive() {
            String connection = header("Connection");
            if (connection == null) return true; // HTTP/1.1 defaults to keep-alive
            return !connection.equalsIgnoreCase("close");
        }

        /** `Sec-WebSocket-Protocol` must not be confused with the version; the key must exist. */
        String websocketVersion() {
            String upgrade = header("Upgrade");
            String key = header("Sec-WebSocket-Key");
            if (upgrade == null || !upgrade.toLowerCase().contains("websocket") || key == null) return null;
            return "websocket";
        }

        /** Parses one request; null when the stream ended. */
        static Request parse(BufferedReader reader) throws IOException {
            String line = reader.readLine();
            if (line == null) return null;
            String[] parts = line.split(" ");
            if (parts.length < 2) throw new IOException("ungültige Request-Zeile");
            String method = parts[0];
            String rawPath = parts[1];
            String path = rawPath;
            String rawQuery = null;
            int query = rawPath.indexOf('?');
            if (query >= 0) {
                path = rawPath.substring(0, query);
                rawQuery = rawPath.substring(query + 1);
            }
            path = decode(path);
            java.util.Map<String, String> params = new java.util.HashMap<>();
            if (rawQuery != null) {
                for (String pair : rawQuery.split("&")) {
                    int eq = pair.indexOf('=');
                    if (eq > 0) {
                        params.put(decode(pair.substring(0, eq)), decode(pair.substring(eq + 1)));
                    }
                }
            }
            java.util.Map<String, String> headers = new java.util.HashMap<>();
            for (;;) {
                String header = reader.readLine();
                if (header == null) throw new IOException("Verbindung mitten im Header beendet");
                if (header.isEmpty()) break;
                int colon = header.indexOf(':');
                if (colon > 0) {
                    headers.put(header.substring(0, colon).trim().toLowerCase(),
                            header.substring(colon + 1).trim());
                }
            }
            return new Request(method, path, params, headers);
        }

        /** URL-decodes the path; a malformed escape or a NUL byte is refused. */
        private static String decode(String path) throws IOException {
            try {
                String decoded = java.net.URLDecoder.decode(path, StandardCharsets.UTF_8.name());
                if (decoded.indexOf('\0') >= 0) throw new IOException("NUL im Pfad");
                return decoded;
            } catch (java.io.UnsupportedEncodingException e) {
                throw new IOException(e);
            } catch (IllegalArgumentException e) {
                throw new IOException("ungültige Pfad-Kodierung");
            }
        }
    }
}
