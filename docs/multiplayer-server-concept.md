# Technical concept: online multiplayer with a dedicated server

**Status:** concept; not implemented yet · **Scope:** native apps and the web build · **Connection:** internet, WebSocket (`wss://`) to one dedicated server · **Builds on:** [multiplayer-concept.md](multiplayer-concept.md) (local multiplayer, implemented)

This document describes how the modes from the local multiplayer concept (PvP 1 vs 1, 2 vs 2, coop vs NPC, coop runs, tournament) can be played over the internet through a dedicated server, and how much work that server is.

## Context

The local implementation is host-authoritative: one device runs the only `BattleEngine`, the others send commands and render the event stream. A dedicated server fits that design directly: **the server is a headless host.** It takes the host role from the local concept, and every device becomes a client.

What a server adds over local play:

- Play over the internet, not only between nearby devices.
- The web build can take part (WebSocket works in every browser); no native plugin, no OS permissions, no Android ↔ iOS hotspot workaround. Today the lobby is hidden in the web build (`SessionService.available()`), so online would be the only multiplayer path there.
- No device is trusted: the server validates teams and commands and runs the randomness, so nobody can cheat by modifying their app.
- If one player drops out, the battle keeps running on the server; there is no "host left, battle gone" case.

What it costs:

- A server that has to be hosted, kept up to date and paid for.
- Server and app versions have to match (protocol version check, see below).
- Legal / privacy: the server processes IP addresses and player names, so the privacy notes need an update (GDPR).

## Current state of the code (explored 2026-12, relevant for the server)

Local multiplayer is implemented, and the pieces the server needs already exist:

- **Headless engine exists.** `src/app/core/battle/engine/` (~4,300 lines): `BattleEngine` takes an injected `BattlePresenter` and emits `BattleEvent { seq, call, patch }` (`events.ts`); `BroadcastPresenter` / `FanOutPresenter` turn presenter calls into events plus a view diff, `RemoteController` asks remote seats, `EventPlayer` replays events on a guest, `Perspective` mirrors the guest's view. Commands are validated against the engine's open request (`isValidCommand` in `controller.ts`; an invalid command falls back to the AI).
- **Seeded RNG exists.** `engine/rng.ts`: mulberry32 via `seededRng(seed)`, `randomSeed()` for new battles. Rule code uses `state.rng`, never `Math.random` (animations excepted — they never affect the outcome).
- **Session host logic exists.** `src/app/core/multiplayer/session.ts` (973 lines): `HostSession` / `ClientSession` — lobby seats, `validateTeam` (`team-validation.ts`, `sanitizeMon`, ≤ 6 Pokémon via `MAX_TEAM_SIZE`), ready/start, `request` / `command { requestId, answer }` relay, `ack`, keepalive with a 30 s grace period (`DEFAULT_GRACE_MS`), reconnect by `clientId` with a full `snapshot` (rebuilt `BattleView`) plus buffered events, rematch, optional turn timer, coop (`SplitController`, NPC takeover via `RemoteController.abandon`) and tournament brackets.
- **Protocol exists.** `multiplayer/protocol.ts`: versioned JSON envelopes (`v`, `t`), currently `PROTOCOL_VERSION = 4`, with `encodeMessage` / `decodeMessage`; the LAN back end frames messages as 4-byte big-endian length + payload (`framing.ts`).
- **Transport interface exists.** `multiplayer/transport.ts`: `MultiplayerTransport` (`advertise` / `discover` / `connect` / `send` / `messages` / `peerEvents` / `close`). Implementations today: `LanTransport` (DNS-SD + TCP through the native `LocalMultiplayer` plugin on Android, iOS and Electron), `BroadcastChannelTransport` (two browser tabs) and `LoopbackTransport` (tests). `TransportKind` is `'lan'` only. **There is no WebSocket transport and no `server/` directory yet.**
- **Angular coupling is nearly gone.** The engine folder is plain classes except `engine/battle-state.ts`, which uses Angular `signal`s for the battle page bindings (the only `@angular` import in the engine). The Angular wrapper around the session is `multiplayer/session.service.ts` (663 lines, `@Injectable`, signals); the logic itself in `session.ts` is framework-free. `Math.random` remains in `session.ts` for client ids only — never for battle outcomes.
- **Battle page services** (`src/app/pages/battle/services/`: `battle-flow.service.ts`, `battle-setup.service.ts`, `battle-state.service.ts`, …) orchestrate engine + DOM presenter and are not needed on the server.
- `@pkmn/sim` (^0.10.11) and the generated JSON in `public/assets/data/*.json` (`species`, `moves`, `learnsets`, … gen6) are plain JS / JSON and run in Node.js unchanged.

