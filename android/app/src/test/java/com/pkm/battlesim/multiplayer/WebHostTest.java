package com.pkm.battlesim.multiplayer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

/**
 * The web host on a real loopback socket, without a device: `/api/session`
 * (204/200 with the session JSON), and the `/ws` upgrade refusing a wrong
 * token or a foreign origin with 403 (docs/local-webserver-concept.md, 4.2, 7).
 */
public class WebHostTest {

    private static final class Events implements LanEvents {
        final List<String> peers = new ArrayList<>();

        @Override
        public void onData(String peer, byte[] chunk) {}

        @Override
        public void onPeer(String peer, boolean connected) {
            peers.add(peer + ":" + connected);
        }
    }

    private static String get(Socket socket, String path, String origin) throws IOException {
        OutputStream out = socket.getOutputStream();
        String request = "GET " + path + " HTTP/1.1\r\n"
                + "Host: 127.0.0.1\r\n"
                + (origin != null ? "Origin: " + origin + "\r\n" : "")
                + "Upgrade: websocket\r\n"
                + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
                + "Sec-WebSocket-Version: 13\r\n"
                + "Connection: close\r\n"
                + "\r\n";
        out.write(request.getBytes(StandardCharsets.US_ASCII));
        out.flush();
        BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
        String status = reader.readLine();
        StringBuilder rest = new StringBuilder();
        int contentLength = 0;
        for (String line = reader.readLine(); line != null && !line.isEmpty(); line = reader.readLine()) {
            rest.append(line).append('\n');
            if (line.toLowerCase().startsWith("content-length:")) {
                contentLength = Integer.parseInt(line.substring("content-length:".length()).trim());
            }
        }
        if (contentLength > 0) {
            char[] body = new char[contentLength];
            int read = 0;
            while (read < contentLength) {
                int n = reader.read(body, read, contentLength - read);
                if (n < 0) break;
                read += n;
            }
            rest.append(body, 0, read);
        }
        return status + "\n" + rest;
    }

    @Test
    public void sessionEndpoint_answers204WithoutAnd200WithASession() throws Exception {
        Events events = new Events();
        WebHost web = WebHost.open(0, () -> null, events);
        try {
            Socket socket = new Socket("127.0.0.1", web.port());
            String before = get(socket, "/api/session", null);
            assertTrue(before.startsWith("HTTP/1.1 204"));
            assertTrue(before.contains("Cache-Control: no-store"));
            socket.close();

            web.setSession("{\"id\":\"s1\",\"name\":\"Rot\",\"mode\":\"pvp-1v1\",\"fmt\":\"singles\",\"seats\":\"2\",\"at\":\"1\"}");
            Socket second = new Socket("127.0.0.1", web.port());
            String after = get(second, "/api/session", null);
            assertTrue(after.startsWith("HTTP/1.1 200"));
            assertTrue(after.contains("\"id\":\"s1\""));
            second.close();
        } finally {
            web.close();
        }
    }

    @Test
    public void wsUpgrade_refusesWrongTokenAndForeignOrigin() throws Exception {
        Events events = new Events();
        WebHost web = WebHost.open(0, () -> null, events);
        try {
            Socket wrongToken = new Socket("127.0.0.1", web.port());
            String refused = get(wrongToken, "/ws?k=falsch", null);
            assertTrue(refused.startsWith("HTTP/1.1 403"));
            wrongToken.close();

            Socket foreignOrigin = new Socket("127.0.0.1", web.port());
            String origin = get(foreignOrigin, "/ws?k=" + web.token(), "http://boese.example:99");
            assertTrue(origin.startsWith("HTTP/1.1 403"));
            foreignOrigin.close();

            // Own address on our port: the upgrade succeeds (RFC 6455 example key).
            Socket own = new Socket("127.0.0.1", web.port());
            String ok = get(own, "/ws?k=" + web.token(), "http://127.0.0.1:" + web.port());
            assertTrue(ok.startsWith("HTTP/1.1 101"));
            assertTrue(events.peers.contains("w1:true"));
            own.close();
        } finally {
            web.close();
        }
    }

