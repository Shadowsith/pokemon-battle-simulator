package com.pkm.battlesim.multiplayer;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The device's LAN addresses for the QR code (docs/local-webserver-concept.md,
 * 4.4): IPv4, up, not loopback. Hotspot interfaces (their subnet is random
 * since Android 11 — the IP is read fresh on every call, never stored) sort
 * first and carry `hotspot = true`.
 */
final class LanAddresses {

    /** One address as the renderer's `WebServerAddress`. */
    static class Address {
        final String ip;
        final String iface;
        final boolean hotspot;

        Address(String ip, String iface, boolean hotspot) {
            this.ip = ip;
            this.iface = iface;
            this.hotspot = hotspot;
        }
    }

    private static final String[] HOTSPOT_PREFIXES = {"ap", "swlan", "softap", "wlan1"};

    private LanAddresses() {}

    static List<Address> list() {
        List<Address> hotspots = new ArrayList<>();
        List<Address> normal = new ArrayList<>();
        try {
            for (NetworkInterface iface : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!iface.isUp() || iface.isLoopback()) continue;
                for (InetAddress addr : Collections.list(iface.getInetAddresses())) {
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress() || addr.isLinkLocalAddress()) continue;
                    String ip = addr.getHostAddress();
                    String name = iface.getName();
                    (isHotspotInterface(name) ? hotspots : normal).add(new Address(ip, name, isHotspotInterface(name)));
                }
            }
        } catch (SocketException ignored) {
            // No usable interface: the UI shows "Kein WLAN oder Hotspot gefunden."
        }
        List<Address> all = new ArrayList<>(hotspots);
        all.addAll(normal);
        return all;
    }

    /** Wi-Fi hotspot interfaces ("ap0", "swlan0", "softap0", secondary "wlan1"). */
    static boolean isHotspotInterface(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase();
        for (String prefix : HOTSPOT_PREFIXES) {
            if (lower.startsWith(prefix)) return true;
        }
        return false;
    }
}