What is still missing for a server:

1. `battle-state.ts` must stop using Angular signals (plain fields + change notification, or a tiny observable) so Node.js can load the engine without the Angular runtime. An ESLint `no-restricted-imports` rule for `engine/` and `multiplayer/session.ts` enforces it.
2. A `WebSocketTransport` on the client implementing `MultiplayerTransport`.
3. The `server/` package itself.
4. Per-viewer filtering of `BattleView`: today the guest receives the full opposing party, held items included (open point 5 of the local concept). Fine on LAN; on a server the snapshot/events must be filtered per seat (unrevealed items, bench details).

## Platform choice

The decisive point is **where the battle rules live**. They are TypeScript, built on `@pkmn/sim` data, and they grow with almost every commit (new item effects, new move mechanics such as Substitute, Encore, Future Sight, Pain Split …).

| | Node.js + TypeScript | Python (FastAPI / websockets) | ASP.NET Core (SignalR) |
|---|---|---|---|
| Runs the existing engine | **yes, the same source files** | no, the rules have to be ported | no, the rules have to be ported |
| `@pkmn/sim` data | direct import | export to JSON, own loaders | export to JSON, own loaders |
| Rule changes | made once, app and server share them | made twice, in two languages | made twice, in two languages |
| Risk | low | app and server drift apart (different damage, different results) | same as Python |
| WebSocket / rooms | `ws` (mature, small) | good | very good (SignalR groups, reconnect) |
| Hosting | any VPS / container, ~50 MB image | same | same, somewhat larger image |

**Recommendation: Node.js + TypeScript**, with the plain `ws` library (no framework). Python and ASP.NET are both good server platforms in general, but here they would mean writing and maintaining a second battle engine. Every new move or item would have to be built twice, and the smallest difference (rounding, order of effects, a random roll) would make the server's battle differ from what the single-player app does. With Node.js the server imports the same engine and session files as the app (`src/app/core/battle/engine/`, `src/app/core/multiplayer/session.ts`), and the existing engine specs cover both.

ASP.NET (or Python) would only make sense for a **pure relay server** (variant A below) that never looks into the battle. Even then there is little reason to add a second language and toolchain to the project.

Not chosen:

- **Colyseus / Socket.IO:** bring their own state sync and rooms, but the protocol from the local concept already defines rooms, events and reconnects. `ws` plus the existing protocol is less code to understand. (Socket.IO is only a transitive dev dependency today, not used.)
- **Firebase / Supabase realtime:** no place to run the authoritative engine; it would be a relay with extra vendor lock-in.

## Two variants

### Variant A: relay (small, no engine on the server)

One player's device stays the host exactly as in the local concept; the server only forwards frames between room members.

- Server: room codes, joining, forwarding, ping / timeouts. About **200–300 lines**.
- Downsides: the host device is trusted (cheating possible), and if the host's app is closed or loses its connection, the battle ends.

### Variant B: authoritative server (recommended target)

The server runs the `BattleEngine` and plays the host role: each room wraps a `HostSession` whose transport is the room's WebSocket fan-out instead of the LAN plugin.

- Server: everything from A, plus the session host logic (team validation, engine, requests, commands, reconnect with snapshot). The battle logic itself is shared with the app, so the server-specific code is mostly lobby / room handling: about **600–1,000 lines**.
- Fixes the downsides of A: no trusted client, battles survive any single disconnect.

Variant A is a cheap first step; B replaces it later without changing the client, because the client always speaks the same protocol to "the host", whether that is a phone or the server.

## Architecture

```
┌──────── Dedicated server (Node.js) ────────┐          ┌──── Client (app / web) ────┐
│ WebSocket gateway (ws, wss via proxy)      │  events  │ Session ─ EventPlayer       │
│   │                                        │ ───────▶ │    │        ▼               │
│ RoomManager ─ Room (code, seats, mode)     │ ◀─────── │ BattlePage (render +        │
│                 │                          │ commands │  own-slot input)            │
│           HostSession ─ BattleEngine (rng) │          │ WebSocketTransport          │
│           Controllers: remote | npc        │          └─────────────────────────────┘
└────────────────────────────────────────────┘
```

