# Technical concept: local multiplayer (PvP + coop)

**Status:** phases 1, 2 and 5 landed, plus minigames as a lobby mode (docs/minigames-concept.md, section 7): the headless engine (`core/battle/engine/`), session + protocol + dev transports (`core/multiplayer/`), PvP 1 vs 1 (singles or doubles) and coop (vs a random NPC, or a coop run through a region's Top-Vier / gym leaders) between two browser tabs over `BroadcastChannelTransport` (dev builds). Also landed: the small in-battle fixes (shared background, host forfeit while waiting, connection banner, instant `leave` detection, rematch, turn timer, reconnect catch-up with snapshot, guest intro playback) and the Playwright E2E suite. Phase 3 is half done: the LAN back ends for Android (`LocalMultiplayer` plugin + `LanTransport`) and Electron (`plugins/local-multiplayer/`) work; Electron ↔ Android was tested on real devices. The iOS LAN back end is written ([ios-multiplayer-concept.md](ios-multiplayer-concept.md)) but not yet built or tested on devices. Phase 6 (PvP 2 vs 2) landed: four seats (host + three guests), `TeamSeats` (`core/multiplayer/team-seats.ts`) splits both sides by position with one `RemoteController` per guest seat, a player who is gone for good is replaced by the AI, a team without players is out, and a forfeit ends the battle for the whole team (`battle.log.forfeitBy`). Open: the device tests (phase 3), Nearby / Multipeer (4) · **Scope:** native apps only (Android / iOS via Capacitor) · **Connection:** Wi-Fi / hotspot / Bluetooth, no server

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
- `android/` and `ios/` exist and both carry the `LocalMultiplayer` LAN plugin (iOS: `ios/App/App/Multiplayer/`, Swift over Network.framework).

## Handover: what is implemented, what is open (status 2026-12-03)

Read this section before working on multiplayer. The rest of the document is the overall concept; this section says where the code stands and lists the open work as self-contained tasks. Project rules live in [CLAUDE.md](../CLAUDE.md): German UI, English code and docs, OOP with small files, at most 1000 lines per file.

### Implemented
| Area | Files | What works |
|---|---|---|
| Headless engine | `src/app/core/battle/engine/` (`battle-engine`, `battle-state`, `resolver/`, `controller`, `presenter`, `npc-controller`, `rng`) | The whole battle runs without Angular DI or DOM. Seeded rng, PP per side (`ppSides`, `ppKey`), `forfeit(side)`. Commands are validated (`isValidCommand`); an invalid command falls back to the AI. |
| Log lines | `src/app/core/battle/log-line.ts`, `core/services/log-text.service.ts` | Log lines are i18n keys plus params, rendered in each viewer's language. |
| Wire contract | `engine/events.ts` | `BattleEvent { seq, call, patch, swap? }`, `BattleView` / `ViewPatch`, `WireRequest` / `WireAnswer`, `EngineConfig`, `SeatAssignment`. |
| Host side | `engine/broadcast-presenter.ts`, `engine/battle-view.ts`, `engine/remote-controller.ts` | `BroadcastPresenter` sends every presenter call as an event with a view diff (`ViewTracker`); `FanOutPresenter` = host screen + broadcast; `RemoteController` asks the guest and translates its answers. |
| Guest side | `engine/event-player.ts`, `engine/perspective.ts`, `answerRequest` in `remote-controller.ts` | `EventPlayer` replays the events on the guest's `DomPresenter`. `Perspective` mirrors sides, slots, outcome and side-bound log lines (`MIRRORED_LINES`). Guest species names are localized. A request waits for `afterSeq` before the menu opens. |
| Session / protocol | `src/app/core/multiplayer/` (`protocol`, `session`, `session.service`, `battle-link`, `team-validation`, `framing`, transports) | Lobby, team validation, ready / start, keepalive with a 30 s grace period. Battle relay: `events`, `request`, `command { requestId, answer }`. `BattleLink` buffers the guest's events and requests from `start` on. |
| Battle page | `src/app/pages/battle/services/battle-flow.service.ts`, `battle-setup.service.ts`, `local-controller.service.ts`, `battle-state.service.ts`, `battle.page.*` | Three modes: single player, multiplayer host (engine + FanOut + RemoteController) and multiplayer guest (EventPlayer, no engine). Parties, format and seed come from `EngineConfig` (`setMultiplayerParties`). The fight menu reads moves, PP and locks from the open `CommandRequest`. Menu prompts are device-local (`setPrompt`), never battle log lines. Result screen: no rematch; the guest forfeits through its answer. Host: a lost guest loses. Guest: a lost host ends the battle without a result. |
| Lobby page | `src/app/pages/multiplayer/` | Host / join / ready / start; both devices then navigate to `/battle`. Shown in dev builds and native apps (`SessionService.available()`). |
| Transports | `broadcast-channel-transport.ts`, `loopback-transport.ts`, `lan-transport.ts`, `local-multiplayer.plugin.ts` | Two browser tabs (`ng serve`), in-memory tests, and LAN on Android: `LanTransport` sends `SessionInfo` as DNS-SD TXT records and frames each message (`framing.ts`); the native `LocalMultiplayer` plugin (`android/app/src/main/java/com/pkm/battlesim/multiplayer/`: `LanHost` TCP server, `LanPeer` per connection, `LanAdvertiser` / `LanDiscovery` over `NsdManager`, a multicast lock) only moves base64 bytes. Electron has the same plugin API in `plugins/local-multiplayer/` (a local npm package that `@capawesome/capacitor-electron` finds through `capacitor.electron` in its `package.json`): `LanHost` over `net.Server`, `LanPeer` per socket, DNS-SD over `bonjour-service`; it runs in the main process, so desktop ↔ Android works unchanged. iOS has the same plugin API in Swift (`ios/App/App/Multiplayer/`: `LanHost` over `NWListener`, `LanPeer` per `NWConnection`, `LanDiscovery` over `NWBrowser`; found hosts carry a `bonjour:<name>` token resolved at connect time; registered by `MainViewController`; see [ios-multiplayer-concept.md](ios-multiplayer-concept.md)). `SessionService.ensureTransport()` picks `LanTransport` on Android, iOS and Electron. Covered by a spec with a fake plugin that splits every write into 3-byte chunks, and tested on real devices (Electron ↔ Android). |
| Coop (phase 5) | `engine/split-controller.ts`, `BattleState.owners` / `bench(side, pos)`, `multiplayer/coop-run.ts`, `EngineConfig.npc` / `run`, `battle-setup` (`setCoopParties`), `battle-flow` | Multi battles: both players stand on the engine's `player` side (seat 0 → position 0, seat 1 → position 1), each with their own party (`owners[side][partyIdx]` = owning position; leads, switches, replacements, drag-outs and Baton Pass only use the owner's bench, and a position stays empty once its owner is out). The `SplitController` asks each position's controller (host menu / guest `RemoteController` / AI) in parallel. The guest is not mirrored; only trainer-bound lines (a forfeit) are told from its seat (`Perspective` partner lines). Each player brings their first 3 (`MULTI_TEAM_SIZE`). **Coop vs NPC:** the host rolls one NPC trainer (team = both players' count) and sends it in `EngineConfig.npc`; a rematch keeps it. **Coop run:** `CoopRun` on the host walks a region's authored trainers (Top-Vier, gym leaders or Masters 8) as doubles; HP heals, status / PP of the shared party carry over (`EngineConfig.run.carry`), one loss ends the run; "Weiter" uses the rematch vote and `HostSession.nextStart` starts the next trainer. A forfeit by either player loses for both; a lost guest is replaced by the AI (`RemoteController.abandon`, `SplitController.replace`). |
| Minigames (mode `minigame`) | `multiplayer/minigame-link.ts`, `multiplayer/minigame-start.ts`, `minigames/remote-seat.ts`, `minigames/minigame-event-player.ts`, `minigame-play.page.*` | A minigame round between the two devices (docs/minigames-concept.md, section 7): the lobby mode needs no teams — the host picks game + NPC difficulty, both seats pick their species (`mgPick`, shown in the seat list). `mgStart` carries game, seed and lanes; the host simulates and streams one `mgFrame` (events + the guest's full view) per step via `BroadcastMinigameSink`, the guest renders with `MinigameEventPlayer` and taps through `mgInput` → `RemoteSeat`. Rematch via the rematch vote (fresh seed, same picks); a lost guest's lane is taken over by an NPC (`MinigameSession.replaceSeat`), a lost host ends the guest's round. |
| Specs | `engine/battle-engine.spec.ts`, `engine/multiplayer.spec.ts`, `engine/coop.spec.ts`, `multiplayer/*.spec.ts` | Headless engine (switching, PP, locks, replay by seed), host → guest replay with JSON round-trips (singles, doubles target mirroring, guest forfeit), perspective, protocol codec, session relay, coop ownership / split controller / coop replay / AI takeover, coop run progression and "Weiter", minigame round over loopback (frames, guest taps, takeover, rematch). |
| E2E | `e2e/` (`playwright.config.ts`, `npm run e2e`) | Playwright against `ng serve` with the system Chromium: single player (random battle with one turn, Top-Vier in doubles, Arenaleiter, tournament), PvP in two tabs of one browser context over BroadcastChannel (lobby → battle → HP bars in sync, mirrored → host or guest forfeits → both result screens), coop (both command their own position, field in sync unmirrored, forfeit → both lose) and a coop run (first gym leader, a loss ends the run). |

**What works today:** PvP 1 vs 1 (singles or doubles), coop vs NPC, coop runs and minigames, between two browser tabs on `ng serve`. Open `/multiplayer` in two tabs, pick the mode and host in one, join and press ready in the other, then start.

### Rules for changes (to keep host and guest in sync)
- **The wire is always seen from the host engine** (seat 0 = `player`). Only the guest mirrors, through `Perspective`. Never write guest-side slots or sides onto the wire.
- **A new `BattlePresenter` method** needs four changes: a `PresenterCall` variant in `events.ts`, `BroadcastPresenter`, `FanOutPresenter`, and the `EventPlayer` switch. Callbacks that change state mid-animation follow the `substitute` pattern (`open()` → `swap`).
- **New state the battle screen shows** goes into `BattleView` (`events.ts`), `viewOf` / `applyView` (`battle-view.ts`) and, if it depends on a side, `Perspective.view`. Otherwise the guest never sees it.
- **A new log key that depends on a side** ("du" / "Gegner", whose team) needs a mirrored entry in `MIRRORED_LINES` (`perspective.ts`).
- **Menu or UI text** goes through `BattleStateService.setPrompt`, never `state.log`: `log` is broadcast.
- **Rule code uses `state.rng`**, never `Math.random`.
- **Coop:** a question about one position goes to that position's owner (`SplitController`); reserves for a position come from `state.bench(side, pos)`, never `bench(side)` alone. A request's `afterSeq` comes from `BroadcastPresenter.settledSeq()`, so the guest's screen holds every change before it decides.
- **Verify** with `npx tsc -p tsconfig.app.json --noEmit`, `CHROME_BIN=/usr/bin/chromium npx ng test --watch=false --browsers=ChromeHeadless`, `npx ng build --configuration development` and `npm run e2e`. Engine specs build plain classes, without TestBed.

### Open points
The small in-battle fixes from the last round landed (2026-12-03): the host picks the battle background and sends it in `EngineConfig.background`; the host can forfeit while waiting for the guest (`RemoteController.waiting`); the battle page shows a "Verbindung verloren – warte …" banner from `SessionService.connected`; a clean close sends a `leave` message so the other side ends at once instead of after the 30 s grace period; the result screen has "Revanche" (both seats confirm via `rematch`, the host calls `HostSession.restart()` with a fresh seed and the battle page replays in place); an optional 60 s turn timer (lobby toggle, `EngineConfig.turnSeconds`; on timeout the host's `RemoteController` resolves with an unusable answer so the engine's AI picks, the guest counts down in the menu); a reconnecting guest (`onHello` reattach) gets a `snapshot` (full `BattleView` from `viewOf`) plus the buffered events and the open request is resent (`EventPlayer.reset`, covered by a LoopbackTransport spec); the guest starts event playback during the VS intro. The Playwright suite landed too (2026-12-03); it found that a guest forfeit given before the host's request arrived was dropped, so the guest now remembers it (`BattleFlowService.forfeitPending`) and answers the next request with it. Phase 5 (coop) landed the same day; its E2E runs found a Stone Edge animation that always threw (keyframe offsets out of order, now fixed; `MoveAnimationService.playMove` now logs and skips a broken animation instead of stalling the battle), end-of-turn changes that reached the guest only after its next question (`settledSeq`), and a rematch flag that never reset after the first rematch. Remaining, roughly ordered:

1. **Phase 3: native LAN plugin** (section D). Electron is written and tested in-process (`npm run test:electron-plugins`: two instances over real mDNS + TCP); Electron ↔ Android works on real devices (same Wi-Fi). Note: Windows asks for firewall access on the first host start. Android is written (plugin in `android/…/multiplayer/`, `LanTransport`, permissions `CHANGE_WIFI_MULTICAST_STATE` / `ACCESS_WIFI_STATE`, which need no runtime prompt). Left: test Android ↔ Android on real devices (same Wi-Fi and hotspot); build the iOS plugin in Xcode, add its XCTest target and test iOS ↔ iOS / Android / Electron on devices ([ios-multiplayer-concept.md](ios-multiplayer-concept.md), section 6).
2. **Phase 4: Nearby (Android) / Multipeer (iOS)** back ends behind the same transport interface, plus a transport choice in the lobby UI.
3. **Coop follow-ups** (optional): a coop run lives only as long as the session (no save / resume on the host, since resuming needs the same partner and teams); the NPC side is one trainer (no NPC pair with two names on the intro); the partner's send-out lines read "Los, X!" on both screens.
4. **Phase 6: PvP 2 vs 2** with four devices: seats 0–3 (`assignmentFor` already maps them), `owners` on both sides and a `SplitController` per side (from phase 5), one `RemoteController` per remote seat, `HostSession.sendRequest` per seat, and up to three guests replaying events (seats on the `opponent` side mirrored, with partner lines).
5. **Server readiness** ([multiplayer-server-concept.md](multiplayer-server-concept.md)). Today the guest receives the full opposing party, held items included, which is fine for local play. A server would filter `BattleView` per viewer (unrevealed items, the bench).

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
- Multi battles: `BattleState.owners` binds each party member to a position's trainer; the `SplitController` routes each position's questions to its owner (phase 5).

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

- The plugin lives in the app projects (Android: Java classes in `android/app/src/main/java/com/pkm/battlesim/multiplayer/`, registered in `MainActivity`; iOS: Swift classes in `ios/App/App/Multiplayer/`, registered in `MainViewController`), with its JS API in `core/multiplayer/local-multiplayer.plugin.ts`. It only moves bytes; framing and the protocol stay in JS.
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
| Battle | `events { fromSeq, events[] }`, `request { request: WireRequest }`, `snapshot { seq, view }` (on reconnect), `leave` (on close) | `command { requestId, answer }`, `ack { seq }`, `rematch { on }`, `leave` |
| Run (coop) | the run's leg travels in `start { config.run }` (index, total, carry); `runState` stays unused | — |
| Minigame | `mgStart { config }` (game, seed, difficulty, lanes), `mgFrame { step, events, view }` per step, `mgEnd { results }` | `mgPick { species }` (lobby pick), `mgInput { inputs[] }` (button presses) |
| Always | `ping` / `pong` every 2 s | `pong` |

- **Reliability:**
  - Events carry sequence numbers; the guest drops repeats and plays them in order.
  - Answers carry their `requestId`; stale ones are ignored.
  - On reconnect (`hello` from a known, disconnected seat) the host sends a `snapshot` (the full `BattleView` via `viewOf`) plus the events since the guest's last `ack`, then resends the open request; the guest's `EventPlayer.reset` replays only the newer events.
- **Auto-reconnect:** a dropped transport connection only *interrupts* (`SessionPeerEvent` state `interrupted`; the banner shows, the battle goes on). The guest's `ClientSession` connects again every 2 s and says `hello` with its `clientId` (random per session), so the host gives it its seat back even before it noticed the drop (half-open TCP); then the snapshot catch-up runs and the host resends the open request. The guest answers a resent request it already answered with the same answer and ignores one still in its menu (`BattleFlowService.lastRequest`). `LanTransport` falls back to the last joined address while DNS-SD has not found the host again. Only the end of the grace period or a `leave` makes it `lost`.
- **Disconnects:** 30 s grace period. After that, in PvP the absent guest loses; in coop the AI takes over the guest's position; when the host is gone the guest's battle ends without a result. A clean close sends `leave`, so the other side reacts at once; the battle page shows "Verbindung verloren – warte …" during the grace period.
- **Turn timer:** optional lobby setting (off by default; 60 s when on, sent as `EngineConfig.turnSeconds`). When time runs out the engine's AI picks: the host's `RemoteController` resolves the pending request with an unusable answer; the guest counts down in the menu.

## Zuschauer (spectators)

A spectator is a **peer without a seat** (`core/multiplayer/`, protocol v6). The join list shows a "Zuschauen" button for every spectatable session (`SessionInfo.spectatable`: PvP 1 vs 1, coop, coop run), enabled even when all seats are taken and while a battle runs. Up to `MAX_SPECTATORS = 8` spectators per session.

- **Host roster.** The host keeps spectators in a `SpectatorRoster` (`spectator-roster.ts`): `add` / `reattach` / `remove` / `list`. A hello with `role: 'spectator'` never takes a seat; a reconnect with the same `clientId` reattaches, a drop removes the entry at once and re-broadcasts the lobby. The lobby message carries `spectators` (name, avatar, connected), shown in a "Zuschauer" section; a spectator's own lobby is read-only ("Du schaust zu", no team picker, no ready toggle).
- **Routing.** Spectators receive the `events`, `start` and `snapshot` traffic of the `'main'` battle (first start, rematch, next coop-run fight) plus the broadcasts that already go to every peer (`lobby`, `ping`, `toLobby`, `runState`). They are never sent a `request`, and a `command` / `ready` / `setTeam` / `rematch` / `toLobby` from a peer without a seat changes nothing. `BattleLink.lost$` on the host is filtered to peers whose seat is in the battle's `config.seats`, so a spectator dropping mid-battle neither forfeits nor replaces a player.
- **Protocol v6.** `hello.role` (`'player'` | `'spectator'`), `welcome { seat: -1, spectator: true }`, `LobbyMessage.spectators` and the client `resync` message (the host answers with a fresh snapshot). Version 5 peers are rejected by the version check as usual.
- **Mid-battle join.** `joinRunningBattle` sends the running `'main'` battle's `start` config, then `HostBattle.watch(peer)`: only the snapshot at the current `seq`, no event replay — later events arrive live. The start is needed because links are only built from `start$`; `BattleLink.snapshots$` buffers the latest snapshot so a still-loading battle page does not miss it.
- **Side switch.** The spectator watches the host seat's side by default (`BattleLink.watchSide`; `me` / `other` resolve relative to it). "Seite wechseln" (`SpectatorFlow`, `pages/battle/services/spectator-flow.ts`) flips `watchSide`, retires the old `EventPlayer` (retiring view and presenter wrappers, so it stops writing into the shared state), builds a new `SpectatorPerspective` plus `EventPlayer` and calls `link.resync()`; the next snapshot resets the new player, which skips every event with `seq ≤ snapshot.seq`. `SpectatorPerspective` (`core/battle/engine/`) mirrors like a player of the watched seat but retells the watched side's own lines in third person ("Los, X!" → "Y schickt X in den Kampf!", "Du hast aufgegeben." → "X hat aufgegeben."), and the result screen shows "X hat gewonnen!" instead of win / loss. The battle page shows a spectator bar ("Zuschauer · X vs Y", "Seite wechseln", "Verlassen") instead of the move menu; there is no rematch vote, only "Warten auf Revanche…".
- **Limits.** Tournaments and minigames cannot be watched ("Zuschauen ist in diesem Modus nicht möglich."), a full roster is rejected ("Keine Zuschauerplätze mehr frei."). Switching sides is disabled in coop: the NPC side holds no seat. `SessionInfo.spectators` in the join list is the count at advertise time — the TXT record (`sp` / `sc` in `lan-transport.ts`) has no update path while the session runs, so it is normally 0; the live list is in the lobby. The iOS LAN back end passes the TXT map through unchanged but is not built or device-tested yet (see phase 3).

## Modes
| Mode | Devices | Battle | Teams |
|---|---|---|---|
| PvP 1 vs 1 | 2 | singles or doubles (existing format) | Each player's active team, up to 6 |
| PvP 2 vs 2 | 4 | doubles; each player owns one slot (a multi battle) | Each player brings 3 (the games' multi-battle rule) |
| Coop vs NPC | 2 | multi battle: players on positions 0 / 1, against one NPC trainer (doubles) | 3 each; NPC: random roll (as many as both players bring) |
| Coop run | 2 | Top-Vier / Arenaleiter / Masters 8 as multi battles | 3 each; status / PP of the shared party carry over; progress kept on the host for the session |
| Tournament | up to 16 (one per bracket slot) | knockout bracket with NPCs in the free slots; NPC matches local on each device, human-vs-human matches (any round) as PvP — host involved on the host's page, two guests headless on the host | Each player's lobby team, up to 6; see [tournament-concept.md](tournament-concept.md), parts B/C |

- **Engine extension for multi battles:** a side has `parties[owner]`, and each position is bound to an owner. Replacements only come from the owner's own party, and only the owner chooses targets for its slot. Doubles targeting, spread, Helping Hand, redirection and Protect are reused unchanged.
- Coop runs use their own `CoopRun` on the host (not the single-player `TrainerRunService`, whose run is saved per device). The NPC side uses its authored team in doubles format (the existing doubles path), on the challenge's scene and music.

## UI
- New page `/multiplayer`, linked from the hub with a "Mehrspieler" button that is only shown when `Capacitor.isNativePlatform()` is true (and in dev builds):
  1. **Host / join:** "Spiel erstellen" / "Spiel beitreten", plus a transport choice (WLAN/Hotspot, Bluetooth).
  2. **Lobby:** a seat list showing name, trainer avatar, team preview (sprites, item icons, Pokémon count) and ready state. The host chooses the mode, format and NPC options.
  3. **Battle:** when the host starts, both devices open the normal battle page, which takes the battle from the session (`BattleLink`, events and requests are buffered from the start). "Warte auf …" while the other device decides; the host may still forfeit then. The result screen offers "Revanche" (both seats confirm, the host restarts with a fresh seed) and leads back to mode selection. A connection banner shows while the peer is within the grace period. Planned: "Weiter" (coop run).

### Nicknames (planned, not implemented)
Today every device sends the label of its trainer avatar as `name` in its `hello` (`SessionService.playerName()` → `trainerLabel(settings.trainerAvatar())`, e.g. "Rot"). Two players with the same avatar look the same in the seat list, the VS intro and the battle log. Every player can therefore set a **nickname** that is shown instead of the avatar label. The avatar stays and keeps choosing the trainer picture.

- **Length: 3–16 characters** (after trimming), the common range for gamer tags and online IDs (e.g. PlayStation Online ID 3–16). Allowed: letters including umlauts and other accented letters, digits, single spaces, `-`, `_` and `.`; no control characters, no leading / trailing space, no runs of spaces. Compared without case for uniqueness.
- **One rule, one class:** `PlayerName` (`core/multiplayer/player-name.ts`, Angular-free) with `normalize(raw)`, `validate(name)` (returns a German error string or null) and `fallback(avatarId)`. Host and guest, native and web, all use it.
- **Where it is set:** a "Nickname" field in the settings page (stored in `SettingsService`, localStorage key `pbsim.nickname`) and the same field at the top of the multiplayer page, so it can be set right before hosting or joining. The field shows the avatar label as placeholder.
- **Native players: optional.** Without a nickname the device sends `PlayerName.fallback(avatarId)` = today's avatar label, so nothing changes for players who never set one.
- **Web guests (Safari): required**, see [local-webserver-concept.md](local-webserver-concept.md), section 5.4: they have no avatar chosen on that device, and several iPhones would all start with the same default.
- **Host-side check:** `HostSession.onHello` normalizes and validates `name`. An invalid name is rejected ("Bitte einen gültigen Nickname eingeben."). A **duplicate** is handled by origin: a nickname the player typed is rejected ("Dieser Nickname ist schon vergeben."), so they pick another; a fallback name (avatar label) gets a number appended by the host ("Rot 2") so native players without a nickname never get turned away. The guest adds a flag `nickname: boolean` to its `hello` to tell the two apart (optional field, so older builds still parse; `appVersion` must match anyway). A reconnect with the same `clientId` keeps its seat and name and is never a collision. The host's own seat follows the same rules.
- **Where it shows:** lobby seat list, tournament hub and bracket, VS intro, battle log lines with the trainer name, result screen. Everything already reads `LobbySeat.name` / the trainer name in `EngineConfig`, so only the source of the name changes.
- **Tests:** `PlayerName` (bounds 2/3 and 16/17 characters, umlauts, control characters, spaces), `HostSession` (rejects an invalid name, rejects a typed duplicate, numbers a fallback duplicate, keeps the name on reconnect), `protocol.spec` (`hello` with and without `nickname`), and an E2E run with two tabs and different nicknames.

## Implementation phases (each one ships separately and is tested)
1. **Engine extraction** (no network) — done, including the Playwright suite:
   - `BattleEngine`, `EventPlayer`, controllers, injected `rng`.
   - Single player has to play exactly as before: all existing specs pass, and the flows singles, doubles, items, Top-Vier, Arenaleiter and tournament are played through. The Playwright suite in `e2e/` covers these flows, so it guards the later phases too.
   - New engine specs with a seeded `rng`, run headless.
2. **Session + protocol + dev transports** — done: `SessionService`, codec and validation, `LoopbackTransport`, `BroadcastChannelTransport`. PvP 1 vs 1 works between two browser tabs (dev only).
3. **`LocalMultiplayer` plugin, LAN back end** (Android + iOS): `npx cap add android` / `ios`, permissions, DNS-SD and TCP. First real-device PvP, including Android ↔ iOS.
4. **Nearby (Android) and Multipeer (iOS)** back ends.
5. **Coop** — done: multi-battle engine extension (`owners`, `SplitController`), coop vs NPC, coop runs.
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
- **Dev E2E:** Playwright with two pages of one browser context over BroadcastChannel (separate contexts don't share it): lobby → battle → result, with both views showing the same HP (mirrored; side-bound log lines differ on purpose).
- **Device matrix** (manual, phases 3–6):
  - Android ↔ Android: WLAN and Bluetooth;
  - iOS ↔ iOS: WLAN and Multipeer;
  - Android ↔ iOS: WLAN and hotspot;
  - 4 devices, 2 vs 2;
  - Wi-Fi drop mid-battle (grace period and reconnect).
- **Regression:** after phase 1, all specs (currently 244 cases, including the host → guest replay in `multiplayer.spec.ts`) and the Playwright flows (`npm run e2e`) still pass.
