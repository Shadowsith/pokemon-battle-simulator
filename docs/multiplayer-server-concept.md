# Technical concept: online multiplayer with a dedicated server

**Status:** milestone 1 (guest-mode online PvP / coop vs NPC) in progress on branch `online-server` · **Scope:** native apps and the web build · **Connection:** internet, WebSocket (`wss://`) to one dedicated server · **Builds on:** [multiplayer-concept.md](multiplayer-concept.md) (local multiplayer, implemented)

This document describes how the modes from the local multiplayer concept (PvP 1 vs 1, 2 vs 2, coop vs NPC, coop runs, tournament) and the minigames ([minigames-concept.md](minigames-concept.md); see [G. Minigames online](#g-minigames-online)) can be played over the internet through a dedicated server, and how much work that server is. Online 2 vs 2 is playable as a room (four guest seats 1–4, guests 1 + 2 against 3 + 4, run headless by `server/src/room/team-battle.ts`); the 2 vs 2 random queue (section F) is not implemented yet. Everything else is reachable in guest mode.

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
- **Session host logic exists.** `src/app/core/multiplayer/session.ts` (893 lines): `HostSession` / `ClientSession` — lobby seats, `validateTeam` (`team-validation.ts`, `sanitizeMon`, ≤ 6 Pokémon via `MAX_TEAM_SIZE`), ready/start, `request` / `command { requestId, answer }` relay, `ack`, keepalive with a 30 s grace period (`DEFAULT_GRACE_MS`), reconnect by `clientId` with a full `snapshot` (rebuilt `BattleView`) plus buffered events, rematch, optional turn timer, coop (`SplitController`, NPC takeover via `RemoteController.abandon`) and tournament brackets.
- **Protocol exists.** `multiplayer/protocol.ts`: versioned JSON envelopes (`v`, `t`), currently `PROTOCOL_VERSION = 5`, with `encodeMessage` / `decodeMessage`; the LAN back end frames messages as 4-byte big-endian length + payload (`framing.ts`).
- **Transport interface exists.** `multiplayer/transport.ts`: `MultiplayerTransport` (`advertise` / `discover` / `connect` / `send` / `messages` / `peerEvents` / `close`). Implementations today: `LanTransport` (DNS-SD + TCP through the native `LocalMultiplayer` plugin on Android, iOS and Electron), `WebSocketTransport` (the **LAN web-guest mode**: framed bytes over `/ws?k=<token>`, `kind = 'lan'`), `BroadcastChannelTransport` (two browser tabs) and `LoopbackTransport` (tests). `TransportKind` is `'lan'` only; the online client gets a new `ServerTransport` with `kind = 'online'` (see [C. Client](#c-client-one-more-transport)). **There is no `server/` directory yet.**
- **Angular coupling is small.** The engine folder is plain classes except `engine/battle-state.ts`, which uses Angular `signal`s for the battle page bindings, and `@Injectable` in `damage-calc.service.ts`, `status.service.ts` and `stat-change.service.ts` (the engine instantiates those services with `new`). The Angular wrapper around the session is `multiplayer/session.service.ts` (927 lines, `@Injectable`, signals); the logic itself in `session.ts` is framework-free. `Math.random` remains in `session.ts` for client ids only — never for battle outcomes.
- **Battle page services** (`src/app/pages/battle/services/`: `battle-flow.service.ts`, `battle-setup.service.ts`, `battle-state.service.ts`, …) orchestrate engine + DOM presenter and are not needed on the server.
- `@pkmn/sim` (^0.10.11) and the generated JSON in `public/assets/data/*.json` (`species`, `moves`, `learnsets`, … gen6) are plain JS / JSON and run in Node.js unchanged. **Game data: Gen 8 battle rules, Gen 6 dex** (the battle rules moved to Gen 8, the dex and learnsets stay Gen 6: `public/assets/data/*-gen6.json`).
- The engine runs headless in Node: a seeded battle bundled with esbuild (`--packages=external`) runs in Node 24 and is deterministic (smoke test: seed 42, singles and doubles, two runs → identical log). Learnsets reach `validateTeam` through an injected `legalMoves` callback (`team-validation.ts`), so no HTTP or `fs` access is hard-wired.

What is still missing for a server:

1. The `server/` package itself (per decision D1 the Angular signals stay for milestone 1; the server installs `@angular/core` as a runtime dependency and a guard script, `scripts/check-shared-imports.mjs`, enforces that shared code touches only `signal`, `computed`, `Injectable` — the repo has no ESLint).
2. A `ServerTransport` on the client implementing `MultiplayerTransport` (`TransportKind` `'lan' | 'online'`; the LAN web-guest `WebSocketTransport` already exists and keeps that name).
3. Per-viewer filtering of `BattleView`: natures are already stripped from the wire view (`engine/battle-view.ts`), but the foe's held item, its unused moves and its bench details are still sent (open point 5 of the local concept). Fine on LAN; on a server the snapshot/events must be filtered per seat.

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

## Decisions for milestone 1

- **D1 Keep the Angular signals in the engine.** The server bundles the shared code with esbuild and installs `@angular/core` as a runtime dependency (only `signal`, `computed`, `Injectable` are used, verified in Node); a guard script enforces the import limits. Replacing the signals stays a follow-up.
- **D2 New client class `ServerTransport`** (`core/multiplayer/server-transport.ts`), `TransportKind = 'lan' | 'online'`. The existing `WebSocketTransport` stays the LAN web-guest transport.
- **D3 Variant B directly** (authoritative server); no relay step.
- **D4 The server is its own `server/` package**: own `package.json` / lockfile, built with esbuild, tests with `node:test` through `tsx`.
- **D5 `RoomTransport`**: a server-side `MultiplayerTransport` per room; `HostSession` runs unchanged on top.
- **D6 Wire format: MessagePack** (`@msgpack/msgpack`, decoder limits) from day one, `WIRE_FORMAT=json` for debugging; Valibot schemas for every client → server message.
- **D7 Protocol:** the online additions live in `protocol-online.ts` (re-exported from `protocol.ts`); `PROTOCOL_VERSION` becomes **6** and the server accepts only 6.
- **D8 Branch:** `online-server`; the lead commits per verified wave.
- **D9 Not in milestone 1:** statistics, minigames online, coop runs / tournament online, 2 vs 2 (waits for the local mode), the actual VPS deployment. PostgreSQL is deferred as well: milestone 1 stores via Drizzle in SQLite (see B).

## Architecture

```
┌──────── Dedicated server (Node.js) ────────┐          ┌──── Client (app / web) ────┐
│ WebSocket gateway (ws, wss via proxy)      │  events  │ Session ─ EventPlayer       │
│   │                                        │ ───────▶ │    │        ▼               │
│ RoomManager ─ Room (code, seats, mode)     │ ◀─────── │ BattlePage (render +        │
│                 │                          │ commands │  own-slot input)            │
│           HostSession ─ BattleEngine (rng) │          │ ServerTransport              │
│           Controllers: remote | npc        │          └─────────────────────────────┘
└────────────────────────────────────────────┘
```

### A. Shared engine and session (already mostly there)

- The engine lives in `src/app/core/battle/engine/`; the only Angular coupling left is `battle-state.ts`'s signals plus the three `@Injectable` services (D1: they stay for milestone 1). A guard script (`scripts/check-shared-imports.mjs`) enforces that shared code imports nothing beyond `signal`, `computed`, `Injectable` — no other `@angular/*`, no `@capacitor/*` / `@ionic/*`, no `document` / `window` (the repo has no ESLint).
- The session host logic in `src/app/core/multiplayer/session.ts` (`HostSession`) is already framework-free; only its Angular wrapper `session.service.ts` stays app-side. The server instantiates `HostSession` directly with a server-side transport adapter (`RoomTransport`, D5).
- Dex data: the engine reads `@pkmn/sim` directly; only the learnsets come from the generated JSON (`public/assets/data/learnsets-gen6.json`), which `validateTeam` receives through an injected `legalMoves` callback (`DexSource` on the server, `DexDataService.legalMoves` in the app).

### B. Server: `server/` (new, separate package)

```
server/
  package.json        # ws, drizzle-orm, better-sqlite3, jose, pino, pino-pretty, @angular/core (signals, D1), @msgpack/msgpack, valibot; drizzle-kit (dev), tsx / esbuild
  tsconfig.json       # path alias to ../src/app/core/battle/engine and ../src/app/core/multiplayer
  src/
    main.ts           # HTTP server, /healthz, WebSocket upgrade
    gateway.ts        # one connection = one player; frame decode, size limit, rate limit
    room-manager.ts   # create / join / leave, room codes, cleanup of idle rooms
    room.ts           # seats, lobby state, wraps HostSession with a WebSocket fan-out transport (RoomTransport, D5)
    logger.ts         # ServerLogger: pino root + per-class child loggers
    db/schema.ts      # Drizzle table definitions (users, sessions, later identities / statistics)
    db/database.ts    # ServerDatabase: file, pragmas, drizzle() instance, migrate()
    auth/jwt.ts       # session JWTs (HS256 via jose): sign / verify
    auth/user-service.ts    # users table: create, find, delete
    auth/session-service.ts # issue / verify / revoke sessions (JWT + row)
  drizzle/            # generated SQL migrations (committed)
  drizzle.config.ts
  Dockerfile          # Alpine, multi-stage, non-root (see Docker image)
```

- **Rooms in memory.** Running rooms and battles are never written to the database; a server restart ends running battles (acceptable for a hobby server; deploys happen when nobody is playing).
- **Database: SQLite now, PostgreSQL as the target.** Accounts and sessions are stored in a single **SQLite** file (`better-sqlite3`, whose npm package ships the musl prebuild, so the Alpine image needs no compiler), accessed through **Drizzle ORM** with `casing: 'snake_case'`. One writer is enough while exactly one server instance runs — and it does, because the rooms live in memory anyway. The migration workflow below, the table naming conventions and the Drizzle schema apply unchanged; for match history, statistics, tournaments and cloud saves the target stays PostgreSQL (everything the server has to keep across restarts), and moving over is a driver change plus one migration run, because every query goes through Drizzle. Implemented so far (`server/README.md`, "Database"): `users` (nickname, folded nickname, provider identity, timestamps) and `sessions` (JWT sessions, revocable).
  - **Why Drizzle:** it is one of the most used TypeScript ORMs for Node.js and still slim: a small runtime without dependencies of its own, no code generation step and no separate query engine binary (unlike Prisma), no heavy unit-of-work / entity layer (unlike MikroORM or TypeORM). The schema is plain TypeScript, so table types are inferred and checked by the same compiler as the engine; queries stay close to SQL (`select().from(identities).where(…)`), and raw SQL is possible where needed. Kysely would be similarly slim, but it is only a query builder without schema definitions and migration generation.
  - **Migrations:** `drizzle-kit generate` turns changes in `src/db/schema.ts` into versioned SQL files in `server/drizzle/`, which are committed and reviewed like code (today generated through `npm run db:generate -- --name=…`, which renumbers them to `001_…`). The server applies pending migrations on start (`migrate()` from `drizzle-orm/better-sqlite3/migrator`; with PostgreSQL that becomes the `node-postgres` migrator, same files).
  - **Rule: the database is changed only through migrations** (the same discipline as FluentMigrator in .NET). Every change to tables, columns, indexes, constraints or seed data is a versioned migration file in `server/drizzle/`; nothing else touches the schema:
    - no `drizzle-kit push`, not even against a local dev database (a local database is reset and migrated like production);
    - no manual `ALTER TABLE` / `CREATE …` in `psql` or a GUI, on any environment;
    - a migration that has been merged is **immutable**: a mistake is fixed by a new migration, never by editing or deleting an old one (Drizzle records a hash of each applied migration but does not enforce this itself, so a CI check fails if a merged migration file changes);
    - migrations run in a fixed order (numbered files plus the `meta/_journal.json`), each one inside a transaction; the applied ones are recorded in the `__drizzle_migrations` table, so every database's state can be traced back to a commit;
    - generated SQL may be edited before it is merged (e.g. a data migration or a rename that `generate` would turn into drop + add); custom data migrations are created with `drizzle-kit generate --custom`;
    - no down migrations: rollbacks are forward migrations, and a deploy takes a `pg_dump` first.
  - **Naming: `snake_case` in the database, `camelCase` in TypeScript.** All table, column, index and constraint names in PostgreSQL are lower-case `snake_case`, as usual for SQL databases (no quoting needed, readable in `psql`); the TypeScript code keeps `camelCase`. Drizzle maps between the two with `casing: 'snake_case'`, set both in `drizzle.config.ts` (so `drizzle-kit generate` writes snake_case DDL) and in `drizzle(pool, { schema, casing: 'snake_case' })` (so queries use the same names). Rules:
    - tables in the plural (`accounts`, `identities`, `sessions`, `match_results`); this also avoids reserved words such as `user`;
    - columns singular, `id` as the primary key, foreign keys `<singular table>_id` (`account_id`), timestamps `*_at` (`created_at`, `expires_at`, type `timestamptz`), booleans `is_*` / `has_*`;
    - indexes and constraints follow PostgreSQL's own defaults: `<table>_<columns>_idx`, `<table>_<columns>_key` (unique), `<table>_<column>_fkey`, `<table>_pkey`;
    - no explicit column names in the schema code: names come from the `casing` setting, so a TypeScript property `providerUserId` is always the column `provider_user_id`. A spec on the generated migrations checks that every identifier matches `^[a-z][a-z0-9_]*$`.

```ts
// server/src/db/schema.ts (excerpt)
export const accounts = pgTable('accounts', {
  id: uuid().primaryKey().defaultRandom(),
  displayName: varchar({ length: 20 }).notNull(),           // → display_name
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp({ withTimezone: true })
});

export const identities = pgTable('identities', {
  id: uuid().primaryKey().defaultRandom(),
  accountId: uuid().notNull().references(() => accounts.id, { onDelete: 'cascade' }),  // → account_id
  provider: varchar({ length: 16 }).notNull(),               // 'google' | 'github' | 'discord' | 'twitch' | 'microsoft' | 'steam' | 'reddit'
  providerUserId: varchar({ length: 64 }).notNull(),         // → provider_user_id
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow()
}, (t) => [unique('identities_provider_provider_user_id_key').on(t.provider, t.providerUserId)]);
```
- **Rooms are public or private.** Public rooms are listed in the [online lobby](#e-online-lobby) and can be joined with one tap; every room also has a **room code** (6 characters, no ambiguous letters such as O / 0), and a private room can only be joined with it. Besides that there is automatic matchmaking, the [random battle](#f-random-battle-zufallskampf).
- **Guest mode needs no account.** On join, the server gives the client a random `resumeToken`; with it the client can rejoin its seat after a reconnect. Names and avatars are chosen per session, as in the local lobby. The optional login mode is described in [Login modes](#login-modes).
- **Coop runs:** the run state (`TrainerRunService` save) stays on the room creator's device. The server sends `runState` after each fight; to continue a run later, the creator uploads it again when creating the room. The server validates it like a team (it is only trusted as much as the local host is today).

### C. Client: one more transport

- `ServerTransport` (new, `core/multiplayer/server-transport.ts`) implements the existing `MultiplayerTransport` interface for the online server; `TransportKind` becomes `'lan' | 'online'` (D2). The existing `WebSocketTransport` stays the LAN web-guest transport. `advertise` / `discover` map to "create room" / "join by code".
- The multiplayer screen gets a third option, **"Online"**, next to the LAN host/join flow. It is the only option in the web build.
- The server URL is a build-time setting (new `src/environments/` file), with a dev default of `ws://localhost:8787`.

### D. Protocol

The JSON protocol from the local concept (section E of `multiplayer-concept.md`, currently `PROTOCOL_VERSION = 5`; the online additions bump it to 6, D7) is reused unchanged: `hello` / `welcome`, `lobby`, `setTeam`, `ready`, `events`, `request`, `command`, `snapshot`, `ack`, `ping` / `pong`, `leave`, `rematch`. Additions:

| Phase | Server → client | Client → server |
|---|---|---|
| Lobby | `lobbySnapshot`, `lobbyDelta` (see [Online lobby](#e-online-lobby)) | `enterLobby`, `leaveLobby`, `setProfile { name, avatarId }` |
| Random battle | `queueStatus`, `matchFound`, `queueError` (see [Random battle](#f-random-battle-zufallskampf)) | `queueJoin { mode, format, team }`, `queueLeave` |
| Room | `roomCreated { code }`, `roomError { reason: 'notFound' \| 'full' \| 'started' \| 'limit' }` | `createRoom { mode, format, visibility: 'public' \| 'private', run? }`, `joinRoom { code, resumeToken? }`, `closeRoom { code }` |
| Session | `welcome { …, resumeToken }` | — |

- WebSocket already delivers whole messages, so the 4-byte length framing of the LAN back end (`framing.ts`) is not needed here.
- Reconnect, `ack` resending, idempotent `requestId`, the 30 s grace period, the NPC taking over in coop and the optional turn timer all work as in the local concept; the server applies them through the same `HostSession`.
- `protocol` in `hello` is checked strictly. The server rejects older apps with `reject { reason: 'outdated' }` ("Bitte die App aktualisieren"). After a protocol change the server keeps accepting the previous version for a while, because app-store updates arrive with a delay.
- **AI players:** an agent that plays through the MCP interface (`agent-mcp/`) declares itself in `hello` with `ai { model }` and must name its model; the server appends `" (AI)"` to the display name (the client cannot drop it) and lists the model in `LobbyPlayer.ai`, which the lobby shows as a badge. A `hello` without a usable model label is closed. The default name rules allow no parentheses, so a human cannot fake the marker (see `server/README.md`, "AI players").

## Validation of actions (the client is never trusted)

The server is reachable from the internet, so every inbound message is validated before it reaches the shared session/engine code — the same checks the local host already applies, now enforced against every seat:

- **Teams:** `validateTeam` / `sanitizeMon` (known species, item ids, nature ids, learnset legality, ≤ 6 Pokémon, level bounds). A rejected team gets `teamRejected`, never enters the lobby.
- **Commands:** only answers to an open `RequestMessage` are accepted, only from the seat the request belongs to (`requestId` match), and only if `isValidCommand(req, answer, field)` passes — the same rule check the engine applies locally, so an invalid command falls back to the AI exactly as in single player. Commands for foreign slots or unknown battles are dropped.
- **Requests:** the server never relays a `request` to a client; only the engine (via `HostSession`) emits them.
- **Limits:** maximum message size (e.g. 64 KB), messages per second per connection, rooms per IP, idle rooms closed after 10 minutes, finished rooms after 2 minutes.

#### Wire format: MessagePack instead of JSON
Data packets are sent as compact as possible: the server and the clients encode every message with **[MessagePack](https://msgpack.org/)** (a binary format with the same data model as JSON) and send it as a binary WebSocket frame, not as JSON text.
- **Library:** [`@msgpack/msgpack`](https://github.com/msgpack/msgpack-javascript), the reference implementation for JavaScript. Written in TypeScript, no dependencies, runs unchanged in Node.js (server), the browser / Capacitor WebView (app, web build) and Electron, so both sides share one codec module (`core/multiplayer/codec.ts` with `encode` / `decode`) next to `protocol.ts`.
- **Only the encoding changes:** the message objects (`hello`, `events`, `command`, …) stay exactly as in the protocol types; the codec sits between the session and the transport. The engine, the event stream and all message types are untouched.
- **Why it pays off:** the big messages are `events` batches and `snapshot`s (HP values, ids, positions, log keys with params). MessagePack stores numbers and short strings in 1–5 bytes and needs no quotes, colons or escaping; such payloads typically shrink by about 30–50 % and decode faster than `JSON.parse`. That matters on mobile data and for reconnect snapshots.
- **Further savings, in this order, only if measurements show a need:** (1) keep message keys short in the protocol types (`t` instead of `type` would save bytes in every message, but costs readability, so only for the hottest messages); (2) the view patches already send diffs (`battle-view`), so full states are only sent in `snapshot`; (3) WebSocket `permessage-deflate` is **off** by default (costs CPU and memory per connection on the server and gains little on small binary frames); it can be switched on for snapshots above a few KB.
- **Dates and special values:** the protocol only uses JSON-compatible values (no `Date`, `Map`, `undefined` in arrays), so no MessagePack extension types are needed. A codec spec round-trips every message type and checks `decode(encode(m))` equals `m`.
- **Version check:** `hello` is MessagePack too. An app that still sends JSON text (older build) is recognised by the text frame and gets `reject { reason: 'outdated' }`, sent once as JSON so that it can still show "Bitte die App aktualisieren".
- **Debugging:** binary frames are not readable in the browser dev tools or in logs. Therefore: a dev setting (`environment.ts`, server env `WIRE_FORMAT=json`) switches both sides to JSON text frames for local debugging; the server's debug log decodes and prints messages as JSON; and the specs work on decoded objects. Production always uses MessagePack.
- **Local multiplayer:** the LAN back end (4-byte length framing) can use the same codec later, so all transports send the same bytes; that is optional and not needed for the server.

### E. Online lobby
After connecting, a player lands in the **online lobby** (no chat in the first version). The screen has two columns (on narrow phones two tabs, "Spieler" / "Räume"):

```
┌──── Spieler online (23) ───────┐ ┌─[ Offene Räume (5) ]─[ Laufende Spiele (3) ]────────┐
│ [sprite] Ash_99                │ │ [sprite] Ash_99   PvP 1 vs 1 · Einzel   1/2 [Beitreten]│
│ [sprite] Misty (Gast)     ◌    │ │ [sprite] Rocko    Koop vs NPC · Doppel  1/2 [Beitreten]│
│ [sprite] Rocko        im Kampf │ │ [sprite] Gary     PvP 2 vs 2 · Doppel   3/4 [Beitreten]│
│ …                              │ │ …                                                     │
└────────────────────────────────┘ └───────────────────────────────────────────────────────┘
                                     [Zufallskampf]  [Raum erstellen]  [Mit Code beitreten]

Tab "Laufende Spiele":
│ PvP 1 vs 1 · Einzel      [sprite] Rocko  vs  [sprite] Brock_7          seit 4 min │
│ Koop-Run · Top-Vier      [sprite] Misty (Gast) + [sprite] Ash_99  vs  NPC  Kampf 3/5 │
```

- **Left: players online**, each with the player sprite they picked (the same `avatarId` the local lobby uses, drawn from the selectable trainer sprites; the artwork variant if "Trainer-Darstellung" is on) and the nickname. A small status: in the lobby / in a room / in a battle; guests carry a "Gast" marker.
- **Searching for a random battle:** a player in a random battle queue gets a small **spinning loading circle** (◌ above) next to the name instead of a status text. **Hovering** over the circle (or the row) shows a tooltip with what they want to play, e.g. "Sucht Zufallskampf: PvP 1 vs 1 · Einzel · seit 0:42". On touch devices a **tap** on the circle (or a long press on the row) opens the same info as a small popover, closed by tapping elsewhere. The circle respects "reduced motion" (pulsing dot instead of spinning) and has an `aria-label` with the same text for screen readers. The own entry shows it as well, so a player sees that the search is running. Sorted: own entry first, then by name.
- **Right: rooms, in two tabs** (each tab label shows its count):
  - **"Offene Räume"**: rooms waiting for players, each with the creator's sprite and nickname, the mode in German (PvP 1 vs 1, PvP 2 vs 2, Koop vs NPC, Koop-Run with Top-Vier / Arenaleiter, Turnier, Minispiel with the game's name, e.g. "Minispiel · Steinschlag"), the format (Einzel / Doppel), occupied / total seats and "Beitreten" (greyed out when full).
  - **"Laufende Spiele"**: battles in progress, each with the mode / format and **all participants** with sprite and nickname, grouped by side ("Rocko vs Brock_7", in coop "Misty + Ash_99 vs NPC" with the NPC trainer's name), plus how long it has been running and, for runs and tournaments, the progress (fight 3 / 5, round 2). Read-only for now; watching a battle live (spectator mode) would fit here later.
  - A room moves from the first tab to the second when its battle starts, and disappears after the result. Only **public** rooms appear in either tab; private rooms only for the players in them. A filter by mode is a later addition.
- **Create room:** mode, format, public / private; the creator moves into the room (the existing room lobby with seats, team choice and "Bereit"). **Join:** tap on a room or enter a code.

**Protocol (live updates):**
- `enterLobby` (client → server, after `welcome`) subscribes to the lobby; the server answers with one `lobbySnapshot { players: LobbyPlayer[], rooms: LobbyRoom[], rev }`. `leaveLobby` unsubscribes (e.g. while in a battle, to save traffic; the player stays listed with status "im Kampf").
- After that only changes: `lobbyDelta { rev, playersAdded?, playersUpdated?, playersRemoved?, roomsAdded?, roomsUpdated?, roomsRemoved? }`. `rev` increases by one per delta; if a client sees a gap (e.g. after a reconnect), it sends `enterLobby` again and gets a fresh snapshot.
- Shapes: `LobbyPlayer { id, name, avatarId, guest, status: 'lobby' | 'searching' | 'room' | 'battle', search?: { mode, format, since } }` (`search` only while `status` is `'searching'`; starting, cancelling or matching a search is a `playersUpdated` entry in the next `lobbyDelta`, carrying `status` and `search`; the elapsed time is computed on the client from `since`, so no delta is sent per second), `LobbyRoom { code, ownerId, ownerName, ownerAvatarId, mode, format, seatsTaken, seatsTotal, state: 'waiting' | 'full' | 'running', participants?: { playerId, name, avatarId, side, npc? }[], startedAt?, progress? }` (`participants`, `startedAt` and `progress` only for running games; the client sorts by `state` into the two tabs). `progress` changes (next fight in a run) are sent as `roomsUpdated`, not every turn. `id` is a random per-connection id (never the account id or provider id); the room code is only included for public rooms.
- **Batching:** the server collects changes and sends at most one `lobbyDelta` every 500 ms per client, so 50 people joining at once is one message, not 50. Lobby messages go through the same MessagePack codec and Valibot schemas as everything else.
- `setProfile { name, avatarId }` changes nickname and sprite while in the lobby (validated: name length / characters, `avatarId` from the list of selectable sprites); it shows up for everyone with the next delta.

**Guests and logged-in players:**
- Both can see the lobby, create and join rooms. Guests choose a nickname per session; it is shown with the "Gast" marker, so it cannot pass for a registered name.
- Logged-in players have their **reserved display name** and saved sprite from the account (`users.nickname`, the avatar comes with the login mode); a guest cannot take a name that a registered account owns (case-insensitive, compared after Unicode normalisation (NFKC), so "Ash" and "Аsh" with a Cyrillic A do not both work). The account side of that rule is in place (unique folded nickname in the database); the lobby lookup that also keeps guests away from registered names comes with the login wiring.
- Nicknames are unique among the players online at the same time (otherwise the server appends a number).
- Later features that build on the account (friends, "invite to room", hiding oneself from the list) are only for logged-in players.

**Limits:**
- **One open room per player** (guest or logged in): a player who creates a new room leaves / closes the old one. Rooms whose creator leaves before the battle starts are closed; running battles continue.
- A waiting room without a second player is closed after 10 minutes (as before); the server sends `roomsRemoved`.
- Lobby list size: the full player list is sent up to e.g. 200 players; above that the snapshot contains the first 200 plus a counter (paging / search later). Rooms: up to 100 open rooms (newest first) and 100 running games (longest running first) listed.
- Rate limits: `createRoom` at most 5 per minute per connection, `setProfile` 10 per minute, `enterLobby` 10 per minute. Rooms per IP stay limited as in [Security and abuse](#security-and-abuse) (e.g. 3), so several guest tabs cannot fill the list.
- Names are filtered: length 3–16, letters / digits / `_ - .` and spaces, control characters and invisible Unicode removed; a small block list for obvious insults (configurable, German and English). Reporting / moderation is a later topic, together with chat.

**Server side:** a `LobbyService` next to the `RoomManager` keeps the in-memory lists (players by connection, public rooms), produces the deltas from room / connection events and sends them to subscribed connections. Nothing about the lobby is stored in the database; after a server restart the lobby is empty and fills as players reconnect.

### F. Random battle ("Zufallskampf")
Besides creating or joining a room, a player can let the server find an opponent: **"Zufallskampf"**. No skill rating in the first version: whoever has waited longest for the same choice is matched first.

**Entry in the lobby:**
- The button **"Zufallskampf"** next to "Raum erstellen" opens a dialog: mode (PvP 1 vs 1, PvP 2 vs 2, Koop vs NPC) and format (Einzel / Doppel), plus the team to use (the active team preselected). Next to each choice the dialog shows how many players are currently searching for it ("2 suchen gerade"), so a player can pick a busy queue.
- The team is validated **in the app** with the shared validator before the search starts (see [Validation in the app](#validation-in-the-app-early-feedback)); an illegal team cannot be sent to the queue.
- "Suchen" closes the dialog and shows a search banner in the lobby ("Suche Kampf: PvP 1 vs 1 · Einzel … 0:42", button "Abbrechen"). The player can keep browsing the lobby; in the player list they show the loading circle with their choice (see [Online lobby](#e-online-lobby)). Creating or joining a room while searching cancels the search first (one activity per player).

**Queue logic on the server (`MatchmakingService`):**
- One FIFO queue per combination of mode and format (e.g. `pvp-1v1/singles`, `pvp-1v1/doubles`, `pvp-2v2/doubles`, `coop/doubles`). Each entry: connection, player profile, the **validated team** (checked on the server at `queueJoin` exactly like `setTeam`, see [Team validation on the server](#team-validation-on-the-server); an illegal team is answered with `queueError { reason: 'team', details }` and never enters the queue), time of joining.
- On every `queueJoin` (and on a 1-second tick) the service takes the oldest entries of a queue as soon as there are enough for one match: 2 for PvP 1 vs 1 and coop vs NPC, 4 for PvP 2 vs 2 (teams formed in queue order: 1 + 3 vs 2 + 4).
- Players are never matched with themselves (same connection, same account, or several guest tabs with the same `clientId`), and two players are not matched again right after a battle against each other if anyone else is waiting (avoids rematches nobody chose).
- **A match creates a private room** with the matched players already seated and their validated teams set, marked as "Zufallskampf" for the lobby's "Laufende Spiele" tab. Then everything runs like a normal room: same `HostSession`, same battle protocol, same reconnect rules.
- **The battle starts automatically:** the server sends `matchFound` to everyone in the match, shows a short intro (opponent's sprite and name, mode, a 5-second countdown "Kampf beginnt in 5 …"), and starts the battle. There is no extra "accept" step; the liveness check below replaces it.
- Coop vs NPC: the NPC opponent is rolled by the server for the pair (same rules as the NPC trainers of the local coop mode; the strength follows the two teams).

**Cancelling, timeouts, connection drops:**
- `queueLeave` (button "Abbrechen", leaving the lobby or closing the app) removes the entry immediately; the server confirms with `queueStatus { state: 'idle' }`.
- **Liveness before the match:** the server only matches entries whose connection answered a ping within the last 10 seconds. A player whose connection drops while searching keeps the place in the queue for a **30-second grace period** (reconnect with `resumeToken` / session token restores the search with its waiting time); after that the entry is removed.
- If a matched player is gone at the moment of `matchFound` (socket closed during the countdown), the match is cancelled before the battle starts: the remaining players go back to the **front** of their queue with their original waiting time and get `queueStatus { state: 'searching', requeued: true }`.
- After the battle has started, drops are handled by the normal battle rules (30 s grace, then forfeit in PvP, NPC takes over in coop).
- **Search timeout:** after 3 minutes without a match the banner asks "Noch niemand gefunden. Weiter suchen?" with the options keep searching, change mode, or play against an NPC locally instead; without an answer the search ends after 10 minutes in total (`queueStatus { state: 'timeout' }`).
- Rate limits: at most 10 `queueJoin` per minute per connection; one queue entry per player at a time; queue entries also count toward the per-IP limits.

**Protocol messages:**

| Server → client | Client → server |
|---|---|
| `queueStatus { state: 'searching' \| 'idle' \| 'timeout', mode?, format?, waitingSince?, searchingCount?, requeued? }` (on join, every 10 s while searching, on change) | `queueJoin { mode, format, team }` |
| `matchFound { roomCode, mode, format, players: { playerId, name, avatarId, side }[], npc?: { name, avatarId }, startsInMs }` | `queueLeave` |
| `queueError { reason: 'team' \| 'busy' \| 'unsupportedMode' \| 'limit', details? }` (`busy` = already in a room or another queue) | |

The lobby snapshot / delta also carries `queueCounts { [modeFormat]: number }`, so the dialog can show how many are searching without extra requests.

**Later extensions** (not part of the first version): a skill rating (Elo / Glicko-2, only for logged-in players, stored in the database) with a search window that widens with the waiting time; queues with a cup ruleset (e.g. "Zufallskampf Natural Cup", validated with `CupRuleset.issues`); a per-battle match history. Win / loss counts and usage statistics are part of the plan, see [Statistics](#statistics).

### G. Minigames online

The minigames (`core/minigames/`, concept [minigames-concept.md](minigames-concept.md)) are available online as well, as their own room mode **"Minispiel"** (`minigame`). The design follows the same rule as battles: **the server is the host**, it runs the only `MinigameSession` and the clients send inputs and replay events. Local multiplayer uses the same pieces with a device as host (minigames concept, section 7; local web server concept, section 5.5).

**Why the server can run them unchanged:** `core/minigames/` is already Angular-free and deterministic: a fixed 60 Hz step, a seeded `MinigameRng`, the whole state in one JSON object (`snapshot()` / `restore()`), events instead of callbacks, and seats that do not know who drives them (`SeatController`: `LocalSeat`, `NpcSeat`). `RemoteSeat` already exists (`core/minigames/remote-seat.ts`; local minigame multiplayer is wired through the session via `multiplayer/minigame-link.ts`); the server adds only a broadcasting sink, and the game classes stay untouched. The server bundle includes `core/minigames/` next to the engine (same path alias, same guard script against Angular imports).

**Room and lobby:**
- `createRoom { mode: 'minigame', game, difficulty }`: `game` is a `MinigameDef.id` from the registry (unknown ids → `roomError`), `difficulty` is the NPC difficulty for empty seats. **No team is needed**: each player only picks the Pokémon shown in their lane (a species id, validated against the selectable species).
- 2–4 players (`SEAT_COUNT` = 4); free seats are filled with `NpcSeat`s when the room starts, so a round always has four lanes, as in single player. The room creator starts the round once at least two players are ready.
- After the podium the room stays open for "Nochmal" (same game) or another game (the creator changes `game`, like a rematch); a "Minispiel-Cup" (several games in a row, points per placement) fits the same room later.
- Lobby: the room shows up in "Offene Räume" as "Minispiel · Steinschlag 2/4", in "Laufende Spiele" with the participants and the current round. No "Zufallskampf" queue for minigames in the first version.

**Protocol (additions to the room phase):**

| Server → client | Client → server |
|---|---|
| `mgStart { game, seed, seats: { slot, playerId?, name, species, npc }[], startAt }` (countdown, then step 0 at the server time `startAt`) | `mgInput { step, button, kind: 'down' \| 'up' }` |
| `mgEvents { fromStep, events[] }` (batched every 3 steps ≈ 20 per second, plus the seats' view patches) | |
| `mgSnapshot { step, state }` (on (re)join and every few seconds, so a client that missed a batch catches up) | |
| `mgResult { ranking, scores }` | |

- **Clock:** the client estimates the server clock from `ping` / `pong` (half the round trip as offset, smoothed). It stamps each input with the step it happened at on that clock.
- **Latency:** over the internet a round trip of 50–150 ms is normal, which matters for reaction games. The client shows its **own** input at once (button pressed, own lane reacts); scores and hits come only from the server's events. The server accepts an input stamped up to **150 ms** in the past and applies it at that step (it keeps a short ring buffer of snapshots and replays the steps since; games are cheap enough for that). Older inputs are applied at the current step. Inputs stamped in the future are clamped to the current step.
- **Hold games** (e.g. Steinschlag, hold Härtner): `down` / `up` pairs as in `LocalSeat`; a dropped connection counts as `up`, never as held.

**Validation (the client is never trusted):**
- Inputs only from the player's own slot, only buttons the game defines (`MinigameDef` button mode), only `down` after `up` (as `LocalSeat` already filters).
- **Rate limit per game:** at most a human tap rate (e.g. 20 taps per second for mashing games such as Dynamo); more is dropped and logged, repeated flooding disconnects. Timestamps outside the 150 ms window are clamped (see above), so a client cannot place inputs at a convenient past step.
- The server's result is final; clients never report scores.

**Drops and reconnect:** a player who drops keeps the lane for the round; their seat sends no inputs (a held button is released). On reconnect within the round the client gets `mgSnapshot` and continues. A player who does not come back before the round ends is ranked from their score so far. No NPC takeover in the middle of a round (it would distort the ranking).

**Statistics:** minigame rounds count as mode `minigame` with the game id instead of the format: per game the number of rounds and players for the mode ranking, and for logged-in players placements (1st–4th) per game in `player_mode_stats` (wins = 1st places). Highscores stay local (`minigame-score.service`); an online highscore list per game is a later addition, because it needs the login mode and stricter checks.

## Login modes
The server offers two modes. Both play the same battles over the same protocol; the login only adds a stable identity.

### 1. Guest mode (no login, default)
- Works as described above: no account, a random `resumeToken` per room, name and avatar chosen per session.
- Nothing is stored on the server beyond the running room. This stays the default and is enough for "play with friends by room code".
- It is the only mode until a feature actually needs a stable identity (see below).

### 2. Login only through third-party providers (OAuth 2.0 / OpenID Connect)
- **No own registration:** no e-mail sign-up, no passwords, no "forgot password" flow, no verification mails. The server never handles credentials.
- **No e-mail addresses stored.** The server keeps only the provider name and the provider's stable user id (`sub` in OIDC, the numeric user id at GitHub / Discord, the base36 id at Reddit, the SteamID64 at Steam). The requested scopes are the minimum that returns that id, so the provider does not even send the address:

| Provider | Free for the developer | Scope (no e-mail) | User id |
|---|---|---|---|
| Google | yes | `openid` | `sub` from the ID token |
| GitHub | yes (OAuth App) | none (empty scope = public profile) | `id` from `GET /user` |
| Discord | yes | `identify` (not `email`) | `id` from `GET /users/@me` |
| Twitch | yes (app in the Twitch developer console) | `openid` (not `user:read:email`) | `sub` from the ID token / userinfo |
| Microsoft (personal accounts) | yes (Entra app registration in a free tenant) | `openid` | `sub` from the ID token / userinfo |
| Steam | yes (no app registration at all) | none (OpenID 2.0, no scopes) | SteamID64 from `openid.claimed_id` |
| Reddit | yes, but only after Reddit approves the app | `identity` | `id` from `GET /api/v1/me` |
| **Apple ("Sign in with Apple")** | **no** | `openid` (no `email`, no `name`) | `sub` |

- **Apple is not available for now.** "Sign in with Apple" can only be configured with a membership in the paid Apple Developer Program (currently 99 USD per year), and there is none for this project. Apple therefore stays out of the first version and is only an option if that membership is ever taken out (it would also be required to publish the iOS app in the App Store at all). Only providers that cost nothing are used: Google, GitHub and Discord in v1; Twitch, Microsoft, Steam and Reddit as the second step, of which Twitch, Microsoft and Reddit are implemented (see [Additional providers](#additional-providers-twitch-microsoft-steam-reddit)). That list is meant to be final; further providers are not planned.
- If the iOS app is ever published in the App Store with third-party logins, Apple's review guidelines (4.8, "Login Services") require an additional privacy-friendly login option. Keeping guest mode fully playable and asking for no e-mail at any provider is the intended way to meet that; it has to be checked against the guidelines at that time.
- **The display name is chosen in the app**, not taken from the provider profile, so the real name from Google / GitHub is never stored or shown. The field in the login sheet is checked **before** the provider hop (`POST /auth/nickname`: lobby name rules plus the unique index) and again when the login starts, so a name clash does not surface after the OAuth round trip. A returning account keeps its registered name whatever was typed.

#### Flow
- Authorization Code flow with **PKCE**; the server is the OAuth client and holds the client secrets (environment variables, never in the app).
- The provider redirects back to the server's callback; the server exchanges the code, reads the user id and discards the provider's access token right away (it is not needed afterwards).
- **Web build (redirect flow):** the client sends the page to `https://<server>/auth/<provider>/start?return=<web origin>&nickname=<chosen>`; the callback redirects back to that origin with a short-lived one-time code that the app trades for a session token over HTTPS.
- **App shells (polling flow, native and Electron):** a WebView has no URL that the browser could return to, so the app posts `POST /auth/attempt` with `{ provider, nickname }`, which answers `{ id, url }` — the provider URL for the system browser (Capacitor `Browser` plugin; Electron falls back to `window.open`) plus an attempt id that never appears in a browser URL. Meanwhile the app polls `GET /auth/attempt/<id>` every 2 s: `pending`, then `done` with the session token (readable once), or `failed` with the reason. The window the player is left with only shows the "you can close this" page (`GET /auth/done`).
- **Session token:** a random opaque token (stored hashed on the server) or a signed token with a short lifetime plus refresh; stored in the app's local storage. In `hello` the client sends either nothing (guest) or the session token.
- **Hardening of the flow** (OAuth 2.0 Security Best Current Practice, RFC 9700):
  - Library: **`openid-client`** (OpenID-certified, maintained, no dependencies) for Google / Twitch / Microsoft (OIDC with discovery, ID token signature, `iss` / `aud` / `exp` / `nonce` checks) and for GitHub / Discord / Reddit (plain OAuth 2.0 with a manually configured authorization server). No hand-written token parsing. The one exception is Steam, which speaks OpenID 2.0 (not OpenID Connect) and is not covered by `openid-client`; its small verifier is described under [Additional providers](#additional-providers-twitch-microsoft-steam-reddit).
  - `state` (CSRF) and PKCE `code_verifier` are random per attempt, stored server-side for at most 10 minutes and used once; OIDC additionally checks `nonce`. Redirect URIs are registered exactly at each provider (no wildcards), and the callback only accepts the provider it started.
  - **No custom URL scheme** (`pkmbattle://…`) for the return to the app: any other app can register the same scheme and catch the code. Android App Links / iOS Universal Links would need a verified file (`assetlinks.json` / `apple-app-site-association`); the shell polling flow above avoids the question entirely, because the browser never returns to the app: the attempt id stays inside the app, and the token is only ever read over HTTPS from an API response. The attempt id is 256 bit random, single use and dropped after 10 minutes; the one-time code of the redirect flow is bound to the attempt by PKCE and single use.
  - The one-time code is 256 bit random, valid for 60 seconds, single use. The session token is 256 bit random (`crypto.randomBytes(32)`), only its SHA-256 hash is stored, it expires after 30 days without use, is replaced on every login and deleted on logout and account deletion.
  - Tokens never travel in URLs (nginx would log them): the session token goes in the `hello` message over the established `wss://` connection; the one-time code is posted in the request body.
  - On native platforms the session token is stored in the Android Keystore / iOS Keychain (secure-storage plugin) instead of plain local storage; in the web build `localStorage` is the accepted compromise (no third-party scripts on the page, strict CSP).
- One account can link several providers (e.g. GitHub on the desktop, Google on the phone); linking happens while already signed in.
- **Implemented (Login API):** `server/src/auth/` (`providers.ts`, `oauth-service.ts`, `jwt.ts`, `session-service.ts`, `user-service.ts`, `registered-names.ts`) and `server/src/http/auth-api.ts` with `/auth/providers`, `/auth/nickname`, `/auth/<provider>/start`, `/auth/<provider>/callback`, `/auth/session`, `/auth/me`, `/auth/logout`, `/auth/account`, `/auth/attempt`, `/auth/attempt/<id>`, `/auth/done`. The app side is `src/app/core/auth/auth.service.ts` plus the "Anmelden / Konto" sheet in the online lobby; it picks the redirect or the polling flow per platform (`Capacitor.isNativePlatform()`).
- **Signed in, in the lobby:** the session token travels in the WebSocket `hello`, the server resolves it to the account and lists the player with the account's nickname (`guest: false`, badge "Konto"). Registered nicknames are reserved: a guest cannot take one, and a signed-in player cannot rename themselves in the lobby (the name belongs to the account).
- **Still open:** the session token sits in `localStorage` on native platforms too (Keystore / Keychain via a secure-storage plugin is the plan), and linking several providers to one account is not implemented yet.

#### Additional providers: Twitch, Microsoft, Steam, Reddit
Twitch, Microsoft and Reddit are implemented; they fit the existing provider table (`ProviderDefinition` in `server/src/auth/providers.ts`: endpoints, scope, PKCE flag, user-info parser). Steam does not and gets its own small code path — still concept only, not implemented yet. All four are free for the developer; together with Google, GitHub and Discord that is the complete provider list. Each provider is switched on only when its credentials are set (`<PROVIDER>_CLIENT_ID` / `<PROVIDER>_CLIENT_SECRET`; Steam needs none), so `/auth/providers` and the login sheet only list what is configured. The `AuthProvider` union and the `provider` column grow by `'twitch' | 'microsoft' | 'steam' | 'reddit'` (all fit the 16 characters).

| | Twitch | Microsoft | Steam | Reddit |
|---|---|---|---|---|
| Protocol | OIDC | OIDC | **OpenID 2.0** | OAuth 2.0 (no OIDC) |
| Registration | app in the Twitch developer console (needs 2FA on the developer account) | app registration in a free Microsoft Entra tenant | none (no client id, no secret) | app at `reddit.com/prefs/apps`, **approval by Reddit required** |
| Authorize | `https://id.twitch.tv/oauth2/authorize` | `https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize` | `https://steamcommunity.com/openid/login` | `https://www.reddit.com/api/v1/authorize` |
| Token | `https://id.twitch.tv/oauth2/token` | `…/consumers/oauth2/v2.0/token` | — (direct verification instead) | `https://www.reddit.com/api/v1/access_token` (HTTP Basic) |
| User info | `https://id.twitch.tv/oauth2/userinfo` | `https://graph.microsoft.com/oidc/userinfo` | — (id is in the response) | `https://oauth.reddit.com/api/v1/me` |
| Scope | `openid` | `openid` | — | `identity` |
| PKCE | no (not documented; `state` + `nonce` protect the flow) | yes | no (own `state` in `return_to`, see below) | no (`state` protects the flow) |
| Stored id | `sub` (numeric Twitch user id) | `sub` (pairwise: unique per app, not the global account id) | SteamID64 (17 digits) | `id` (base36, without the `t2_` prefix) |
| E-mail | only with `user:read:email`, which is not requested | only with `email` scope, not requested | **never sent** (OpenID 2.0 has no claims) | not part of `identity` |

**Twitch**
- Twitch is an OIDC provider (discovery at `https://id.twitch.tv/oauth2/.well-known/openid-configuration`). With scope `openid` alone the ID token and the userinfo answer carry only `sub` plus the login name, which is ignored (the display name is chosen in the app).
- Redirect URIs must be HTTPS (only `http://localhost` is allowed for development); up to 10 per app, so dev and production share one app.
- The access token is discarded right away as for every provider. Twitch expects apps to revoke tokens they no longer need; the server calls `POST https://id.twitch.tv/oauth2/revoke` after reading the id (best effort, a failure does not fail the login).

**Microsoft (personal accounts)**
- Only personal Microsoft accounts (Outlook, Xbox, Skype): the app registration uses "Personal Microsoft accounts only" and the `consumers` endpoint. Work / school accounts (`common` / `organizations`) are left out on purpose: with `common` the ID token's issuer contains the user's tenant id, so the fixed `iss` check of `openid-client` would need a per-tenant exception, and school accounts would bring admin consent questions for no gain.
- Issuer of the `consumers` endpoint: `https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0` (the fixed tenant id of personal accounts); discovery and ID token checks run through `openid-client` as for Google.
- `sub` is pairwise per app registration. That is fine (and privacy-friendly) as long as the app registration is never replaced: a new registration would give every user a new `sub` and orphan their accounts. The client id therefore belongs to the server configuration that is backed up, and a client secret is renewed on the existing registration (secrets expire after at most 24 months; note the date in the operations notes).
- Registering apps needs a directory: Microsoft no longer allows app registrations outside a tenant. A free Azure / Entra account provides one; it costs nothing, but its sign-up may ask for a payment method for identity verification.

**Steam (OpenID 2.0, not OAuth)**
- Steam offers no OAuth for third-party logins, only **OpenID 2.0** ("Sign in through Steam"). There is no client registration, no client id / secret, no access token, no scopes and no claims: the answer only proves which Steam account signed in. **There is no e-mail and no profile data at all**, which suits the "no e-mail stored" rule without any scope choice. A Steam Web API key would only be needed to read the profile (name, avatar), which the server does not do, so none is configured.
- Flow: the server redirects to `https://steamcommunity.com/openid/login` with `openid.ns=http://specs.openid.net/auth/2.0`, `openid.mode=checkid_setup`, `openid.claimed_id` and `openid.identity` both `http://specs.openid.net/auth/2.0/identifier_select`, `openid.realm=<public server URL>` and `openid.return_to=<public server URL>/auth/steam/callback?state=<state>`. The same callback, attempt store and polling / redirect flows as for the OAuth providers are used, so the app sees no difference.
- Verification in the callback (own code, `server/src/auth/steam-openid.ts`, because `openid-client` does not speak OpenID 2.0):
  - `openid.mode` is `id_res`, `openid.op_endpoint` is exactly `https://steamcommunity.com/openid/login`, `openid.return_to` matches the URL the server sent (incl. `state`), and `state` belongs to a pending attempt (single use, 10 minutes, as for OAuth).
  - `openid.claimed_id` and `openid.identity` are equal and match `^https://steamcommunity\.com/openid/id/(\d{17})$`; the 17 digits are the stored SteamID64.
  - The signature is checked by Steam itself: the server posts all received `openid.*` fields back to the endpoint with `openid.mode=check_authentication` (server to server, HTTPS) and accepts only an answer containing the line `is_valid:true`. Without this step anybody could forge a callback.
  - `openid.response_nonce` is remembered for 10 minutes and rejected when seen again (replay guard on top of the single-use `state`).
- PKCE does not exist in OpenID 2.0; the `state` in `return_to` plus the direct verification take its place.
- Steam's branding rules ask for the official "Sign in through Steam" button image; the login sheet uses it for this provider.

**Reddit (OAuth 2.0, approval needed)**
- Plain OAuth 2.0 with scope `identity` and `duration=temporary` (no refresh token is issued, the access token expires after an hour and is discarded right away anyway). The user id comes from `GET https://oauth.reddit.com/api/v1/me` (`id`, base36); the username is ignored.
- The token request authenticates the client with **HTTP Basic** (`client_id:client_secret`), not with fields in the body, so the provider table needs a flag for the token-endpoint auth method (`client_secret_basic` vs. `client_secret_post`). Reddit also rejects requests without a unique, descriptive `User-Agent` (`<platform>:<app id>:<version> (by /u/<developer>)`), which goes into both the token and the user-info request.
- **Approval:** since Reddit's Responsible Builder Policy (November 2025), new apps can no longer be created self-service; the developer has to request access and wait for Reddit to approve it. Reddit is therefore the last of the four and stays switched off (no credentials, not listed) until the approval exists. If it is refused, the other providers are unaffected.
- The free Data API tier (100 requests per minute per OAuth client) is far more than a login needs: one token request and one `me` request per sign-in.

**Order of implementation:** Twitch and Microsoft first (OIDC, only new table entries plus `openid-client` discovery), then Steam (own verifier, own tests: forged callback without `check_authentication`, wrong `op_endpoint`, foreign `claimed_id` host, replayed nonce), Reddit last once approved. Each new provider gets the same tests as the existing ones (state / PKCE mismatch rejected, only provider + user id end up in the database) and a line in the privacy notes.


#### What is stored
With accounts the server needs persistent storage for the first time; it goes into the database (SQLite via Drizzle for now, see [Server](#b-server-server-new-separate-package)).