### A. Shared engine and session (already mostly there)

- The engine lives in `src/app/core/battle/engine/`; the remaining Angular coupling is `battle-state.ts`'s signals — replace them with plain state plus the existing event/view-diff mechanism, so nothing in the folder imports `@angular/*`, `@capacitor/*` or the DOM. An ESLint `no-restricted-imports` rule enforces it.
- The session host logic in `src/app/core/multiplayer/session.ts` (`HostSession`) is already framework-free; only its Angular wrapper `session.service.ts` stays app-side. The server instantiates `HostSession` directly with a server-side transport adapter.
- Dex data: the app loads `public/assets/data/*.json` over HTTP today; the engine gets that data through a small `DexSource` interface, implemented with `fetch` in the app and `fs` on the server.

### B. Server: `server/` (new, separate package)

```
server/
  package.json        # ws, tsx / esbuild; no Angular
  tsconfig.json       # path alias to ../src/app/core/battle/engine and ../src/app/core/multiplayer
  src/
    main.ts           # HTTP server, /healthz, WebSocket upgrade
    gateway.ts        # one connection = one player; frame decode, size limit, rate limit
    room-manager.ts   # create / join / leave, room codes, cleanup of idle rooms
    room.ts           # seats, lobby state, wraps HostSession with a WebSocket fan-out transport
  Dockerfile
```

- **Rooms in memory.** No database for v1. A server restart ends running battles (acceptable for a hobby server; deploys happen when nobody is playing).
- **Room codes** (6 characters, no ambiguous letters such as O / 0) instead of public matchmaking. The host shares the code; friends type it in.
- **No accounts.** On join, the server gives the client a random `resumeToken`; with it the client can rejoin its seat after a reconnect (the existing `clientId` reattach in `HostSession` maps onto this).
- **Coop runs:** the run state stays on the room creator's device, as today. The server relays it between the players and validates it like a team.

### C. Client: one more transport

- `WebSocketTransport` implements the existing `MultiplayerTransport` interface. `advertise` / `discover` map to "create room" / "join by code".
- The multiplayer screen gets a third option, **"Online"**, next to the LAN host/join flow. It is the only option in the web build.
- The server URL is a build-time setting (new `src/environments/` file), with a dev default of `ws://localhost:8787`.

### D. Protocol

The JSON protocol from the local concept (section E of `multiplayer-concept.md`, currently `PROTOCOL_VERSION = 4`) is reused unchanged: `hello` / `welcome`, `lobby`, `setTeam`, `ready`, `events`, `request`, `command`, `snapshot`, `ack`, `ping` / `pong`, `leave`, `rematch`. Additions:

| Phase | Server → client | Client → server |
|---|---|---|
| Room | `roomCreated { code }`, `roomError { reason: 'notFound' \| 'full' \| 'started' }` | `createRoom { mode, format, run? }`, `joinRoom { code, resumeToken? }` |
| Session | `welcome { …, resumeToken }` | — |

- WebSocket already delivers whole messages, so the 4-byte length framing of the LAN back end (`framing.ts`) is not needed here.
- Reconnect, `ack` resending, idempotent `requestId`, the 30 s grace period, the NPC taking over in coop and the optional turn timer all work as in the local concept; the server applies them through the same `HostSession`.
- `protocol` in `hello` is checked strictly. The server rejects older apps with `reject { reason: 'outdated' }` ("Bitte die App aktualisieren"). After a protocol change the server keeps accepting the previous version for a while, because app-store updates arrive with a delay.

## Validation of actions (the client is never trusted)

The server is reachable from the internet, so every inbound message is validated before it reaches the shared session/engine code — the same checks the local host already applies, now enforced against every seat:

