package com.pkm.battlesim.multiplayer;

/** What the LAN sockets report back to the plugin (called from I/O threads). */
interface LanEvents {
    /** A raw chunk of the peer's TCP stream; JS reassembles the frames. */
    void onData(String peer, byte[] chunk);

    void onPeer(String peer, boolean connected);
}
