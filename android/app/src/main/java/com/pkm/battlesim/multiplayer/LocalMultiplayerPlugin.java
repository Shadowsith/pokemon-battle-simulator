package com.pkm.battlesim.multiplayer;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.util.Base64;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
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
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * LAN back end of local multiplayer (docs/multiplayer-concept.md, section D):
 * DNS-SD `_pbsim._tcp` for discovery, a TCP server on the host, one TCP
 * connection per guest. Bytes cross the bridge as base64; framing and the
 * protocol live in JS (lan-transport.ts). Events: `data`, `peer`,
 * `serviceFound`, `serviceLost`, `webServerState`.
 * The web server for browser guests (docs/local-webserver-concept.md, 4.4)
 * serves the web build from the assets (`public/`, copied by `npx cap sync`)
 * and accepts the guests as WebSocket peers `w1`, `w2`, ….
 */
@CapacitorPlugin(name = "LocalMultiplayer")
public class LocalMultiplayerPlugin extends Plugin implements LanEvents {
    static final String SERVICE_TYPE = "_pbsim._tcp";
    private static final String HOST_PEER = "host";
    private static final int CONNECT_TIMEOUT_MS = 5000;
    /** The fixed web server port (concept 4.5); the next free one is a fallback. */
    private static final int WEB_SERVER_PORT = 8642;
    /**
     * The token file in the app's no-backup directory: removed with the app,
     * kept across restarts and updates, and (unlike SharedPreferences under
     * allowBackup) never restored onto a reinstall from a cloud backup.
     */
    private static final String WEB_TOKEN_FILE = "web-server-token";

    private final ExecutorService io = Executors.newCachedThreadPool();
    private LanHost host;
    private LanAdvertiser advertiser;
    private LanDiscovery discovery;
    private LanPeer client;
    private WifiManager.MulticastLock multicastLock;
    private WebHost webServer;
    /** The session `/api/session` reports (kept for a server opened later). */
    private String webSessionJson;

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
        if ("all".equals(peer) && webServer != null) webServer.send("all", bytes);
        if (client != null && (HOST_PEER.equals(peer) || "all".equals(peer))) client.send(bytes);
        else if (peer.startsWith("w") && webServer != null) webServer.send(peer, bytes);
        else if (host != null) host.send(peer, bytes);
        call.resolve();
    }

    /**
     * Ends hosting, discovery and the guest connection. The web server stays
     * open (leaving a match must not cost the browser guests their page and
     * link); only its WS guests are dropped, since their session is gone. It
     * stops with "Webserver schließen", when the app goes to the background /
     * the device sleeps ({@link #handleOnStop}) or when the app closes.
     */
    @PluginMethod
    public void close(PluginCall call) {
        closeSessions();
        call.resolve();
    }

    // --- web server for browser guests (docs/local-webserver-concept.md, 4.1) ---

    @PluginMethod
    public void startWebServer(PluginCall call) {
        if (webServer != null) {
            call.resolve(webServerInfo());
            return;
        }
        Integer preferred = call.getInt("port");
        io.execute(() -> {
            try {
                WebHost server = WebHost.open(preferred != null ? preferred : WEB_SERVER_PORT,
                        webToken(), () -> assets(), this);
                server.setSession(webSessionJson);
                webServer = server;
                keepScreenOn(true);
                notifyWebState("running", null);
                call.resolve(webServerInfo());
            } catch (IOException e) {
                notifyWebState("failed", e.getMessage());
                call.reject("Webserver konnte nicht gestartet werden: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stopWebServer(PluginCall call) {
        stopWebServerQuietly();
        call.resolve();
    }

    @PluginMethod
    public void webServerAddresses(PluginCall call) {
        // Read fresh: the hotspot subnet changes (Android 11+), never store IPs.
        JSObject ret = new JSObject();
        ret.put("addresses", addressesJson());
        call.resolve(ret);
    }

    @PluginMethod
    public void setWebSession(PluginCall call) {
        JSObject txt = call.getObject("txt", null);
        webSessionJson = txt != null ? txt.toString() : null;
        if (webServer != null) webServer.setSession(webSessionJson);
        call.resolve();
    }

    /**
     * The app left the foreground (home button, app switch, screen off / sleep):
     * stop the web server, the host can't keep its guests alive in the
     * background anyway. The token is persistent, so reopening it later
     * brings back the same link and QR code.
     */
    @Override
    protected void handleOnStop() {
        stopWebServerQuietly();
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
        closeSessions();
        stopWebServerQuietly();
    }

    /** Everything of the current session; the web server keeps running (WS guests dropped). */
    private synchronized void closeSessions() {
        if (discovery != null) discovery.stop();
        stopHosting();
        if (client != null) client.close();
        client = null;
        if (webServer != null) webServer.dropPeers();
        if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
    }

    private synchronized void stopHosting() {
        if (advertiser != null) advertiser.unregister();
        advertiser = null;
        if (host != null) host.close();
        host = null;
    }

    private synchronized void stopWebServerQuietly() {
        WebHost server = webServer;
        webServer = null;
        if (server == null) return;
        server.close(); // every WS guest surfaces as `peer … lost`
        keepScreenOn(false);
        notifyWebState("stopped", null);
    }

    private JSObject webServerInfo() {
        JSObject ret = new JSObject();
        ret.put("port", webServer.port());
        ret.put("token", webServer.token());
        ret.put("addresses", addressesJson());
        return ret;
    }

    /** Hotspot interfaces first (concept 4.4); each as { ip, iface, hotspot }. */
    private JSArray addressesJson() {
        JSArray list = new JSArray();
        for (LanAddresses.Address address : LanAddresses.list()) {
            JSObject entry = new JSObject();
            entry.put("ip", address.ip);
            entry.put("iface", address.iface);
            entry.put("hotspot", address.hotspot);
            list.put(entry);
        }
        return list;
    }

    private void notifyWebState(String state, String reason) {
        JSObject ev = new JSObject();
        ev.put("state", state);
        if (reason != null) ev.put("reason", reason);
        notifyListeners("webServerState", ev);
    }

    /** The host device must not sleep while browser guests are connected. */
    private void keepScreenOn(boolean on) {
        if (getActivity() == null) return;
        getActivity().runOnUiThread(() -> {
            if (getActivity().getWindow() == null) return;
            if (on) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    /**
     * The web server's access token, the same on every start of this
     * installation: created the first time the server opens and kept in the
     * app's private no-backup storage until the app is uninstalled (or its
     * data cleared). A saved link or QR code on a guest device keeps working.
     */
    private String webToken() {
        return WebToken.loadOrCreate(new java.io.File(getContext().getNoBackupFilesDir(), WEB_TOKEN_FILE));
    }

    private AssetManager assets() {
        return getContext().getAssets();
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
