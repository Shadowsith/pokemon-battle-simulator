# Technical concept: local multiplayer (PvP + coop)

**Status:** phases 1 and 2 landed: the headless engine (`core/battle/engine/`), session + protocol + dev transports (`core/multiplayer/`), and PvP 1 vs 1 (singles or doubles) between two browser tabs over `BroadcastChannelTransport` (dev builds). Open: the native LAN plugin (phase 3), Nearby / Multipeer (4), coop (5), 2 vs 2 (6), reconnect with snapshots, the turn timer · **Scope:** native apps only (Android / iOS via Capacitor) · **Connection:** Wi-Fi / hotspot / Bluetooth, no server

This document describes how local multiplayer between nearby devices can be built: PvP (1 vs 1, 2 vs 2) and coop (multi battles against the NPC, coop Top-Vier / Arenaleiter runs). The implementation happens in the phases described below, each one separately. Online play through a dedicated server is described in [multiplayer-server-concept.md](multiplayer-server-concept.md).

## Context
All battles today are single-player against the NPC. The goal is local multiplayer between nearby devices, without a server and without internet:
- **PvP:** 1 vs 1 (singles or doubles), and 2 vs 2 with four devices.
- **Coop:** two players fight an NPC together as a multi battle (random, custom, or a coop Top-Vier / Arenaleiter run).

It only exists in the native Capacitor apps (Android and iOS, mixed pairs included); the web build hides it.

**Where the code stands:**
- The battle runs in a headless `BattleEngine` (plain classes, no Angular DI, no DOM) in [core/battle/engine/](../src/app/core/battle/engine/). The battle page only sets it up and shows it.
- All rule randomness comes from a seeded per-battle `rng` in `BattleState`; animation code keeps `Math.random`.
- Log lines are i18n keys plus parameters (`LogLine`), so each device renders them in its own language.
- Everything the engine shows goes through the `BattlePresenter` port, and every side is driven by a `SideController`. Both are what multiplayer plugs into.
- `android/` and `ios/` don't exist yet (`npx cap add` is still to be run).

## Core decisions
1. **Host-authoritative.** One device (the host) runs the only battle engine. The others send **commands** and get back an ordered **event stream**, which they only render. No device-to-device desyncs, and clients never calculate damage.
2. **Prerequisite: separate the engine from the presentation.** A headless `BattleEngine` produces events; `BattlePage` only plays them back. The engine is plain TypeScript without Angular imports, so the same code can also run on a dedicated server ([multiplayer-server-concept.md](multiplayer-server-concept.md)). Single player then runs through exactly the same path (a local controller), and gets testable, without the DOM.
3. **One transport interface, several native back ends:**
   - LAN (same Wi-Fi or a phone hotspot) is the **cross-platform** path, including iOS ↔ Android.
   - Bluetooth / Wi-Fi Direct come from the OS frameworks: Google Nearby (Android ↔ Android) and MultipeerConnectivity (iOS ↔ iOS).
   - There is no shared offline P2P stack between iOS and Android. Mixed pairs without a router use one phone's **hotspot**, which is again the LAN path. Cross-platform BLE GATT is deliberately left out of v1: it needs peripheral mode, has a small MTU and is unreliable.

## Architecture

```
┌──────────── Host device ─────────────┐          ┌──── Client device ────┐
│ Lobby/Session ─ BattleEngine (rng)   │  events  │ Session ─ EventPlayer │
│      │            ▲ commands         │ ───────▶ │      │      ▼         │
│ Controllers: local | remote | npc    │ ◀─────── │ BattlePage (render +  │
│      │                               │ commands │  own-slot input)      │
│ Transport (LAN | Nearby | Multipeer) │          │ Transport             │
└──────────────────────────────────────┘          └───────────────────────┘
```

