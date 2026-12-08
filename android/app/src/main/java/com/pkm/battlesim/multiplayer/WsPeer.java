package com.pkm.battlesim.multiplayer;

import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * One WebSocket guest (RFC 6455) on the web host (docs/local-webserver-
 * concept.md, 4.4): does the handshake, then reads frames from a reader
 * thread and writes single-threaded like {@link LanPeer}. A binary frame is
 * one data chunk for the plugin (a framed protocol message, framing.ts on
 * the JS side); a send is one binary frame. Ping/Pong and close are handled
 * here, so the plugin stays a pure byte shifter.
 */
final class WsPeer {
    static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    /** Largest accepted frame payload, like MAX_FRAME_BYTES in framing.ts. */
    private static final int MAX_PAYLOAD = 1 << 20;
    private static final int OP_CONT = 0x0;
    private static final int OP_TEXT = 0x1;
    private static final int OP_BINARY = 0x2;
    private static final int OP_CLOSE = 0x8;
    private static final int OP_PING = 0x9;
    private static final int OP_PONG = 0xA;
    private static final int READ_BUFFER = 64 * 1024;
    /**
     * Silence on the socket for this long sends a ping; a second silent
     * period closes the guest. A Safari tab frozen in the background leaves a
     * half-open socket behind, which otherwise kept its slot (of
     * {@code MAX_WS_PEERS}) forever — after enough reconnects every new
     * upgrade was refused.
     */
    static final int IDLE_PING_MS = 30000;

    private final String id;
    private final Socket socket;
    private final LanEvents events;
    private final Runnable onClosed;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    /** A ping went out after a silent period and nothing has arrived since. */
    private boolean awaitingPong;

    WsPeer(String id, Socket socket, LanEvents events, Runnable onClosed) {
        this.id = id;
        this.socket = socket;
        this.events = events;
        this.onClosed = onClosed;
    }

    String id() {
        return id;
    }