- **Teams:** `validateTeam` / `sanitizeMon` (known species, item ids, nature ids, learnset legality, ≤ 6 Pokémon, level bounds). A rejected team gets `teamRejected`, never enters the lobby.
- **Commands:** only answers to an open `RequestMessage` are accepted, only from the seat the request belongs to (`requestId` match), and only if `isValidCommand(req, answer, field)` passes — the same rule check the engine applies locally, so an invalid command falls back to the AI exactly as in single player. Commands for foreign slots or unknown battles are dropped.
- **Requests:** the server never relays a `request` to a client; only the engine (via `HostSession`) emits them.
- **Limits:** maximum message size (e.g. 64 KB), messages per second per connection, rooms per IP, idle rooms closed after 10 minutes, finished rooms after 2 minutes.
- **Names:** length limit, control characters stripped; they are only shown to the other players in the same room.
- **Transport:** `wss://` only (required by browsers on https and by iOS App Transport Security). TLS ends at a reverse proxy (Caddy with automatic Let's Encrypt certificates).
- **Origin check** for browser connections (only the app's own web origin and the Capacitor origins).
- **Per-viewer battle data:** `snapshot` and the `BattleView` patches are filtered per receiving seat (unrevealed held items, bench details), closing the open point from the local concept.
- **Privacy:** no persistent storage of names or teams. Logs keep IP addresses only briefly (e.g. 7 days) or truncated. The legal notes in the app get a short section on the online mode.

## Hosting and operations

- One small VPS (1 vCPU, 1–2 GB RAM, a few euros per month) is plenty: a battle turn is a few milliseconds of CPU, and an idle room costs almost nothing. One Node.js process can handle hundreds of parallel rooms.
- Deployment: Docker image (`node:22-alpine`), `docker compose` with Caddy in front. A GitHub Actions workflow builds and deploys on a tag.
- Monitoring: `/healthz` endpoint, a simple uptime check, and log lines per room (created, started, finished, errors).
- Scaling beyond one process is not planned. If it is ever needed, rooms can be pinned to processes by room code; there is no shared state between rooms.

## Complexity estimate

Local multiplayer (phases 1–5 of the local concept) is implemented, which removes the biggest cost from the original estimate:

| Part | Size | Notes |
|---|---|---|
| Engine without Angular | small | Only `battle-state.ts` signals remain; plus a `DexSource` and the lint rule. |
| Per-viewer `BattleView` filtering | small–medium | Needed so the server never leaks unrevealed information. |
| Relay server (variant A) | small | 200–300 lines, 1–2 days. |
| Authoritative server (variant B) | medium | Rooms, gateway, limits, reconnect; ~600–1,000 lines of server-specific code, about 1–2 weeks. The battle logic is shared. |
| `WebSocketTransport` + "Online" UI | small | The transport interface and lobby already exist. |
| Hosting, TLS, deploy, privacy notes | small | One-time setup, then occasional updates. |

**Conclusion:** the server itself is not the hard part. With Node.js it is a thin room layer around `HostSession` + `BattleEngine`, code that already exists and is tested. The remaining engine work (signals out of `battle-state.ts`) is small and also benefits the local specs. Choosing Python or ASP.NET would turn the server from the smallest piece into the largest one (a second engine), which is why Node.js is recommended.

## Implementation phases

The order relative to the remaining local work (phase 4 Nearby/Multipeer, phase 6 PvP 2 vs 2) is free; online can even come first, because it needs no native plugin:

1. **Engine without Angular:** plain state in `battle-state.ts`, `DexSource`, lint rule; a Node.js script runs a seeded battle headless and prints the event stream.
2. **Server, relay (optional) or directly authoritative:** `server/` package, rooms, gateway, `HostSession` in the room, Docker image.
3. **Client:** `WebSocketTransport`, "Online" option, room code UI, reconnect with `resumeToken`.
4. **Operations:** VPS, Caddy, deploy workflow, privacy notes, version check.
5. **Coop, tournament and 2 vs 2 online:** follow from the local implementation with no server-specific work beyond seat counts.

## Verification

- **Unit:** the engine specs run in Node.js as well as in Karma (same seed and commands, same event stream on both). Room manager: codes, joining full / started rooms, cleanup. Validation: oversized messages, invalid teams, commands for foreign slots, flooding — rejected or disconnected without affecting other rooms.
- **Integration:** start the server in-process on a random port, connect two or four `WebSocketTransport` clients from a spec, play a full PvP battle; drop a client mid-turn and rejoin with its `resumeToken`; let the grace period run out in coop and check that the NPC takes over.
- **E2E:** Playwright with two browser contexts against a local server (`ws://localhost:8787`): create room → join by code → battle → result, both views showing the same HP and log.
- **Devices (manual):** Android ↔ iOS ↔ web over mobile data and Wi-Fi, switching from Wi-Fi to mobile data mid-battle (reconnect).