### A. `BattleEngine`: `src/app/core/battle/engine/`
- **State:** `BattleState`: parties, active slots, movesets of both sides, PP (`ppSides`: the player, and the other human in multiplayer), charge, choice locks, substitutes and all per-turn volatiles, the log line, phase and the seeded `rng`. Angular signals, so the page binds to them; the page's `BattleStateService` extends it with the menu.
- **Turn loop:** `BattleEngine.run()` sends both parties out and plays rounds until the battle is decided; `forfeit(side)` ends it for either side.
- **Ports:**
  - `BattlePresenter`: every animation, sound and pacing wait. `DomPresenter` (the page), `HeadlessPresenter` (tests), `BroadcastPresenter` (multiplayer) and `FanOutPresenter` (the host: its screen plus the broadcast).
  - `SideController`: what a side does. The engine asks with `CommandRequest`s (moves with PP and lock reason, targets, switches) and checks every answer (`isValidCommand`); an invalid answer falls back to the AI. `LocalController` (the battle menu), `NpcController` (AI), `RemoteController` (a guest device).
- Multi battles (one owner per position) are still open (phase 5).

### B. Events: how the guest sees the battle
- **The host is the only engine.** The `BroadcastPresenter` turns each presenter call into a `BattleEvent { seq, call, patch, swap? }` (`events.ts`): the call (moves by id, slots as `"p0"` … refs) plus the part of the `BattleView` (format, phase, outcome, log line, both parties, active slots, substitutes) that changed since the previous event (`ViewTracker`). Calls whose state change lands mid-animation (Substitute appears / fades) carry that change as `swap`.
- **The guest replays.** The `EventPlayer` applies each patch to the guest's own `BattleState`, then plays the call on the guest's `DomPresenter`, one event after another. So the guest's screen shows exactly what the host showed at that moment and never calculates anything.
- **Perspective.** The engine writes everything from the host's side (seat 0 = `player`). The guest mirrors it (`Perspective`): its party at the bottom, slots and sides swapped, the outcome flipped, and side-bound log lines told from its side ("Los, X!" ↔ "Y schickt X in den Kampf!", "Du hast aufgegeben." ↔ "Y hat aufgegeben." …). Species names are localized on the guest.
- **Requests.** The `RemoteController` sends each question as a `WireRequest` (`commands` with the options per position, `replacement`, `baton`) carrying `afterSeq`, the last event sent: the guest asks its player only once its screen has caught up (`answerRequest` drives the guest's `LocalController`, i.e. the normal battle menu). The answer (`commands`, `pick` or `forfeit`) goes back as a `command` message.
- **Device-local prompts.** Menu prompts ("Was wird X tun?", "Welches Ziel?", "Warte auf Y …") are shown over the log on one device only (`BattleStateService.setPrompt`) and never enter the battle log, so they are not broadcast.
- **A dedicated server** runs the same engine with a `BroadcastPresenter` alone ([multiplayer-server-concept.md](multiplayer-server-concept.md)).

### C. Session / lobby: `src/app/core/multiplayer/` (new)
- `SessionService` (host or client role), seats (owner index → side / position), ready state, mode config.
- **Host:**
  - validates incoming teams with the existing sanitizers (`sanitizeMon`, `knownItemId`), plus legality checks: learnset moves via `DexDataService.legalMoves`, ≤ 6 Pokémon, known items;
  - starts the engine; sends `events` and `request`s to the right owner; collects `command`s;
  - autosaves coop runs (the existing `TrainerRunService`, with one carry-over per player).
- **Client:** shows the lobby, sends its team, plays the events, answers requests.

### D. Transport: `MultiplayerTransport` + one Capacitor plugin `LocalMultiplayer`
```ts
interface MultiplayerTransport {
  advertise(session: SessionInfo): Promise<void>;          // host
  discover(): Observable<SessionInfo[]>;                    // client
  connect(sessionId: string): Promise<PeerId>;
  send(peer: PeerId | 'all', msg: Uint8Array): void;
  messages(): Observable<{ peer: PeerId; msg: Uint8Array }>;
  peerEvents(): Observable<{ peer: PeerId; state: 'connected' | 'lost' }>;
  close(): Promise<void>;
}
```
| Back end | Platform | How | Range / use |
|---|---|---|---|
| **LAN** (default, cross-platform) | Android + iOS, mixed | DNS-SD/Bonjour `_pbsim._tcp` for discovery; the host opens a TCP server; frames are a 4-byte length plus JSON. Android: `NsdManager` + `ServerSocket`. iOS: Network.framework `NWListener` / `NWBrowser`. | Same Wi-Fi **or a phone hotspot** (offline, mixed pairs) |
| **Nearby** | Android ↔ Android | Google Nearby Connections, `P2P_STAR` (host plus up to 3 clients); Bluetooth / BLE / Wi-Fi Direct picked automatically | Offline, no router |
| **Multipeer** | iOS ↔ iOS | `MCNearbyServiceAdvertiser` / `Browser`, `MCSession` (reliable) | Offline, no router |

- The plugin lives in `plugins/local-multiplayer/` (Kotlin + Swift) and is wired in through `npx cap sync`.
- The UI offers "Gleiches WLAN / Hotspot" (always) and "Bluetooth / Direkt" (only between devices with the same OS).
- **Dev / test without devices:**
  - `LoopbackTransport`, in memory, for unit and integration tests;
  - `BroadcastChannelTransport`, for two browser tabs during development (`ng serve`). The feature stays hidden in production web builds.
- **Permissions:**
  - Android: `NEARBY_WIFI_DEVICES` (13+), `BLUETOOTH_SCAN` / `ADVERTISE` / `CONNECT` (12+), `ACCESS_FINE_LOCATION` (≤ 12), `CHANGE_WIFI_MULTICAST_STATE`, `INTERNET`.
  - iOS: `NSLocalNetworkUsageDescription`, `NSBonjourServices: ["_pbsim._tcp"]`, `NSBluetoothAlwaysUsageDescription`.
  - Each permission is requested with German explanatory text when the user enters the multiplayer screen.

### E. Protocol (JSON, versioned, `protocol: 1`)
| Phase | Host → client | Client → host |
|---|---|---|
| Handshake | `welcome { sessionId, seat }` / `reject { reason }` | `hello { protocol, appVersion, name, avatarId }` |
| Lobby | `lobby { mode, format, seats[{ name, avatar, teamPreview, ready }] }`, `teamRejected { reason }`, `start { config }` | `setTeam { team: TeamPokemon[] }`, `ready { on }` |
| Battle | `events { fromSeq, events[] }`, `request { request: WireRequest }`, `snapshot { seq, view }` (not used yet) | `command { requestId, answer }`, `ack { seq }` (not used yet) |
| Run (coop) | `runState { run, carry }` | — |
| Always | `ping` / `pong` every 2 s | `pong` |

- **Reliability:**
  - Events carry sequence numbers; the guest drops repeats and plays them in order.
  - Answers carry their `requestId`; stale ones are ignored.
  - Planned: after a reconnect the host sends a `snapshot` (the full `BattleView`) plus the missing events; resend when no `ack` arrives after 5 s.
- **Disconnects:** 30 s grace period. After that, in PvP the absent guest loses; when the host is gone the guest's battle ends without a result. Leaving the battle page closes the session. Planned for coop: an NPC (`npc-ai`) takes over that player's slot.
- **Turn timer:** optional (off by default; 60 s when on). When time runs out, the move is chosen automatically by the NPC AI.

## Modes
| Mode | Devices | Battle | Teams |
|---|---|---|---|
| PvP 1 vs 1 | 2 | singles or doubles (existing format) | Each player's active team, up to 6 |
| PvP 2 vs 2 | 4 | doubles; each player owns one slot (a multi battle) | Each player brings 3 (the games' multi-battle rule) |
| Coop vs NPC | 2 | multi battle: players on positions 0 / 1, against an NPC pair | 3 each; NPC: random roll or custom config |
| Coop run | 2 | Top-Vier / Arenaleiter as multi battles | 3 each; one carry-over per player; progress saved on the host |

- **Engine extension for multi battles:** a side has `parties[owner]`, and each position is bound to an owner. Replacements only come from the owner's own party, and only the owner chooses targets for its slot. Doubles targeting, spread, Helping Hand, redirection and Protect are reused unchanged.
- Coop runs in Top-Vier / Arenaleiter mode use `TrainerRunService` with a `players` field. The NPC side uses its authored team in doubles format (the existing doubles path).

## UI
- New page `/multiplayer`, linked from the hub with a "Mehrspieler" button that is only shown when `Capacitor.isNativePlatform()` is true (and in dev builds):
  1. **Host / join:** "Spiel erstellen" / "Spiel beitreten", plus a transport choice (WLAN/Hotspot, Bluetooth).
  2. **Lobby:** a seat list showing name, trainer avatar, team preview (sprites, item icons, Pokémon count) and ready state. The host chooses the mode, format and NPC options.
  3. **Battle:** when the host starts, both devices open the normal battle page, which takes the battle from the session (`BattleLink`, events and requests are buffered from the start). "Warte auf …" while the other device decides; no "Nochmal". The result screen leads back to mode selection. Planned: connection dot, "Revanche" (PvP), "Weiter" (coop run).

## Implementation phases (each one ships separately and is tested)
1. **Engine extraction** (no network) — done, except the Playwright suite:
   - `BattleEngine`, `EventPlayer`, controllers, injected `rng`.
   - Single player has to play exactly as before: all existing specs pass, and the flows singles, doubles, items, Top-Vier, Arenaleiter and tournament are played through. There is no Playwright suite in the repo yet; adding one for these flows is part of this phase, so it can guard the later phases too.
   - New engine specs with a seeded `rng`, run headless.
2. **Session + protocol + dev transports** — done: `SessionService`, codec and validation, `LoopbackTransport`, `BroadcastChannelTransport`. PvP 1 vs 1 works between two browser tabs (dev only).
3. **`LocalMultiplayer` plugin, LAN back end** (Android + iOS): `npx cap add android` / `ios`, permissions, DNS-SD and TCP. First real-device PvP, including Android ↔ iOS.
4. **Nearby (Android) and Multipeer (iOS)** back ends.
5. **Coop:** multi-battle engine extension (`parties[owner]`), coop vs NPC, coop runs.
6. **PvP 2 vs 2** with four devices (Nearby `P2P_STAR`, Multipeer, LAN with 3 clients).

## Risks / open points
- **Mixed Android ↔ iOS without a router** only works over a hotspot. That's documented, and the UI explains it ("Ein Gerät startet einen Hotspot …").
- **iOS local network permission:** the system prompts on first discovery. If the user denies it, LAN discovery stops working. The UI detects this and links to Settings.
- **Cheating:** the host is trusted, which is fine for local play between friends. Clients are validated (teams, commands).
- **Version mismatch:** `protocol` / `appVersion` in `hello`; a rejection shows "Bitte beide Apps aktualisieren".

## Verification
- **Unit:**
  - Engine specs with a seeded `rng`: the same seed and commands produce the same event stream.
  - Command validation (choice lock, PP, bad targets), multi-battle ownership, protocol codec and frame splitting / joining.
- **Integration:**
  - `LoopbackTransport` with a host and two clients in one test: a full PvP battle, a coop battle where the NPC takes over a disconnected player, reconnecting with a snapshot plus the missing events.
- **Dev E2E:** Playwright with two browser contexts over BroadcastChannel: lobby → battle → result, with both views showing the same HP and log.
- **Device matrix** (manual, phases 3–6):
  - Android ↔ Android: WLAN and Bluetooth;
  - iOS ↔ iOS: WLAN and Multipeer;
  - Android ↔ iOS: WLAN and hotspot;
  - 4 devices, 2 vs 2;
  - Wi-Fi drop mid-battle (grace period and reconnect).
- **Regression:** after phase 1, all specs (currently 223 cases, including the host → guest replay in `multiplayer.spec.ts`) and the planned Playwright flows still pass.
