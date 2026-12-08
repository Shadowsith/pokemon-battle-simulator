package com.pkm.battlesim.multiplayer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The web server for browser guests (docs/local-webserver-concept.md, 4.4):
 * HTTP (the app's web build) and the WebSocket play connection on one port.
 * Written on plain {@link ServerSocket} threads in the style of
 * {@link LanHost} — no third-party dependency (decision of 2026-12-07).
 * WebSocket guests surface as peers `w1`, `w2`, … through the same
 * {@link LanEvents} stream as the TCP guests.
 */
final class WebHost {
    /** Tournament size: no more browser guests than the mode can seat. */
    private static final int MAX_WS_PEERS = 16;
    /** Next-free-port tries, when the preferred one (8642) is taken. */
    private static final int PORT_TRIES = 50;
    private static final int THREADS = 8;

    private final LanEvents events;
    private final StaticFiles files;
    private final Map<String, WsPeer> peers = new ConcurrentHashMap<>();
    private final AtomicInteger nextId = new AtomicInteger();
    private final ExecutorService pool = Executors.newFixedThreadPool(THREADS);
    private final ServerSocket server;
    /** Access token; the /ws upgrade refuses anything else (128 bit, per start). */
    private final String token;
    private volatile String sessionJson;

    private WebHost(ServerSocket server, AssetManagerHolder assets, LanEvents events) {
        this.server = server;
        this.token = newToken();
        this.events = events;
        this.files = new StaticFiles(assets.get());
    }

    /** Opens on the preferred port, else the next free one; resolves once listening. */
    static WebHost open(int preferredPort, AssetManagerHolder assets, LanEvents events) throws IOException {
        IOException last = null;
        for (int i = 0; i < PORT_TRIES; i++) {
            int port = preferredPort + i;
            try {
                WebHost host = new WebHost(new ServerSocket(port), assets, events);
                host.start();
                return host;
            } catch (IOException e) {
                last = e;
            }
        }
        throw new IOException(last != null ? last.getMessage() : "kein freier Port");
    }

    int port() {
        return server.getLocalPort();
    }

    String token() {
        return token;
    }

    /** The session `/api/session` reports to browsers; null = none open (204). */
    void setSession(String sessionJson) {
        this.sessionJson = sessionJson;
    }

    private void start() {
        Thread acceptor = new Thread(this::acceptLoop, "pbsim-web");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    /** Send framed bytes to one WS peer, or to every WS peer with "all". */
    void send(String peer, byte[] data) {
        if ("all".equals(peer)) {
            for (WsPeer p : peers.values()) p.send(data);
            return;
        }
        WsPeer p = peers.get(peer);
        if (p != null) p.send(data);
    }

    /** Closes every WS guest (they surface as `peer … lost`) and the HTTP port. */
    void close() {
        try {
            server.close();
        } catch (IOException ignored) {
            // already closed
        }
        for (WsPeer p : peers.values()) p.close();
        peers.clear();
        pool.shutdownNow();
    }

    private void acceptLoop() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                pool.execute(() -> new HttpConnection(socket, files, this).serve());
            } catch (IOException e) {
                if (server.isClosed()) return;
            }
        }
    }

    /**
     * Called by the connection after the token and origin checks passed.
     * Returns true when the socket became a WebSocket (the connection then
     * owns it and must not close it in its finally).
     */
    boolean upgrade(Socket socket, HttpConnection.Request request) {
        if (peers.size() >= MAX_WS_PEERS || server.isClosed()) {
            writeForbidden(socket);
            return false;
        }
        try {
            String id = "w" + nextId.incrementAndGet();
            WsPeer peer = new WsPeer(id, socket, events, () -> peers.remove(id));
            peer.handshake(request.header("Sec-WebSocket-Key"));
            peers.put(id, peer);
            events.onPeer(id, true);
            peer.start();
            return true;
        } catch (IOException e) {
            writeForbidden(socket);
            return false;
        }
    }

    /** Writes `/api/session` for one request (204 when no session is open). */
    void writeSession(boolean headOnly, OutputStream out) throws IOException {
        String json = sessionJson;
        if (json == null) {
            out.write("HTTP/1.1 204 No Content\r\nCache-Control: no-store\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            out.flush();
            return;
        }
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 200 OK\r\nCache-Control: no-store\r\nContent-Type: application/json; charset=utf-8\r\n"
                + "Content-Length: " + body.length + "\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.US_ASCII));
        if (!headOnly) out.write(body);
        out.flush();
    }

    private void writeForbidden(Socket socket) {
        try {
            OutputStream out = socket.getOutputStream();
            out.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            out.flush();
            socket.close();
        } catch (IOException ignored) {
            // client gone
        }
    }

    private static String newToken() {
        SecureRandom random = new SecureRandom();
        byte[] bytes = new byte[16];
        random.nextBytes(bytes);
        StringBuilder hex = new StringBuilder(32);
        for (byte b : bytes) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    /** The app's assets; a holder so tests can run without an Android context. */
    interface AssetManagerHolder {
        android.content.res.AssetManager get();
    }
}