    /** Sec-WebSocket-Accept = base64(SHA-1(key + GUID)) — RFC 6455, section 1.3. */
    static String acceptKey(String clientKey) {
        MessageDigest sha1;
        try {
            sha1 = MessageDigest.getInstance("SHA-1");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        byte[] hash = sha1.digest((clientKey + WS_GUID).getBytes(StandardCharsets.US_ASCII));
        return base64(hash);
    }

    /**
     * Minimal base64 encode. {@link android.util.Base64} would be fine on the
     * device, but is not available in the JVM unit tests, and java.util.Base64
     * needs API 26 (the app's minSdk is 24).
     */
    static String base64(byte[] bytes) {
        final char[] alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray();
        StringBuilder out = new StringBuilder((bytes.length + 2) / 3 * 4);
        for (int i = 0; i < bytes.length; i += 3) {
            int b = (bytes[i] & 0xFF) << 16
                    | (i + 1 < bytes.length ? (bytes[i + 1] & 0xFF) << 8 : 0)
                    | (i + 2 < bytes.length ? (bytes[i + 2] & 0xFF) : 0);
            out.append(alphabet[(b >> 18) & 63]);
            out.append(alphabet[(b >> 12) & 63]);
            out.append(i + 1 < bytes.length ? alphabet[(b >> 6) & 63] : '=');
            out.append(i + 2 < bytes.length ? alphabet[b & 63] : '=');
        }
        return out.toString();
    }

    /** Sends the 101 handshake answer; throws when the client sent no valid key. */
    void handshake(String clientKey) throws IOException {
        if (clientKey == null || clientKey.isEmpty()) throw new IOException("Sec-WebSocket-Key fehlt");
        OutputStream out = socket.getOutputStream();
        out.write(("HTTP/1.1 101 Switching Protocols\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Accept: " + acceptKey(clientKey) + "\r\n"
                + "\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    void start() {
        try {
            socket.setSoTimeout(IDLE_PING_MS);
        } catch (IOException ignored) {
            // the reader notices a dead socket
        }
        Thread reader = new Thread(this::readLoop, "pbsim-ws-" + id);
        reader.setDaemon(true);
        reader.start();
    }

    /** One binary frame to the guest (server frames are never masked). */
    void send(byte[] data) {
        if (closed) return;
        writer.execute(() -> {
            try {
                OutputStream out = socket.getOutputStream();
                writeFrameHeader(out, OP_BINARY, data.length);
                out.write(data);
                out.flush();
            } catch (IOException e) {
                close();
            }
        });
    }

    void close() {
        synchronized (this) {
            if (closed) return;
            closed = true;
        }
        writer.shutdown();
        try {
            socket.close();
        } catch (IOException ignored) {
            // already gone
        }
        onClosed.run();
        events.onPeer(id, false);
    }

    private void readLoop() {
        try {
            InputStream in = socket.getInputStream();
            int fragmentedOpcode = -1;
            byte[] fragmentBuffer = null;
            while (!closed) {
                Frame frame = readFrame(in);
                if (frame == null) {
                    // Silent period: ping once, close on the second one.
                    if (awaitingPong) return;
                    awaitingPong = true;
                    writeFrame(OP_PING, new byte[0]);
                    continue;
                }
                awaitingPong = false;
                int opcode = frame.opcode;
                if (opcode == OP_CONT && fragmentedOpcode < 0) throw new IOException("unexpected continuation");
                if (opcode != OP_CONT && opcode != OP_PING && opcode != OP_PONG && opcode != OP_CLOSE) {
                    fragmentedOpcode = opcode;
                    fragmentBuffer = null;
                }
                if (fragmentedOpcode == OP_BINARY || fragmentedOpcode == OP_TEXT) {
                    fragmentBuffer = fragmentBuffer == null
                            ? frame.payload
                            : concat(fragmentBuffer, frame.payload);
                    if (fragmentBuffer.length > MAX_PAYLOAD) throw new IOException("frame too large");
                    if (frame.fin) {
                        // One binary frame = one data chunk (text frames carry no protocol).
                        if (fragmentedOpcode == OP_BINARY) events.onData(id, fragmentBuffer);
                        fragmentedOpcode = -1;
                        fragmentBuffer = null;
                    }
                } else if (opcode == OP_PING) {
                    writePong(frame.payload);
                } else if (opcode == OP_PONG) {
                    // keepalive answer; nothing to do
                } else if (opcode == OP_CLOSE) {
                    writeClose();
                    return;
                }
            }
        } catch (IOException ignored) {
            // connection dropped or protocol error
        } finally {
            close();
        }
    }

    private static byte[] concat(byte[] a, byte[] b) {
        byte[] both = new byte[a.length + b.length];
        System.arraycopy(a, 0, both, 0, a.length);
        System.arraycopy(b, 0, both, a.length, b.length);
        return both;
    }

    private static final class Frame {
        final boolean fin;
        final int opcode;
        final byte[] payload;

        Frame(boolean fin, int opcode, byte[] payload) {
            this.fin = fin;
            this.opcode = opcode;
            this.payload = payload;
        }
    }

    /**
     * Reads one complete frame; guests always mask their frames (RFC 6455, 5.3).
     * Null when the read timeout passed before a frame began (a timeout in
     * the middle of a frame throws: the stream position is lost then).
     */
    private Frame readFrame(InputStream in) throws IOException {
        int b0;
        try {
            b0 = in.read();
        } catch (java.net.SocketTimeoutException e) {
            return null;
        }
        if (b0 < 0) throw new EOFException();
        int b1 = in.read();
        if (b1 < 0) throw new EOFException();
        boolean fin = (b0 & 0x80) != 0;
        int opcode = b0 & 0x0F;
        boolean masked = (b1 & 0x80) != 0;
        long length = b1 & 0x7F;
        if (length == 126) length = readShort(in);
        else if (length == 127) length = readLong(in);
        if (length > MAX_PAYLOAD) throw new IOException("frame too large");
        byte[] mask = masked ? readN(in, 4) : null;
        byte[] payload = readN(in, (int) length);
        if (masked) unmask(payload, mask);
        return new Frame(fin, opcode, payload);
    }

    private static long readShort(InputStream in) throws IOException {
        byte[] buf = readN(in, 2);
        return ((buf[0] & 0xFFL) << 8) | (buf[1] & 0xFFL);
    }

    private static long readLong(InputStream in) throws IOException {
        byte[] buf = readN(in, 8);
        long length = 0;
        for (byte b : buf) length = (length << 8) | (b & 0xFFL);
        return length;
    }

    private static byte[] readN(InputStream in, int n) throws IOException {
        byte[] buf = new byte[n];
        int read = 0;
        while (read < n) {
            int got = in.read(buf, read, n - read);
            if (got < 0) throw new EOFException();
            read += got;
        }
        return buf;
    }

    private static void unmask(byte[] payload, byte[] mask) {
        for (int i = 0; i < payload.length; i++) {
            payload[i] ^= mask[i & 3];
        }
    }

    private void writePong(byte[] payload) {
        writeFrame(OP_PONG, payload);
    }

    private void writeClose() {
        writeFrame(OP_CLOSE, new byte[0]);
    }

    private void writeFrame(int opcode, byte[] payload) {
        if (closed) return;
        writer.execute(() -> {
            try {
                OutputStream out = socket.getOutputStream();
                writeFrameHeader(out, opcode, payload.length);
                out.write(payload);
                out.flush();
            } catch (IOException ignored) {
                // the reader thread notices the drop
            }
        });
    }

    private static void writeFrameHeader(OutputStream out, int opcode, int length) throws IOException {
        out.write(0x80 | opcode); // FIN + opcode
        if (length < 126) {
            out.write(length);
        } else if (length <= 0xFFFF) {
            out.write(126);
            out.write((length >> 8) & 0xFF);
            out.write(length & 0xFF);
        } else {
            out.write(127);
            for (int shift = 56; shift >= 0; shift -= 8) {
                out.write((int) ((length >> shift) & 0xFF));
            }
        }
    }
}
