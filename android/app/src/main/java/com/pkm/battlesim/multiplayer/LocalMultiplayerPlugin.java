package com.pkm.battlesim.multiplayer;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * LAN back end of local multiplayer (docs/multiplayer-concept.md, section D):
 * DNS-SD `_pbsim._tcp` for discovery, a TCP server on the host, one TCP
 * connection per guest. Bytes cross the bridge as base64; framing and the
 * protocol live in JS (lan-transport.ts). Events: `data`, `peer`,
 * `serviceFound`, `serviceLost`.
 */
@CapacitorPlugin(name = "LocalMultiplayer")
public class LocalMultiplayerPlugin extends Plugin implements LanEvents {
    static final String SERVICE_TYPE = "_pbsim._tcp";
    private static final String HOST_PEER = "host";
    private static final int CONNECT_TIMEOUT_MS = 5000;

    private final ExecutorService io = Executors.newCachedThreadPool();
    private LanHost host;
    private LanAdvertiser advertiser;
    private LanDiscovery discovery;
    private LanPeer client;
    private WifiManager.MulticastLock multicastLock;

    @PluginMethod
    public void advertise(PluginCall call) {
        String serviceName = call.getString("serviceName");
        JSObject txt = call.getObject("txt", new JSObject());
        if (serviceName == null) {
            call.reject("serviceName fehlt");
            return;
        }
        io.execute(() -> {
            try {
                stopHosting();
                LanHost server = new LanHost(this);
                server.start();
                host = server;
                acquireMulticast();
                advertiser = new LanAdvertiser(nsd());
                advertiser.register(serviceName, server.port(), toMap(txt));
                JSObject ret = new JSObject();
                ret.put("port", server.port());
                call.resolve(ret);
            } catch (IOException e) {
                call.reject("Server konnte nicht gestartet werden: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        if (discovery == null) {
            discovery = new LanDiscovery(nsd(), new LanDiscovery.Listener() {
                @Override
                public void onResolved(NsdServiceInfo info) {
                    notifyListeners("serviceFound", toJs(info));
                }

                @Override
                public void onLost(String serviceName) {
                    JSObject ev = new JSObject();
                    ev.put("serviceName", serviceName);
                    notifyListeners("serviceLost", ev);
                }
            });
        }
        acquireMulticast();
        discovery.start();
        call.resolve();
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        if (discovery != null) discovery.stop();
        call.resolve();
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String address = call.getString("host");
        Integer port = call.getInt("port");
        if (address == null || port == null) {
            call.reject("host / port fehlen");
            return;
        }
        io.execute(() -> {
            Socket socket = new Socket();
            try {
                socket.connect(new InetSocketAddress(address, port), CONNECT_TIMEOUT_MS);
                if (client != null) client.close();
                LanPeer peer = new LanPeer(HOST_PEER, socket, this, () -> {});
                client = peer;
                onPeer(HOST_PEER, true);
                peer.start();
                JSObject ret = new JSObject();
                ret.put("peer", HOST_PEER);
                call.resolve(ret);
            } catch (IOException e) {
                try {
                    socket.close();
                } catch (IOException ignored) {
                    // never opened
                }
                call.reject("Verbindung zum Host fehlgeschlagen: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void send(PluginCall call) {
        String peer = call.getString("peer");
        String data = call.getString("data");
        if (peer == null || data == null) {
            call.reject("peer / data fehlen");
            return;
        }
        byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
        if (client != null && (HOST_PEER.equals(peer) || "all".equals(peer))) client.send(bytes);
        else if (host != null) host.send(peer, bytes);
        call.resolve();
    }

    @PluginMethod
    public void close(PluginCall call) {
        shutdown();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        shutdown();
        io.shutdownNow();
    }

    @Override
    public void onData(String peer, byte[] chunk) {
        JSObject ev = new JSObject();
        ev.put("peer", peer);
        ev.put("data", Base64.encodeToString(chunk, Base64.NO_WRAP));
        notifyListeners("data", ev);
    }

    @Override
    public void onPeer(String peer, boolean connected) {
        JSObject ev = new JSObject();
        ev.put("peer", peer);
        ev.put("state", connected ? "connected" : "lost");
        notifyListeners("peer", ev);
    }

    private synchronized void shutdown() {
        if (discovery != null) discovery.stop();
        stopHosting();
        if (client != null) client.close();
        client = null;
        if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
    }

    private synchronized void stopHosting() {
        if (advertiser != null) advertiser.unregister();
        advertiser = null;
        if (host != null) host.close();
        host = null;
    }

    private NsdManager nsd() {
        return (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
    }

    /** Some devices drop multicast (and so DNS-SD) packets unless a lock is held. */
    private synchronized void acquireMulticast() {
        if (multicastLock == null) {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) return;
            multicastLock = wifi.createMulticastLock("pbsim");
            multicastLock.setReferenceCounted(false);
        }
        if (!multicastLock.isHeld()) multicastLock.acquire();
    }

    private static Map<String, String> toMap(JSObject obj) {
        Map<String, String> map = new HashMap<>();
        Iterator<String> keys = obj.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            map.put(key, obj.optString(key, ""));
        }
        return map;
    }

    @SuppressWarnings("deprecation") // getHost() still works on API 34+; getHostAddresses() needs 34
    private static JSObject toJs(NsdServiceInfo info) {
        JSObject ev = new JSObject();
        ev.put("serviceName", info.getServiceName());
        InetAddress address = info.getHost();
        ev.put("host", address != null ? address.getHostAddress() : null);
        ev.put("port", info.getPort());
        JSObject txt = new JSObject();
        for (Map.Entry<String, byte[]> e : info.getAttributes().entrySet()) {
            byte[] value = e.getValue();
            txt.put(e.getKey(), value != null ? new String(value, StandardCharsets.UTF_8) : "");
        }
        ev.put("txt", txt);
        return ev;
    }
}
