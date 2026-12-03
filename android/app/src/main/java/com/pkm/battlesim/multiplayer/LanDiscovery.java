package com.pkm.battlesim.multiplayer;

import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.util.Log;
import java.util.ArrayDeque;
import java.util.Deque;

/**
 * Browses for hosts. NsdManager resolves only one service at a time on most
 * Android versions, so found services wait in a queue until resolved.
 */
final class LanDiscovery {
    private static final String TAG = "LocalMultiplayer";

    interface Listener {
        void onResolved(NsdServiceInfo info);

        void onLost(String serviceName);
    }

    private final NsdManager nsd;
    private final Listener listener;
    private final Deque<NsdServiceInfo> pending = new ArrayDeque<>();
    private boolean resolving;
    private boolean running;

    private final NsdManager.DiscoveryListener discoveryListener = new NsdManager.DiscoveryListener() {
        @Override
        public void onDiscoveryStarted(String serviceType) {}

        @Override
        public void onDiscoveryStopped(String serviceType) {}

        @Override
        public void onStartDiscoveryFailed(String serviceType, int errorCode) {
            Log.w(TAG, "discovery failed: " + errorCode);
        }

        @Override
        public void onStopDiscoveryFailed(String serviceType, int errorCode) {}

        @Override
        public void onServiceFound(NsdServiceInfo info) {
            enqueue(info);
        }

        @Override
        public void onServiceLost(NsdServiceInfo info) {
            listener.onLost(info.getServiceName());
        }
    };

    LanDiscovery(NsdManager nsd, Listener listener) {
        this.nsd = nsd;
        this.listener = listener;
    }

    synchronized void start() {
        if (running) return;
        running = true;
        nsd.discoverServices(LocalMultiplayerPlugin.SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener);
    }

    synchronized void stop() {
        if (!running) return;
        running = false;
        pending.clear();
        try {
            nsd.stopServiceDiscovery(discoveryListener);
        } catch (IllegalArgumentException ignored) {
            // discovery never started
        }
    }

    private synchronized void enqueue(NsdServiceInfo info) {
        if (!running) return;
        pending.add(info);
        resolveNext();
    }

    @SuppressWarnings("deprecation") // resolveService still works on API 34+, and is the only option below
    private synchronized void resolveNext() {
        if (resolving || pending.isEmpty() || !running) return;
        resolving = true;
        nsd.resolveService(pending.poll(), new NsdManager.ResolveListener() {
            @Override
            public void onServiceResolved(NsdServiceInfo info) {
                listener.onResolved(info);
                done();
            }

            @Override
            public void onResolveFailed(NsdServiceInfo info, int errorCode) {
                Log.w(TAG, "resolve failed for " + info.getServiceName() + ": " + errorCode);
                done();
            }
        });
    }

    private synchronized void done() {
        resolving = false;
        resolveNext();
    }
}
