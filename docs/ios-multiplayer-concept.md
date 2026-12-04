# Technical concept: iOS LAN back end for local multiplayer

**Status:** implemented (2026-12-04), not yet built or tested on a Mac / device: `ios/` exists (`npx cap add ios`), the plugin is in `ios/App/App/Multiplayer/`, `SessionService` uses `LanTransport` on iOS, the lobby shows the permission banner. Open: build in Xcode, the XCTest target (section 6) and the device matrix · **Phase:** finishes phase 3 of [multiplayer-concept.md](multiplayer-concept.md) (section D) · **Scope:** the Swift side of the existing `LocalMultiplayer` Capacitor plugin, so that iOS joins the LAN sessions that Android and Electron already play (same Wi-Fi or a phone hotspot). Bluetooth / Multipeer stays phase 4.

## 1. Goal

iOS gets the same `LocalMultiplayer` plugin API that Android (`android/app/src/main/java/com/pkm/battlesim/multiplayer/`) and Electron (`plugins/local-multiplayer/electron/`) implement. Nothing above the plugin changes: `LanTransport`, framing, protocol, `HostSession` / `ClientSession`, `SessionService`, `BattleLink`, the coop run and the tournament all stay as they are. Any pairing works: iOS ↔ iOS, iOS ↔ Android, iOS ↔ Electron, with either device as host.

