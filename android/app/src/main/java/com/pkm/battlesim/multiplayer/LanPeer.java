package com.pkm.battlesim.multiplayer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * One TCP connection. A reader thread forwards every received chunk as is;
 * writes go through a single-thread executor so they keep their order and
 * never block the plugin thread. Frames are built and split in JS
 * (framing.ts), so this class only moves bytes.
 */
final class LanPeer {
    private static final int READ_BUFFER = 64 * 1024;

    private final String id;
    private final Socket socket;
    private final LanEvents events;
    private final Runnable onClosed;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private volatile boolean closed;

    LanPeer(String id, Socket socket, LanEvents events, Runnable onClosed) throws IOException {
        this.id = id;
        this.socket = socket;
        this.events = events;
        this.onClosed = onClosed;
        socket.setTcpNoDelay(true);
        socket.setKeepAlive(true);
    }

    String id() {
        return id;
    }

    void start() {
        Thread reader = new Thread(this::readLoop, "pbsim-peer-" + id);
        reader.setDaemon(true);
        reader.start();
    }

    void send(byte[] data) {
        if (closed) return;
        writer.execute(() -> {
            try {
                OutputStream out = socket.getOutputStream();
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
        try {
            socket.close();
        } catch (IOException ignored) {
            // already gone
        }
        writer.shutdown();
        onClosed.run();
        events.onPeer(id, false);
    }

    private void readLoop() {
        byte[] buf = new byte[READ_BUFFER];
        try {
            InputStream in = socket.getInputStream();
            while (!closed) {
                int n = in.read(buf);
                if (n < 0) break;
                if (n > 0) events.onData(id, Arrays.copyOf(buf, n));
            }
        } catch (IOException ignored) {
            // connection dropped
        } finally {
            close();
        }
    }
}