    /**
     * The connection serves the upgrade and must then leave the socket to the
     * WsPeer: a ping after the 101 is answered with a pong (regression for the
     * finally in serve() closing the fresh WebSocket — the guest's 1006).
     */
    @Test
    public void wsUpgrade_keepsTheSocketOpenForFrames() throws Exception {
        Events events = new Events();
        WebHost web = WebHost.open(0, () -> null, events);
        try {
            Socket socket = new Socket("127.0.0.1", web.port());
            socket.setSoTimeout(5000);
            String ok = get(socket, "/ws?k=" + web.token(), "http://127.0.0.1:" + web.port());
            assertTrue(ok.startsWith("HTTP/1.1 101"));

            // One masked ping frame with the payload "hb" (clients always mask).
            byte[] payload = {'h', 'b'};
            byte[] mask = {0x11, 0x22, 0x33, 0x44};
            OutputStream out = socket.getOutputStream();
            out.write(0x89); // FIN + ping
            out.write(0x80 | payload.length);
            out.write(mask);
            for (int i = 0; i < payload.length; i++) out.write(payload[i] ^ mask[i & 3]);
            out.flush();

            // The server answers with an unmasked pong carrying the same payload.
            java.io.InputStream in = socket.getInputStream();
            assertEquals(0x8A, in.read());
            assertEquals(2, in.read());
            assertEquals('h', in.read());
            assertEquals('b', in.read());
            socket.close();
        } finally {
            web.close();
        }
    }

    /**
     * Safari keeps several keep-alive connections open per page (the media
     * loader opens its own on top). Each one waits in its own thread, so the
     * WebSocket upgrade must still be answered while many of them sit idle —
     * regression for the fixed pool of 8 threads, where the upgrade queued
     * behind idle connections and the guest's join timed out.
     */
    @Test
    public void wsUpgrade_isAnsweredWhileManyKeepAliveConnectionsIdle() throws Exception {
        Events events = new Events();
        WebHost web = WebHost.open(0, () -> null, events);
        List<Socket> idle = new ArrayList<>();
        try {
            for (int i = 0; i < 12; i++) {
                Socket keepAlive = new Socket("127.0.0.1", web.port());
                keepAlive.getOutputStream().write("GET /api/session HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"
                        .getBytes(StandardCharsets.US_ASCII));
                keepAlive.getOutputStream().flush();
                idle.add(keepAlive);
            }
            Thread.sleep(200); // let every connection reach its idle wait

            Socket socket = new Socket("127.0.0.1", web.port());
            socket.setSoTimeout(3000);
            String ok = get(socket, "/ws?k=" + web.token(), "http://127.0.0.1:" + web.port());
            assertTrue(ok.startsWith("HTTP/1.1 101"));
            socket.close();
        } finally {
            for (Socket s : idle) s.close();
            web.close();
        }
    }

    /** Leaving a session drops the WS guests, but the server keeps serving. */
    @Test
    public void dropPeers_closesWsGuestsButKeepsServing() throws Exception {
        Events events = new Events();
        WebHost web = WebHost.open(0, () -> null, events);
        try {
            Socket ws = new Socket("127.0.0.1", web.port());
            assertTrue(get(ws, "/ws?k=" + web.token(), null).startsWith("HTTP/1.1 101"));
            web.dropPeers();
            assertTrue(events.peers.contains("w1:false"));
            ws.close();

            Socket after = new Socket("127.0.0.1", web.port());
            assertTrue(get(after, "/api/session", null).startsWith("HTTP/1.1 204"));
            after.close();
        } finally {
            web.close();
        }
    }

    @Test
    public void open_usesTheGivenPersistentToken() throws Exception {
        WebHost web = WebHost.open(0, "0123456789abcdef0123456789abcdef", () -> null, new Events());
        try {
            assertEquals("0123456789abcdef0123456789abcdef", web.token());
        } finally {
            web.close();
        }
    }
}