Later features that ride on the sessions (the minigames' `RemoteSeat`, see the Minispiele concept) get iOS for free, because they only see `MultiplayerTransport`.

## 2. How the existing back ends work

Both back ends are thin byte movers. Framing (4-byte big-endian length + JSON, `framing.ts`) and the protocol (`protocol.ts`) live in JS.

| Piece | Android (Java) | Electron (Node, main process) |
|---|---|---|
| Plugin entry | `LocalMultiplayerPlugin` (`@CapacitorPlugin(name = "LocalMultiplayer")`, registered in `MainActivity`) | `plugin.mts` (`__capacitorElectronPlugin` contract of `@capawesome/capacitor-electron`) |
| TCP server (host) | `LanHost`: `ServerSocket(0)`, accept loop, peer ids `c1`, `c2`, … | `lan-host.mts`: `net.Server` on port 0, same ids |
| One connection | `LanPeer`: reader thread forwards raw chunks, single-thread writer, `TCP_NODELAY`, keepalive | `lan-peer.mts`: `net.Socket`, same behaviour |
| Advertising | `LanAdvertiser`: `NsdManager.registerService`, TXT attributes | `bonjour-service` `publish` |
| Discovery | `LanDiscovery`: `NsdManager.discoverServices` + a resolve queue (one resolve at a time) | `bonjour-service` `find`, `up` / `txt-update` / `down` |
| Extras | `WifiManager.MulticastLock` | Picks the interface address the answer came from |

### The contract the iOS plugin must match exactly

These details are what makes the back ends interoperable. The iOS plugin keeps all of them:

- **Service type** `_pbsim._tcp`, domain `local.`; **service name** = the session id (`sess-xxxxxxxx`, well below the 63-byte DNS label limit).
- **TXT records** are opaque string pairs to the plugin (`id`, `name`, `mode`, `fmt`, `seats`, `at`, written and read by `sessionToTxt` / `sessionFromTxt` in `lan-transport.ts`). An empty value is `""`, never a missing key.
- **Methods:** `advertise({ serviceName, txt }) → { port }`, `startDiscovery()`, `stopDiscovery()`, `connect({ host, port }) → { peer }`, `send({ peer, data })`, `close()`.
- **Events:** `data { peer, data(base64) }`, `peer { peer, state: 'connected' | 'lost' }`, `serviceFound { serviceName, host, port, txt }`, `serviceLost { serviceName }`.
- **Peer ids:** on the guest the host is always `"host"`; on the host the guests are `c1`, `c2`, … in accept order. `send` with `"all"` goes to every guest (host) or to the host (guest).
- **Ordering:** `connect` emits `peer { host, connected }` **before** it resolves (`LanTransport` relies on it). A host emits `peer { cN, connected }` on accept, before any `data` of that peer.
- **`data` is a raw stream chunk** (any split); the JS `FrameJoiner` reassembles frames per peer.
- **Errors** reject with the same German messages (`serviceName fehlt`, `host / port fehlen`, `peer / data fehlen`, `Server konnte nicht gestartet werden: …`, `Verbindung zum Host fehlgeschlagen: …`). The connect timeout is 5 s.
- **`advertise` again** replaces the previous server and service; **`close`** stops hosting (with a DNS-SD goodbye so guests drop the session), discovery and all connections. A `txt` change on a running service is reported as a new `serviceFound` (like Electron's `txt-update`).

## 3. iOS design

### 3.1 Platform choice: Network.framework

`NWListener` (TCP server + Bonjour publishing in one), `NWBrowser` (Bonjour browsing with TXT records) and `NWConnection` (TCP). Reasons:

- It is Apple's current API; `NetService` is deprecated, and `CFStream` / BSD sockets need more code for the same result.
- Bonjour goes through the system's `mDNSResponder`, so **no multicast entitlement** (`com.apple.developer.networking.multicast`) is needed. Porting Electron's approach (a raw mDNS socket like `bonjour-service`) would need that entitlement, which Apple grants only on request. That rules it out.
- It reports the iOS local network permission state (`.waiting(NWError)`), which the old APIs don't.
- Every API used here exists since iOS 13 (`NWBrowser` with TXT records), well below the minimum iOS version of Capacitor 8.

### 3.2 Project setup

- `npx cap add ios` (script `cap:add:ios` exists; `@capacitor/ios` 8 is already a dependency). New Capacitor 8 projects use Swift Package Manager by default (CocoaPods works too and changes nothing here); `npx cap sync` keeps working, `cap:sync` needs no change.
- The plugin lives in the app target, like on Android: `ios/App/App/Multiplayer/`. No separate npm package (Electron needs one only because `@capawesome/capacitor-electron` discovers plugins through `package.json`).
- A **local plugin needs explicit registration** on iOS (Capacitor only auto-registers plugins from npm packages): a `MainViewController: CAPBridgeViewController` that overrides `capacitorDidLoad()` and calls `bridge?.registerPluginInstance(LocalMultiplayerPlugin())`, and `Main.storyboard` pointing its root view controller at `MainViewController` (custom class, module `App`). This is the iOS counterpart of `registerPlugin(...)` in Android's `MainActivity`.
- Add a `package.json` script `cap:open:ios` next to the Android one.

### 3.3 Files (`ios/App/App/Multiplayer/`)

Same split as Android, one small class per concern. Everything runs on **one serial `DispatchQueue` (`pbsim.lan`)** that every `NWListener` / `NWBrowser` / `NWConnection` is started on, so the plugin needs no locks (the Android `synchronized` blocks map to "runs on the queue").

| File | Class | Android counterpart | Job |
|---|---|---|---|
| `LocalMultiplayerPlugin.swift` | `LocalMultiplayerPlugin: CAPPlugin, CAPBridgedPlugin` | `LocalMultiplayerPlugin` | Bridge only: `jsName = "LocalMultiplayer"`, `pluginMethods` for the six methods, argument checks, base64, `notifyListeners`. Delegates to `LanService`. |
| `LanService.swift` | `LanService` | the plugin's private state | Owns host, discovery and client; `advertise` / `connect` / `send` / `close`. Bridge-free, so it can be tested (section 6). Talks back through `LanEvents`. |
| `LanEvents.swift` | `protocol LanEvents` | `LanEvents` | `onData(peer, Data)`, `onPeer(peer, connected)`, `onServiceFound(…)`, `onServiceLost(name)`, `onDiscoveryState(…)`. |
| `LanHost.swift` | `LanHost` | `LanHost` + `LanAdvertiser` | `NWListener(using: .tcp)` on any port with `service = NWListener.Service(name:type:domain:txtRecord:)`; waits for `.ready` to report the port; accepts connections as `c1`, `c2`, …; `send(to:)` incl. `"all"`; `close()` cancels the listener (the system sends the Bonjour goodbye) and all peers. |
| `LanPeer.swift` | `LanPeer` | `LanPeer` | Wraps one `NWConnection`: a receive loop (`receive(minimumIncompleteLength: 1, maximumLength: 65536)`) forwarding each chunk, `send` (Network.framework keeps send order; an error closes the peer), one-shot `close()` that reports `lost` once. |
| `LanDiscovery.swift` | `LanDiscovery` | `LanDiscovery` | `NWBrowser(for: .bonjourWithTXTRecord(type: "_pbsim._tcp", domain: nil))`; maps `browseResultsChangedHandler` changes: `.added` / `.changed` (metadata) → `serviceFound`, `.removed` → `serviceLost`; remembers each result's `NWEndpoint` by service name. |
| `LanEndpoints.swift` | `LanEndpoints` | – | Encodes / decodes the `host` value for Bonjour endpoints (section 3.4). |
| `MainViewController.swift` (in `App/`) | `MainViewController` | `MainActivity` | Registers the plugin. |
| `LanNetwork.swift` | `LanNetwork` | – | Service type, TCP / browse parameters, the `PolicyDenied` check, error texts. |

TCP parameters for listener and connections: `NWProtocolTCP.Options` with `noDelay = true` (battle events and later minigame inputs are small and latency-sensitive) and `enableKeepalive = true`; `NWParameters.includePeerToPeer = false` in phase 3 (see 3.7); `prohibitedInterfaceTypes = [.cellular]` so a guest never tries to reach a LAN host over mobile data.

### 3.4 The one real difference: resolving a found host

Android and Electron resolve every found service to an IP address and port, and `serviceFound` carries them. `NWBrowser` deliberately doesn't resolve: a result is only `(name, type, domain)` plus TXT records. Apple's guidance is to resolve at connect time by handing the Bonjour endpoint to `NWConnection`, which picks the right interface and address itself.

**Decision:** on iOS, `serviceFound` carries an **endpoint token** instead of an address: `host = "bonjour:<serviceName>"`, `port = 0`. `LanTransport` already treats `host` / `port` as opaque values it stores and hands back to `connect()`, so it needs no code change; the iOS `connect()` sees the `bonjour:` prefix and connects `NWConnection(to: .service(name:type:"_pbsim._tcp", domain:"local.", interface: nil))`. A plain IP host still works too (`.hostPort`), so a manually entered address or a later fallback can use the same method.

Why this and not the alternatives:

| Option | Verdict |
|---|---|
| Endpoint token (chosen) | No resolve per found service (Apple calls that a Bonjour faux pas); interface choice is done by the system, which matters on an iPhone that is its own hotspot (`bridge100`) or has a VPN; a reconnect after the host's listener restarted on a new port still works, because the name is resolved again at connect time. |
| `DNSServiceResolve` + `DNSServiceGetAddrInfo` (dns_sd C API) per result | Works and gives real IP/port, but is low-level callback code with `DNSServiceRef` lifetimes, and resolves services we never join. Kept as fallback only if the token ever causes trouble. |
| `NetService.resolve` | Deprecated, run-loop based, doesn't report the local network permission state. |
| A throw-away `NWConnection` to read the remote IP | Opens a real TCP connection to the host, whose `LanHost` would report a guest `connected` then `lost`. Rejected. |

The other direction needs nothing special: Android's `NsdManager` and Electron's `bonjour-service` resolve an iOS host's service to its IP and port like any other, because `NWListener` publishes a normal SRV / TXT / A / AAAA record set.

Required small JS change: the doc comment of `LanService.host` in `local-multiplayer.plugin.ts` says "an address, or a platform endpoint token; pass it back to `connect()` unchanged", and the comment at the top of the file names the iOS path.

### 3.5 Local network permission

iOS 14+ asks the user before an app may use the local network. Needed in `ios/App/App/Info.plist`:

- `NSLocalNetworkUsageDescription`: German text, e.g. "Damit du mit Freunden im selben WLAN oder über einen Hotspot kämpfen kannst, sucht die App nach Spielen in deinem lokalen Netzwerk."
- `NSBonjourServices`: `["_pbsim._tcp"]`. Without it, iOS silently refuses to browse or publish the type.

`NSBluetoothAlwaysUsageDescription` is not needed in phase 3 (it belongs to Multipeer, phase 4).

The prompt appears on the first browse or publish, which happens when the lobby opens (`SessionService.startDiscovery()`), so it comes in context. If the user denies it, `NWBrowser` (and `NWListener`) go to `.waiting` with the DNS error `kDNSServiceErr_PolicyDenied` (−65570). The plan:

- New **optional** plugin event `discoveryState { state: 'ready' | 'denied' | 'failed', reason? }`. iOS emits it from the browser / listener state handlers; Android and Electron don't need to (no listener → nothing happens).
- New **optional** method `openSettings()`: on iOS opens `UIApplication.openSettingsURLString`; Android and Electron reject as unimplemented (Capacitor's default), and the UI only shows the button when the state was `denied`.
- `LanTransport` exposes it as `permission$: Observable<'unknown' | 'granted' | 'denied'>` (a `LanTransport`-only addition, not part of `MultiplayerTransport`), `SessionService` turns it into a signal, and the lobby shows a banner: "Zugriff auf das lokale Netzwerk ist aus. Ohne ihn findet die App keine Spiele." with a button "Einstellungen öffnen". New i18n keys under `multiplayer.permission.*`.
- iOS has no API to ask "is it granted?" up front, so the state stays `unknown` until the browser reports `.ready` or `.waiting`.

### 3.6 App lifecycle

- iOS suspends a backgrounded app within seconds; its sockets die. The session layer already covers this: a lost peer has a 30 s grace period, the guest reconnects (`onHello` reattach with a `snapshot` and the buffered events). The plugin only has to report `lost` correctly and accept the reconnect.
- When the **host** returns from the background, the system may have failed its listener. `LanHost` watches `stateUpdateHandler`; on `.failed` it recreates the listener with the same service name and TXT records (a new port is fine: iOS guests resolve the name again, Android / Electron guests get a fresh `serviceFound`). This restart lives inside the plugin, so JS sees only a short `serviceLost` / `serviceFound` blip.
- The browser is restarted on `UIApplication.willEnterForegroundNotification` if it had failed.
- Optional follow-up, not required for phase 3: keep the screen on (`UIApplication.shared.isIdleTimerDisabled`) during a multiplayer battle, because auto-lock backgrounds the app. Android has the same issue today, so it should be one cross-platform setting, not part of this plugin.

### 3.7 Peer-to-peer (AWDL) for phase 4

`NWParameters.includePeerToPeer = true` lets Bonjour and TCP run over Apple Wireless Direct Link, so **two iPhones can play without any Wi-Fi network**, with the same plugin, the same framing and the same code paths. This may replace the planned `MultipeerConnectivity` back end for iOS ↔ iOS (phase 4) at a fraction of the work. It stays off in phase 3: AWDL can add latency to the normal Wi-Fi link, and the lobby has no transport choice yet. Phase 4 decides between "AWDL through this plugin" and "Multipeer", and the multiplayer concept's section D is updated then.

## 4. Changes outside `ios/`

| File | Change |
|---|---|
| `src/app/core/multiplayer/session.service.ts` | `ensureTransport()`: `platform === 'ios'` joins Android / Electron in using `LanTransport`. The "folgt in Phase 3" throw goes away (other native platforms no longer exist), and so does its `ERROR_KEYS` entry and the `multiplayer.error.lanPhase3` i18n key. Adds the `lanPermission` signal (3.5). |
| `src/app/core/multiplayer/local-multiplayer.plugin.ts` | Doc comments (endpoint token), optional `discoveryState` event and `openSettings()` method. |
| `src/app/core/multiplayer/lan-transport.ts` | `permission$` from `discoveryState`; nothing else. |
| `src/app/pages/multiplayer/` | Permission banner with "Einstellungen öffnen" (iOS only in practice). The hotspot hint ("Ein Gerät startet einen Hotspot …") already planned for mixed pairs. |
| `public/assets/i18n/{de,en}.json` | `multiplayer.permission.*` keys. |
| `package.json` | `cap:open:ios`. |
| `docs/multiplayer-concept.md`, `CLAUDE.md` | Status lines: iOS LAN back end, files, how to test. |

## 5. Implementation tasks (in order, each self-contained)

1. **Project:** `npx cap add ios`, `MainViewController` + storyboard, `Info.plist` keys, `cap:open:ios`. Check that the app starts and the web layer loads.
2. **Plugin skeleton:** `LocalMultiplayerPlugin` with argument checks and German rejections, `LanEvents`, `LanService` with empty implementations. JS calls reach Swift (no `UNIMPLEMENTED`).
3. **Host:** `LanHost` + `LanPeer`. An Android or Electron guest finds the iOS host and plays a PvP battle.
4. **Guest:** `LanDiscovery` + `LanEndpoints` + `connect`. The iOS guest finds an Android / Electron host and plays a PvP battle.
5. **JS side:** `SessionService` picks `LanTransport` on iOS; plugin doc comments; `discoveryState` / `openSettings` and the lobby banner.
6. **Robustness:** listener restart on `.failed`, browser restart on foreground, `close()` during a pending `connect`, connect timeout (5 s through a `DispatchWorkItem` that cancels the `NWConnection`).
7. **Tests** (section 6) and the device matrix.
8. **Docs:** update `multiplayer-concept.md` (status, section D, handover table) and `CLAUDE.md`.

Size estimate: about 500–700 lines of Swift in 8 files (Android is ~550 lines of Java in 6), plus ~100 lines of TS / HTML and i18n.

## 6. Verification

- **JS specs (Karma, CI):** extend `lan-transport.spec.ts` with a fake plugin that reports `host = "bonjour:…"`, `port = 0`: the session is listed, `connect` gets the token back unchanged, a reconnect after `serviceLost` still uses the remembered endpoint. A spec for `permission$` from `discoveryState`. `session.service.spec.ts`: `ios` picks `LanTransport`.
- **Swift unit tests (XCTest, `ios/App/AppTests`, run on a Mac; not added yet, because the test target has to be created in Xcode):** the counterpart of `npm run test:electron-plugins`: two `LanService` instances in one process with a recording `LanEvents`, over real Bonjour and TCP on the simulator: advertise → found with TXT → connect → `peer` events in the right order → data both ways, split and joined → `"all"` → close → `serviceLost` and `lost`. Plus `LanEndpoints` round trips. Because `LanService` is bridge-free, no Capacitor mock is needed.
- **No Mac in CI:** the Swift side can't be built in this repository's cloud environment. The plan assumes a Mac with Xcode for tasks 1–4 and 7; tasks 5 and the JS specs can be done and verified anywhere.
- **Device matrix (manual):**
  - iOS ↔ iOS, same Wi-Fi (both directions as host).
  - iOS ↔ Android, same Wi-Fi (both directions).
  - iOS ↔ Android over a hotspot: iPhone as hotspot (iPhone host and Android host), Android as hotspot.
  - iOS ↔ Electron, same Wi-Fi.
  - Modes: PvP singles, PvP doubles, coop vs NPC, coop run, tournament.
  - Host and guest backgrounded mid-battle for < 30 s (reconnect) and > 30 s (loss / AI takeover).
  - Permission denied on first launch → banner → Settings → allowed → lobby finds games without an app restart.
  - Simulator ↔ Android device on the Mac's Wi-Fi as a quick dev setup (the simulator uses the Mac's network).

## 7. Risks

- **Endpoint token vs. a future manual "join by IP"** – none: `connect` accepts both forms.
- **Bonjour on guest Wi-Fi / corporate networks** often blocks multicast; same limitation as Android and Electron, the hotspot path is the documented way out.
- **iPhone as hotspot + host:** the listener listens on all interfaces, and Bonjour runs on `bridge100`; Android guests on that hotspot resolve the iPhone's hotspot address. Has to be confirmed on devices (matrix above), it is the main mixed-pair path without a router.
- **Name collisions:** session ids are random, but if Bonjour renames a service (`sess-x (2)`), the TXT `id` still carries the real session id, and `LanTransport` keys sessions by TXT `id`, not by service name. Nothing to do.
- **App Store review:** the local network prompt text must say why; the German text above does. No special entitlements are requested.
