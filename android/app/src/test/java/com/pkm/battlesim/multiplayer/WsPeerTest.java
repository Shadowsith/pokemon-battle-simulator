package com.pkm.battlesim.multiplayer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import org.junit.Test;

/**
 * The WebSocket guest handling, without a device: the RFC 6455 handshake hash,
 * framing in both directions (masking, fragmentation), ping/pong and close —
 * over real loopback sockets (docs/local-webserver-concept.md, 4.4).
 */
public class WsPeerTest {

    private static final class Events implements LanEvents {
        final List<String> peers = new ArrayList<>();
        final List<byte[]> data = new ArrayList<>();

        @Override
        public void onData(String peer, byte[] chunk) {
            data.add(chunk);
        }

        @Override
        public void onPeer(String peer, boolean connected) {
            peers.add(peer + ":" + connected);
        }
    }

    /** Client side of one loopback connection: reads the server's frames. */
    private static final class Client {
        final Socket socket;
        final InputStream in;
        final OutputStream out;

        Client(Socket socket) throws IOException {
            this.socket = socket;
            this.in = socket.getInputStream();
            this.out = socket.getOutputStream();
        }

        String readLine() throws IOException {
            StringBuilder line = new StringBuilder();
            int prev = -1;
            for (;;) {
                int c = in.read();
                if (c < 0) return line.toString();
                if (prev == '\r' && c == '\n') return line.substring(0, line.length() - 1);
                line.append((char) c);
                prev = c;
            }
        }

        byte[] readFrame() throws IOException {
            int b0 = in.read();
            int b1 = in.read();
            assertEquals(0x80 | 0x2, b0); // FIN + binary
            long length = b1 & 0x7F;
            if (length == 126) length = ((in.read() & 0xFFL) << 8) | (in.read() & 0xFFL);
            byte[] payload = new byte[(int) length];
            int read = 0;
            while (read < payload.length) {
                int got = in.read(payload, read, payload.length - read);
                if (got < 0) throw new IOException("stream ended");
                read += got;
            }
            return payload;
        }

        /** Sends one masked frame like every browser client must. */
        void sendMaskedFrame(int opcode, boolean fin, byte[] payload) throws IOException {
            Random random = new Random();
            byte[] mask = new byte[4];
            random.nextBytes(mask);
            out.write((fin ? 0x80 : 0) | opcode);
            out.write(0x80 | (payload.length < 126 ? payload.length : 126));
            if (payload.length >= 126) {
                out.write((payload.length >> 8) & 0xFF);
                out.write(payload.length & 0xFF);
            }
            out.write(mask);
            byte[] masked = payload.clone();
            for (int i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
            out.write(masked);
            out.flush();
        }
    }

    @Test
    public void handshakeHash_matchesTheRfc6455Example() {
        assertEquals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", WsPeer.acceptKey("dGhlIHNhbXBsZSBub25jZQ=="));
    }

    @Test
    public void base64_matchesKnownValues() {
        assertEquals("", WsPeer.base64(new byte[0]));
        assertEquals("Zm9vYmFy", WsPeer.base64("foobar".getBytes()));
        assertEquals("Zm9v", WsPeer.base64("foo".getBytes()));
        assertEquals("Zm9vYg==", WsPeer.base64("foob".getBytes()));
        assertEquals("Zm9vYmE=", WsPeer.base64("fooba".getBytes()));
    }

    @Test
    public void handshake_framing_pingAndClose_overLoopback() throws Exception {
        Events events = new Events();
        ServerSocket server = new ServerSocket(0);
        Socket socket = new Socket("127.0.0.1", server.getLocalPort());
        Client client = new Client(socket);
        Socket accepted = server.accept();

        WsPeer peer = new WsPeer("w1", accepted, events, () -> {});
        peer.handshake("dGhlIHNhbXBsZSBub25jZQ==");
        peer.start();

        // The 101 answer carries the accept key.
        assertEquals("HTTP/1.1 101 Switching Protocols", client.readLine());
        boolean sawAccept = false;
        for (String line = client.readLine(); !line.isEmpty(); line = client.readLine()) {
            if (line.startsWith("Sec-WebSocket-Accept: ")) {
                assertEquals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", line.substring("Sec-WebSocket-Accept: ".length()));
                sawAccept = true;
            }
        }
        assertTrue(sawAccept);

        // A masked binary frame arrives as one data chunk.
        byte[] message = "hallo".getBytes();
        client.sendMaskedFrame(0x2, true, message);
        await(() -> events.data.size() >= 1);
        assertEquals(1, events.data.size());
        assertTrue(java.util.Arrays.equals(message, events.data.get(0)));

        // The server's send is one unmasked binary frame with the same bytes.
        peer.send(message);
        assertTrue(java.util.Arrays.equals(message, client.readFrame()));

        // Ping is answered with a pong.
        client.sendMaskedFrame(0x9, true, new byte[0]);
        int b0 = client.in.read();
        int b1 = client.in.read();
        assertEquals(0x8A, b0); // FIN + pong
        assertEquals(0, b1);

        // Fragmented binary frames (three parts) arrive as one chunk.
        client.sendMaskedFrame(0x2, false, "aa".getBytes());
        client.sendMaskedFrame(0x0, false, "bb".getBytes());
        client.sendMaskedFrame(0x0, true, "cc".getBytes());
        await(() -> events.data.size() >= 2);
        assertEquals(2, events.data.size());
        assertTrue(java.util.Arrays.equals("aabbcc".getBytes(), events.data.get(1)));

        // A close frame ends the connection and reports the peer as lost.
        client.sendMaskedFrame(0x8, true, new byte[0]);
        await(() -> events.peers.contains("w1:false"));
        assertTrue(events.peers.contains("w1:false"));

        server.close();
        socket.close();
    }

    /** Waits until the condition holds (reader/writer threads need a moment). */
    private static void await(java.util.function.BooleanSupplier condition) {
        try {
            for (int i = 0; i < 100 && !condition.getAsBoolean(); i++) {
                Thread.sleep(20);
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    @Test
    public void oversizedFrames_areRejected() throws Exception {
        Events events = new Events();
        ServerSocket server = new ServerSocket(0);
        Socket socket = new Socket("127.0.0.1", server.getLocalPort());
        Client client = new Client(socket);
        Socket accepted = server.accept();

        WsPeer peer = new WsPeer("w1", accepted, events, () -> {});
        peer.handshake("dGhlIHNhbXBsZSBub25jZQ==");
        peer.start();

        // A 64-bit length beyond the 1 MiB limit: the peer closes itself.
        client.out.write(0x82);
        client.out.write(0x80 | 127);
        for (int i = 0; i < 8; i++) client.out.write(0x00);
        client.out.write(0x00);
        client.out.write(0x00);
        client.out.write(0x10); // 1 MiB + 1
        client.out.write(new byte[4]); // mask
        client.out.flush();
        await(() -> events.peers.contains("w1:false"));
        assertTrue(events.peers.contains("w1:false"));

        server.close();
        socket.close();
    }
}
