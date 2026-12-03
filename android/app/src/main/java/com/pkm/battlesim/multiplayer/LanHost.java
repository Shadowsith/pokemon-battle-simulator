package com.pkm.battlesim.multiplayer;

import java.io.IOException;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/** The host's TCP server: accepts guests and gives each one a peer id ("c1", "c2", …). */
final class LanHost {
    private final ServerSocket server;
    private final LanEvents events;
    private final Map<String, LanPeer> peers = new ConcurrentHashMap<>();
    private final AtomicInteger nextId = new AtomicInteger();

    LanHost(LanEvents events) throws IOException {
        this.events = events;
        this.server = new ServerSocket(0); // any free port; DNS-SD tells the guests
    }

    int port() {
        return server.getLocalPort();
    }

    void start() {
        Thread acceptor = new Thread(this::acceptLoop, "pbsim-host");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    /** Send to one peer, or to every peer with "all". */
    void send(String peer, byte[] data) {
        if ("all".equals(peer)) {
            for (LanPeer p : peers.values()) p.send(data);
            return;
        }
        LanPeer p = peers.get(peer);
        if (p != null) p.send(data);
    }

    void close() {
        try {
            server.close();
        } catch (IOException ignored) {
            // already closed
        }
        for (LanPeer p : peers.values()) p.close();
        peers.clear();
    }

    private void acceptLoop() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                String id = "c" + nextId.incrementAndGet();
                LanPeer peer = new LanPeer(id, socket, events, () -> peers.remove(id));
                peers.put(id, peer);
                events.onPeer(id, true);
                peer.start();
            } catch (IOException e) {
                if (server.isClosed()) return;
            }
        }
    }
}
