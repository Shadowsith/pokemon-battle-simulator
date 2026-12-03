package com.pkm.battlesim;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.pkm.battlesim.multiplayer.LocalMultiplayerPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LocalMultiplayerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
