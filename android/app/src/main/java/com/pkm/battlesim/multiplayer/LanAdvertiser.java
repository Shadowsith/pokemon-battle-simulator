package com.pkm.battlesim.multiplayer;

import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.util.Log;
import java.util.Map;

/** Publishes the host's session as a DNS-SD service, with the session info in TXT records. */
final class LanAdvertiser {
    private static final String TAG = "LocalMultiplayer";

    private final NsdManager nsd;
    private final NsdManager.RegistrationListener listener = new NsdManager.RegistrationListener() {
        @Override
        public void onServiceRegistered(NsdServiceInfo info) {
            Log.d(TAG, "registered " + info.getServiceName());
        }

        @Override
        public void onRegistrationFailed(NsdServiceInfo info, int errorCode) {
            Log.w(TAG, "registration failed: " + errorCode);
        }

        @Override
        public void onServiceUnregistered(NsdServiceInfo info) {}

        @Override
        public void onUnregistrationFailed(NsdServiceInfo info, int errorCode) {}
    };
    private boolean registered;

    LanAdvertiser(NsdManager nsd) {
        this.nsd = nsd;
    }

    void register(String serviceName, int port, Map<String, String> txt) {
        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName(serviceName);
        info.setServiceType(LocalMultiplayerPlugin.SERVICE_TYPE);
        info.setPort(port);
        for (Map.Entry<String, String> e : txt.entrySet()) info.setAttribute(e.getKey(), e.getValue());
        nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener);
        registered = true;
    }

    void unregister() {
        if (!registered) return;
        registered = false;
        try {
            nsd.unregisterService(listener);
        } catch (IllegalArgumentException ignored) {
            // registration never completed
        }
    }
}
