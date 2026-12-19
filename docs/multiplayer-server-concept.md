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

- **Apple is not available for now.** "Sign in with Apple" can only be configured with a membership in the paid Apple Developer Program (currently 99 USD per year), and there is none for this project. Apple therefore stays out of the first version and is only an option if that membership is ever taken out (it would also be required to publish the iOS app in the App Store at all). Only providers that cost nothing are used: Google, GitHub and Discord in v1; Twitch, Microsoft, Steam and Reddit as the second step (see [Additional providers](#additional-providers-twitch-microsoft-steam-reddit)). That list is meant to be final; further providers are not planned.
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
Concept only, not implemented yet. All four are free for the developer; together with Google, GitHub and Discord that is the complete provider list. Three of them fit the existing provider table (`ProviderDefinition` in `server/src/auth/providers.ts`: endpoints, scope, PKCE flag, user-info parser); Steam does not and gets its own small code path. Each provider is switched on only when its credentials are set (`<PROVIDER>_CLIENT_ID` / `<PROVIDER>_CLIENT_SECRET`; Steam needs none), so `/auth/providers` and the login sheet only list what is configured. The `AuthProvider` union and the `provider` column grow by `'twitch' | 'microsoft' | 'steam' | 'reddit'` (all fit the 16 characters).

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
- `users` (in the concept `accounts`): `id`, `nickname`, `nickname_folded`, `auth_provider`, `auth_provider_id`, `created_at`, `last_login_at`. The nickname is **unique**: a unique index on `nickname_folded` (`foldName`: NFKC, confusable fold, lower case) rejects "Ash", "ASH" and the Cyrillic look-alike as one name. The index is the guard (a concurrent sign-up cannot slip past it); `UserService.create` additionally pre-checks so callers get a typed `NicknameTakenError` instead of a driver error.
- `identities` (later, when providers are linked): `id`, `user_id` (→ `users`, `on delete cascade`), `provider`, `provider_user_id`, `created_at`; unique on (`provider`, `provider_user_id`). Until then the same pair sits on `users` with a unique index.
- `sessions`: `id` (JWT `jti`), `user_id` (→ `users`, `on delete cascade`), `created_at`, `expires_at`, `revoked_at`. The token is a signed JWT; the row makes it revocable.
- Later features attach to the user id (see below). No e-mail, no real name, no provider tokens, no profile pictures.

#### What the login is for
Login is optional and never required to play. It only unlocks features that need a stable identity across rooms and devices, for example: a reserved display name, a friends list / "invite friend" instead of room codes, a match history and statistics, online tournaments with a persistent bracket, and later a cloud backup of teams and run saves. As long as none of these exist, the login mode is not built; guest mode covers all battle modes.

#### Privacy
- The provider user id is still personal data (pseudonymous) under the GDPR, so the privacy notes name the providers, the stored fields and the purpose.
- **Delete account** in the app removes the account, all identities and sessions immediately. Accounts without a login for e.g. 24 months are deleted automatically.
- No tracking, no data passed on; the providers only learn that the user signed in to this app.

## Statistics
The server collects statistics from the battles it runs: **wins and losses per player and mode**, and **how often Pokémon, moves, held items and bag items are used**, from which it builds **rankings of the most popular ones per mode**, plus a **ranking of the modes themselves** (which modes and formats are played most).

### What is counted
| Statistic | Key | Counters |
|---|---|---|
| Player results | account, season, mode, format | battles, wins, losses, draws, forfeits |
| Pokémon | month, mode, format, species | in a team, sent out (took part in the battle), on the winning side |
| Moves | month, mode, format, move | times used (each successful or failed use of the move counts once; multi-turn moves once per selection) |
| Held items | month, mode, format, item | carried in a team, on the winning side, triggered (e.g. Leftovers healed, berry eaten) |
| Bag items | month, mode, format, item | times used (Trank, Beleber, …; only in modes that allow the bag) |
| Battles / modes | month, mode, format, source | number of counted battles (also the denominator for percentages), number of player slots, sum of turns and of battle minutes (for the average length) |

"Mode" is the online mode (`pvp-1v1`, `pvp-2v2`, `coop`, `coop-run`, `tournament`, `minigame`; for `minigame` the minigame id takes the place of the format, and only the "Battles / modes" and player results rows apply, see [G. Minigames online](#g-minigames-online)), plus whether it was a random battle or a room (`source: 'random' | 'room'`), so the random battle rankings can be shown separately.

### How it is collected
- **Only on the server, only from the authoritative battle.** A `StatsCollector` per battle listens to the engine's events (the same stream the clients get: switch-in, move used, item triggered, bag item used, result) and keeps the counters in memory during the battle. Clients never send statistics; local / LAN battles do not count.
- **Aggregated, no raw data:** at the end of the battle the collector writes its counters in **one transaction** as increments into the aggregate tables (`insert … on conflict (…) do update set use_count = use_count + excluded.use_count`, Drizzle `onConflictDoUpdate`). There is no table of individual battles, moves or teams; one battle adds a few dozen rows of increments.
- **Exactly once:** the battle id goes into `recorded_battles` in the same transaction (primary key), so a retry after a database error cannot count a battle twice. These rows hold nothing but the id and a timestamp and are deleted after 30 days.
- **What counts:** only battles that reached a result. A battle ended by a disconnect after the grace period counts as a forfeit (loss for the one who left, win for the other). Battles that end in the first turn by forfeit, and battles in which the same account / client sits on both sides, are not counted for player results (protection against farming wins); usage counters still count them, unless the battle lasted less than 2 turns.
- **NPC sides** (coop vs NPC, NPC slots in tournaments) are not counted for Pokémon / move / item usage, so the rankings show what *players* choose. The players' results against the NPC count (mode `coop`, win / loss).
- **Guests vs logged-in players:** battles of guests count toward the **anonymous usage statistics** (Pokémon, moves, items) like everyone else's. **Wins and losses** are only kept for logged-in players, because a guest has no stable identity; a guest sees the results of the current session only (in memory, gone after leaving).
- Writing the statistics never delays the battle: it runs after the result has been sent; if the database is down, the counters are logged as `[WARN]` and dropped (statistics are not worth blocking or queueing for).

### Periods and seasons
- Usage counters are stored **per calendar month** (`month` = first day of the month, `date`). Any period is a sum over months: **current month**, **current season**, **all time**.
- **Seasons** are defined in a small `seasons` table (e.g. one per quarter: "Saison 1 · Winter 2027"), each with a start and end month; switching to a new season needs no data migration, only a new row (added by a migration, see the migration rule).
- Player results are stored **per season** (`season_id`); "all time" is the sum over seasons. A season ranking of players by wins (a ladder) can be built on that later, together with the skill rating.

### Tables (PostgreSQL, snake_case, created by migrations)
```
seasons                (id serial pk, name, starts_on date, ends_on date)
player_mode_stats      (account_id → accounts on delete cascade, season_id → seasons, mode, format, source,
                        battle_count, win_count, loss_count, draw_count, forfeit_count, updated_at;
                        pk (account_id, season_id, mode, format, source))
battle_counts_monthly  (month, mode, format, source, battle_count, side_count, player_count, turn_sum, duration_sec_sum;
                        pk (month, mode, format, source))
species_usage_monthly  (month, mode, format, source, species_id, team_count, sent_out_count, win_count;
                        pk (month, mode, format, source, species_id))
move_usage_monthly     (month, mode, format, source, move_id, use_count;                 pk (…, move_id))
held_item_usage_monthly(month, mode, format, source, item_id, team_count, win_count, trigger_count; pk (…, item_id))
bag_item_usage_monthly (month, mode, format, source, item_id, use_count;                 pk (…, item_id))
recorded_battles       (battle_id uuid pk, recorded_at timestamptz)
```
- Ids are the same ids the app uses (`species_id` = Showdown id such as `charizard`, `move_id`, `item_id`); German names come from the app's own tables when displaying, so the database holds no texts.
- All counters are `integer not null default 0` (`bigint` for `use_count` of moves). The primary keys double as the indexes for the ranking queries (`month` first, so a period is a range scan).
- The tables are added with the statistics feature in their own Drizzle migration (`drizzle-kit generate` → e.g. `0002_statistics.sql`), reviewed like code; a later change (new counter column) is a new migration.

### Rankings and display
- **Ranking query** (example: most popular Pokémon in PvP 1 vs 1 singles this season): sum `team_count` over the months of the season, divide by the summed `side_count` of `battle_counts_monthly` → **usage in %** of all teams; also the win rate (`win_count / team_count`). Order by usage, top 50. The same query shape serves moves (uses per battle), held items and bag items.
- **Mode ranking:** `battle_counts_monthly` summed over the period and grouped by mode and format (optionally split into random battle / room): number of battles, **share of all battles in %**, number of players, average length (turns, minutes), and the trend compared with the previous month. Example: "PvP 1 vs 1 · Einzel 46 % · Koop vs NPC · Doppel 21 % · …". It is computed from the same table that serves as denominator for the other rankings, so it needs no extra counters.
- Entries with very few battles are hidden from rankings (e.g. fewer than 20 teams in the period), so one player's team does not top a near-empty mode.
- **Delivery:** `GET /api/stats/{kind}?mode=…&format=…&source=…&period=month|season|all` (`kind` = `modes` / `pokemon` / `moves` / `held-items` / `bag-items`; `modes` ignores the `mode` / `format` filters) returns the top list as JSON. Public, read-only, no player data; the server caches each result in memory for 5 minutes and nginx may cache it too (`Cache-Control: max-age=300`). Parameters are validated with Valibot (only known modes / periods). A player's own results come over the authenticated WebSocket (`myStats` request → `myStatsResult { seasons: … }`).
- **In the app:** a page **"Statistiken"** in the online menu with tabs **Modi · Pokémon · Attacken · Items · Beutel** ("Modi" shows the mode ranking as a list with a share bar per mode / format), filters for mode, format, random battle / rooms and period (Diesen Monat · Saison · Gesamt). Each row: rank, sprite or item icon, German name, usage in %, win rate, and a small trend arrow compared with the previous month. A **"Meine Bilanz"** card shows the own wins / losses per mode and season (logged-in players; guests see the session only and a hint that logging in keeps the record).
- Other players' results are not shown publicly in the first version (a profile with win counts or a public ladder would be an opt-in later).

### Privacy and deletion
- The usage tables contain **no personal data**: no account, no IP, no team as a whole, only counters per month and id. They are kept indefinitely.
- `player_mode_stats` is personal (linked to the account). It is deleted together with the account (`on delete cascade`, part of "Konto löschen"), and it is listed in the privacy notes (purpose: show the player their own record). Nothing else about a player's battles is stored.
- A player can reset their own record ("Bilanz zurücksetzen"), which deletes their `player_mode_stats` rows; the anonymous usage counters stay, because they cannot be traced back to anyone.

## Security and abuse
The server is reachable from the internet, so the client is never trusted:
- **Validation** (details in [Anti-cheat and integrity](#anti-cheat-and-integrity)) as in the local host: teams through `sanitizeMon`, `knownItemId`, learnset legality, ≤ 6 Pokémon; commands only from the engine's `options`; requests only answered by the seat they belong to.
- **Limits:** maximum message size (e.g. 64 KB of MessagePack; the decoder gets the same limits for string, array and map lengths, so a small hostile packet cannot claim huge allocations), messages per second per connection, rooms per IP, idle rooms closed after 10 minutes, finished rooms after 2 minutes.
- **Names:** length limit, control characters stripped; they are only shown to the other players in the same room.
- **Transport:** `wss://` only (required by browsers on https and by iOS App Transport Security). TLS ends at the existing global nginx reverse proxy on the VPS (Let's Encrypt certificates, e.g. via certbot); see [Docker image](#docker-image).
- **Origin check** for browser connections (only the app's own web origin and the Capacitor origins).
- **Per-viewer battle data:** `snapshot` and the `BattleView` patches are filtered per receiving seat (unrevealed held items, bench details), closing the open point from the local concept.
- **WebSocket server settings:** `new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false })`. The `ws` default for `maxPayload` is 100 MiB, so it must be set explicitly; with compression off there is no decompression bomb. A connection that sends no valid `hello` within 10 seconds is closed; at most e.g. 8 open connections per IP and a global connection cap protect against exhaustion; `ping` / `pong` closes dead sockets.
- **Decoded data is never used directly:** after MessagePack decoding only the Valibot output (a fresh object with known keys) is passed on; keys like `__proto__` / `constructor` never reach `Object.assign` or spreads (no prototype pollution).
- **Database access:** only through Drizzle's parameterised queries; `sql.raw` with user input is forbidden (lint rule). The server connects with its own PostgreSQL role (owner of its database, **not** superuser, no `CREATEROLE` / `CREATEDB`); the `postgres` superuser password is only used for manual administration. PostgreSQL is not reachable from outside the stack (internal network).
- **Secrets:** `.env` files on the VPS with `chmod 600`, owned by the deploy user, never in the repo or in the image; the image is scanned for accidental secrets in CI.
- **Log injection:** user-controlled strings (names, rejection reasons) have control characters and line breaks stripped before they are logged, so a name cannot forge an extra `[ERROR]` line.
- **Privacy:** in guest mode no persistent storage of names or teams (the login mode stores only what is listed in [Login modes](#login-modes)). Logs keep IP addresses only briefly (e.g. 7 days) or truncated. The legal notes in the app get a short section on the online mode.

## Anti-cheat and integrity
**Principle: the server is authoritative, the client only sends intentions.** A client says "I want to use move 2 on target 1" or "this is my team"; it never sends results (damage, HP, hits, crits, status, who won). The server checks every intention against its own state and computes everything itself. So the protection against manipulation *is* the validation on the server; there is nothing extra to secure in the data the client sends.

What does **not** help: signing or encrypting messages on the client. The key would have to ship inside the app, and anyone who can modify the app can read it and sign whatever they like. Obfuscation and "secret" checksums only cost time. TLS protects the connection against third parties, not against the player at the other end.

The layers, from outside in:
1. **Transport:** `wss://` only (TLS at the global nginx); nobody between the player and the server can read or change packets.
2. **Identity:** guests are bound to their seat by the random `resumeToken`, logged-in players by their session token (see [Login modes](#login-modes)); a connection can only act for its own seat.
3. **Limits:** message size, messages per second, rooms per IP (see [Security and abuse](#security-and-abuse)); the MessagePack decoder has the same length limits.
4. **Message schema:** after decoding, every message is checked against a schema before any code looks at it, with **[Valibot](https://valibot.dev/)** (small and tree-shakable, so the same schemas can also run in the app; `zod` would work the same way). The schemas live next to `protocol.ts` and are derived from the protocol types: unknown message types, missing or extra fields, wrong types, strings that are too long are rejected. Extra fields are dropped, never passed on.
5. **Phase and turn checks:** a message is only accepted in the phase it belongs to (`setTeam` only in the lobby and before `ready`, `command` only while a request for that seat is open, with the matching `requestId`), and a command must be one of the `options` the engine offered for that slot (move with PP left, not disabled / taunted / locked, a valid target for the move's target type, a switch only to a healthy bench Pokémon). Anything else is answered with an error and ignored; the battle does not change.
6. **Randomness only on the server:** the engine's seeded `rng` lives on the server; the seed is never sent to clients (not even after the battle, while a rematch could reuse it). Accuracy, crits, damage rolls, secondary effects, speed ties and NPC choices are all rolled there.
7. **Team legality (below):** the most important check, because a team is the only larger piece of data a client sends.

### Team validation on the server
Teams are validated **once, when they arrive** (`setTeam`, room creation, run upload), with the existing data from the repo, and the server then only ever uses its own validated copy. Today's `validateTeam` (`core/multiplayer/team-validation.ts`) already covers most of it; for the server it becomes strict:
- **Species:** must exist in the Gen 6 dex (`@pkmn/sim`, `Dex.forGen(6)`) and be within the app's species scope (Gen 1–6); no formes or species the team builder does not offer.
- **Moves:** 1–4 moves, no duplicates, every move known in the Gen 6 dex **and learnable by the species**. "Learnable" means **every way of learning a move**:
  - level-up and moves learned on evolution,
  - TMs and HMs (TM / VM),
  - move tutors,
  - breeding (egg moves),
  - event moves,
  - moves of every pre-evolution (Glurak may use what Glumanda or Glutexo can learn),
  - in any generation, as long as the move itself is a Gen 1–6 move the engine supports (so a move a species only gets by TM in a later game still counts); Farbeagle (Sketch) may use every supported move.

  Source: the learnset table the team builder already uses, `public/assets/data/learnsets-gen6.json` (built by `scripts/build-team-data.mjs` from the `@pkmn/sim` learnsets with exactly these rules; read through `DexDataService.legalMoves` in the app and the `DexSource` interface with `fs` on the server). So the server accepts exactly what the team builder offers, no more and no less. Combinations are not checked (e.g. two egg moves that no single parent could pass on together, or an event move together with an egg move), matching the app; that would need the full `@pkmn/sim` team validator and is out of scope. Cups with stricter move rules (Natural Cup: `learnsets-natural-gen6.json`, level-up / evolution moves only) check against that table instead.
- **Ability:** must be one of the species' abilities (slot 1, slot 2 or hidden; `speciesAbilities` / `knownAbilityId` in `core/models/ability.model.ts`, based on the `@pkmn/sim` species data). Today `sanitizeMon` silently replaces an unknown ability with the default; the server instead **rejects** the team, because a wrong ability can only come from a modified app.
- **Item:** a known item from the app's item table (`knownItemId`); item rules of a cup (e.g. no duplicate items, if a cup has that rule) apply on top.
- **Nature:** one of the 25 natures (`knownNatureId`).
- **Level, EVs, IVs:** the app's team model has none of these: every Pokémon fights at level 100 and stats are computed from the species' base stats and the nature (see `core/models/nature.model.ts`). The server therefore **ignores** any level / EV / IV / stat fields a client sends and computes stats itself with the same `damage-calc` / `toBattlePokemon` code. If EVs or IVs are ever added to the team builder, the same rule extends: IVs 0–31, EVs 0–252 per stat and ≤ 510 in total, checked here.
- **HP, status, PP:** never taken from the client. Every battle starts with full HP and PP; in coop runs the carried state comes from the run state the server validates (see below), not from the battle messages.
- **Names:** nickname length limit, control characters stripped (as for player names).
- **Team size and format rules:** ≤ 6 Pokémon, and the mode's limits (e.g. 3 per player in coop runs).
- **Cup rules:** for online cups or tournaments with a ruleset, the server runs the same `CupRuleset.issues(team, …)` from `core/cups/` that the app shows in the team picker (evolution stage, legendary cap, species clause, region dex, …). The app shows the problems before joining, the server enforces them; both use one implementation, so they cannot disagree.
- **Coop run uploads:** the uploaded run state (`TrainerRunService` save) is checked like a team (members, moves, abilities, items), plus plausibility of the carry: HP between 0 and the computed max HP, PP within the move's max PP, a known status, a stage index within the run. It is still only as trustworthy as the creator's device (see [Server](#b-server-server-new-separate-package)); runs that should count for a leaderboard have to be played completely on the server.

All of this is pure TypeScript without Angular (as `team-validation.ts` already is), so the local host and the server run the same checks, and the error texts (German) can be shown in the lobby.

### Validation in the app (early feedback)
The same validator also runs **locally in the app**, so a player learns about an illegal team long before joining a room:
- **On import:** `parseImportFile` (`core/models/team-transfer.model.ts`, used by the team builder) today only runs the sanitizer (`sanitizeTeamBody`), which silently drops or replaces what it does not know. It additionally runs the shared validator on every imported team: moves outside the learnset (all learn methods as defined above), abilities that do not fit the species, unknown items / natures, duplicate moves, too many Pokémon. The import dialog lists the problems per team and Pokémon in German ("Glurak kann Surfer nicht erlernen", "Pummeluff kann die Fähigkeit Bedroher nicht haben"); the player can import the team anyway and fix it in the team builder, but an illegal team is marked as such.
- **In the team builder and when choosing a team:** saved teams show the same marker, and the "Online" lobby and cup / tournament team pickers refuse an illegal team with the validator's reasons before anything is sent. Cup rules use `CupRuleset.issues` exactly as the cup team pick does today.
- **One implementation:** app and server import the same module (team-validation plus `core/cups/`), with the learnset table from the same generated `learnsets-gen6.json` (app: `DexDataService`, server: `DexSource` with `fs`). There are no separate client rules that could drift.
- **The server stays the authority.** The local check is only for convenience; a modified app can skip it, so the server always validates again and its result wins. If app and server ever disagree (e.g. an older app with an older learnset table), the server's reason is shown, and the protocol version check makes such cases rare. Specs feed it illegal teams (move not in the learnset, wrong ability, duplicate moves, unknown item, 7 Pokémon, cup violations, extra stat fields) and expect a rejection with the right reason.

## Hosting and operations

- One small VPS (1 vCPU, 1–2 GB RAM, a few euros per month) is plenty: a battle turn is a few milliseconds of CPU, and an idle room costs almost nothing. One Node.js process can handle hundreds of parallel rooms.
- **Memory estimate** (rough, to be checked with `docker stats` once the server runs):

| Part | Idle | Under load | Notes |
|---|---|---|---|
| Node.js server | ~80–150 MB | + a few hundred KB per running battle | Node runtime ~40–50 MB, plus the Gen 6 dex from `@pkmn/sim` and the generated JSON (learnsets, moves, species) kept in memory. 100 parallel battles ≈ +30–50 MB. |
| PostgreSQL 18 (lean settings) | ~50–100 MB | ~100–150 MB | Dominated by `shared_buffers` (64 MB) plus a few MB per connection; the database itself stays tiny (accounts, sessions). |
| **Stack total** | **~150–250 MB** | **~200–350 MB** | plus the global nginx (~10–20 MB) and the OS |

  A VPS with **1 GB RAM is enough**; 2 GB leave room for other stacks, `pg_dump`, image pulls during deploys and the page cache.
- Deployment: Docker image based on Alpine (`node:26-alpine`, see [Docker image](#docker-image)), `docker compose` with the server and a PostgreSQL container (`postgres:18-alpine`, data on a volume, only reachable inside the stack's internal network), behind the global nginx that already runs on the VPS and is reached through an external Docker network. A nightly `pg_dump` is kept for a few days as a backup. A GitHub Actions workflow builds the image, pushes it to the GitHub Container Registry (`ghcr.io`) and deploys on a tag.
- Monitoring: `/healthz` endpoint, a simple uptime check, and structured log lines per room (created, started, finished, errors; see [Logging](#logging)).
- Scaling beyond one process is not planned. If it is ever needed, rooms can be pinned to processes by room code; there is no shared state between rooms.

### Docker image
`server/Dockerfile`, built from the **repository root** (`docker build -f server/Dockerfile .`), because the server bundles the shared engine from `src/app/core/` and reads the generated dex data from `public/assets/data/`. `server/Dockerfile.dockerignore` (picked up by BuildKit) keeps `node_modules`, `android/`, `ios/`, `www/`, sounds, sprites and other app assets out of the build context; the root `.dockerignore` is shaped for the web client image (root `Dockerfile`, nginx:alpine), which needs those assets.

```dockerfile
# syntax=docker/dockerfile:1

# ---- 1. build: install all deps, bundle server + shared engine with esbuild ----
FROM node:26-alpine AS build
WORKDIR /app
# root manifest (for the shared engine's deps such as @pkmn/sim) and the server's own
COPY package.json package-lock.json ./
COPY server/package.json server/package-lock.json ./server/
RUN npm ci --ignore-scripts \
 && npm ci --prefix server
COPY tsconfig.json ./
COPY src/app/core ./src/app/core
COPY server ./server
# type check, then one ESM bundle; npm packages stay external (installed in stage 2)
RUN npm run --prefix server typecheck \
 && npm run --prefix server build          # esbuild src/main.ts --bundle --platform=node --packages=external --outfile=dist/main.js

# ---- 2. deps: production dependencies only ----
FROM node:26-alpine AS deps
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# ---- 3. runtime: small, non-root, no build tools ----
FROM node:26-alpine
RUN apk add --no-cache tini
ENV NODE_ENV=production \
    PORT=8787 \
    LOG_LEVEL=info \
    DEX_DATA_DIR=/app/data
WORKDIR /app
COPY --from=deps  --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/server/dist ./dist
COPY --from=build --chown=node:node /app/server/drizzle ./drizzle
COPY --chown=node:node public/assets/data ./data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--enable-source-maps", "dist/main.js"]
```

- **Alpine, multi-stage:** the build stage has the dev dependencies (TypeScript, esbuild, drizzle-kit); the runtime image only holds the bundle, the production `node_modules` (`ws`, `pg`, `drizzle-orm`, `pino`, `@msgpack/msgpack`, `valibot`, `@pkmn/sim`, …; the server's `package.json` lists every package the bundled engine imports), the migrations and the dex JSON. Expected size well under 200 MB, most of it Node.js itself and `@pkmn/sim`.
- **Non-root:** runs as the `node` user that the official image already has; the files belong to it, nothing in the container needs root. In compose the container also gets `read_only: true` (pino writes to stdout, nothing is written to disk) and `cap_drop: [ALL]`.
- **`tini` as PID 1** forwards `SIGTERM` to Node and reaps zombies. On `SIGTERM` the server stops accepting connections, tells open rooms `serverShutdown` (clients show "Server wird neu gestartet") and closes the database pool before exiting; compose gives it `stop_grace_period: 30s`.
- **Health check:** busybox `wget` (part of Alpine, no curl needed) calls `/healthz`, which answers `200` only once migrations are applied and the database is reachable (when the login mode is on). Compose uses it for `depends_on: condition: service_healthy` and restarts an unhealthy container.
- **Migrations on start:** `main.ts` runs Drizzle's `migrate()` against `./drizzle` **before** it opens the port; if a migration fails, the process logs `[ERROR] [Database.migrate]` and exits, so the old container keeps running and the health check never turns green for the broken one. Migrations are never run from outside the image (see the migration rule above).
- **Configuration only through environment variables:** `DATABASE_URL`, `LOG_LEVEL`, `LOG_FORMAT`, `WIRE_FORMAT`, `ALLOWED_ORIGINS`, OAuth client ids and secrets. Secrets come from the compose `.env` file on the VPS (not in the repo, not in the image).
- **Versions are pinned:** `node:26-alpine` (Node.js 26 "Lithium", the active LTS line since October 2026; Node 24 is only in maintenance) and `postgres:18-alpine`, updated deliberately (Renovate PR), with the image digest pinned in the deploy workflow. See [Dependencies and security updates](#dependencies-and-security-updates).

`docker-compose.yml` on the VPS (sketch). The VPS already runs one **global nginx** (in its own container or compose stack) as the reverse proxy for all sites; it is attached to a Docker network `proxy` that is created once (`docker network create proxy`) and used by every stack as an **external** network. The battle server's stack therefore has no proxy of its own:

```yaml
name: pokemon-battle-server

services:
  server:
    image: ghcr.io/shadowsith/pokemon-battle-server:${SERVER_TAG}
    env_file: .env                      # DATABASE_URL=postgres://pbs:…@db:5432/pbs, OAuth secrets, …
    expose: ["8787"]                    # no published port: only nginx reaches it
    networks: [proxy, backend]
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    pids_limit: 128
    mem_limit: 384m
    memswap_limit: 384m                 # no swap: hit the limit → OOM kill → restart, instead of crawling
    environment:
      ALLOWED_ORIGINS: https://play.example.org
      NODE_OPTIONS: --max-old-space-size=256   # V8 heap below the container limit
    stop_grace_period: 30s
    depends_on:
      db: { condition: service_healthy }
    restart: unless-stopped

  db:
    image: postgres:18-alpine
    env_file: .env.db                   # POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB
    volumes:
      - pg-data:/var/lib/postgresql     # Postgres 18 images: mount the parent dir (PGDATA is /var/lib/postgresql/18/docker)
    networks: [backend]
    mem_limit: 256m
    memswap_limit: 256m
    shm_size: 128m                      # Docker's default /dev/shm (64 MB) is too small for parallel queries
    command:
      - postgres
      - -c
      - shared_buffers=64MB
      - -c
      - effective_cache_size=160MB
      - -c
      - work_mem=4MB
      - -c
      - maintenance_work_mem=32MB
      - -c
      - max_connections=20
      - -c
      - max_worker_processes=4
      - -c
      - max_parallel_workers_per_gather=0
      - -c
      - wal_buffers=4MB
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $$POSTGRES_USER -d $$POSTGRES_DB"]
      interval: 10s
      timeout: 3s
      retries: 5
    restart: unless-stopped

networks:
  proxy:
    external: true                      # shared with the global nginx, created outside this stack
  backend:
    internal: true                      # server ↔ db only, no route to the outside

volumes:
  pg-data: {}
```

- **Two networks:** the server sits in `proxy` (so nginx can reach it by its service name) and in `backend` (to reach the database). PostgreSQL is **only** in `backend`, which is `internal: true`: neither nginx, other stacks on the VPS nor the internet can reach port 5432. No container of this stack publishes a port; only the global nginx listens on 80 / 443.
- **Service name in the shared network:** other stacks are in `proxy` too, so the server gets a unique alias there (`networks: { proxy: { aliases: [pbs-server] } }`) if the name `server` could clash; the nginx block below uses that alias.
- **Memory limits:** the server gets 384 MB with the V8 heap capped at 256 MB (`--max-old-space-size`), so the remaining ~130 MB cover Node's own memory, buffers of open WebSockets and native modules; Postgres gets 256 MB. Without swap a container that exceeds its limit is killed by the kernel and restarted by `restart: unless-stopped`, which is easier to notice (`[ERROR]` in the log, health check) than a slowly swapping server. If `docker stats` shows the server near its limit under normal load, the limit is raised, not the heap alone.
- **Postgres settings** (for a database of a few MB and a server pool of at most 10 connections, `pg.Pool({ max: 10 })`): `shared_buffers` 64 MB (about a quarter of the limit), `effective_cache_size` 160 MB (only a planner hint, allocates nothing), `work_mem` 4 MB per sort / hash, `maintenance_work_mem` 32 MB for `VACUUM` / index builds, `max_connections` 20 (pool plus `pg_dump` and an admin session), parallel query off (pointless at this size, saves workers and shared memory). Worst case `shared_buffers` + 20 × `work_mem` stays well below 256 MB.
- **Postgres 18:** the official 18 images keep the data in a version-specific directory (`/var/lib/postgresql/18/docker`), so the volume is mounted on `/var/lib/postgresql`. That also makes later major upgrades (`pg_upgrade` next to the old directory) easier. The nightly backup runs `docker compose exec db pg_dump` from a cron job on the host.

nginx server block in the global proxy (sketch, e.g. `conf.d/pokemon-battle.conf`):

```nginx
# Upgrade only when the client asks for it (keeps plain HTTP requests such as /healthz working)
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl;
    http2 on;
    server_name play.example.org;

    ssl_certificate     /etc/letsencrypt/live/play.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/play.example.org/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    server_tokens       off;
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options    "nosniff" always;

    # OAuth endpoints: strict request rate per IP (zone defined in the http block:
    # limit_req_zone $binary_remote_addr zone=pbs_auth:10m rate=10r/m;)
    location /auth/ {
        limit_req zone=pbs_auth burst=5 nodelay;
        resolver 127.0.0.11 valid=10s;
        set $pbs_upstream http://pbs-server:8787;
        proxy_pass $pbs_upstream;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        # Docker's embedded DNS, so nginx resolves the container at request time
        # and does not fail to start while the battle server is down
        resolver 127.0.0.11 valid=10s;
        set $pbs_upstream http://pbs-server:8787;
        proxy_pass $pbs_upstream;

        proxy_http_version 1.1;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSockets stay open for a whole battle; the app pings every few seconds
        proxy_read_timeout  120s;
        proxy_send_timeout  120s;
        proxy_buffering     off;
        client_max_body_size 64k;       # same limit as the server's message size
    }
}

server {
    listen 80;
    server_name play.example.org;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://$host$request_uri; }
}
```

- `Upgrade` / `Connection` plus `proxy_http_version 1.1` are what make the WebSocket handshake pass through nginx; without them the connection falls back to plain HTTP and fails.
- `proxy_read_timeout` must be longer than the app's ping interval, otherwise nginx closes idle battles (default 60 s).
- The server takes the client IP from `X-Real-IP` / `X-Forwarded-For` **only** for connections coming from the proxy network (trusted proxy setting), for rate limits per IP and the log; a client cannot fake it by sending the header itself, because nginx overwrites it.

## Dependencies and security updates
Checked on 2026-12-07 (`npm view`, `npm audit`, Docker Hub). The server's `package.json` starts with these versions (caret ranges, exact versions in the lockfile):

| Package | Version | Use | Notes |
|---|---|---|---|
| Node.js | **26.x LTS** (`node:26-alpine`, 26.14 at the time of writing) | runtime | active LTS until October 2027, maintenance until April 2029 |
| `ws` | ^8.23.1 | WebSocket server | `maxPayload` set explicitly (see [Security and abuse](#security-and-abuse)) |
| `@msgpack/msgpack` | ^3.1.3 | wire format | decoder limits configured |
| `valibot` | ^1.6.0 | message schemas | |
| `pino` / `pino-pretty` | ^10.4.0 / ^13.2.0 | logging | |
| `drizzle-orm` | ^0.45.4 | ORM | 1.0 is in RC; switch when it is stable (it reworks `casing` and the migration folder, so it gets its own PR) |
| `pg` | ^8.23.1 | PostgreSQL driver | |
| `openid-client` | ^6.9.1 | OAuth 2.0 / OIDC | |
| `@pkmn/sim` | same version as the app | dex data | the app is on 0.10.x, 0.11.2 is current: app and server are upgraded together in one PR, because both must compute the same battles |
| `drizzle-kit` (dev) | ^0.31.11 | migrations | see audit result below |
| `esbuild` (dev) | ^0.28.2 | bundling | |
| `tsx` (dev) | ^4.23.15 | dev server | |
| `typescript` (dev) | same version as the app (5.9) | type check | TS 6.0 and 7.0 (native compiler) exist; the server follows the app when Angular supports them, because both compile the shared engine |
| PostgreSQL | **18** (`postgres:18-alpine`) | database | |

**Audit result** for this set: `npm audit --omit=dev` (everything that ends up in the image) reports **0 vulnerabilities**. With dev dependencies there are 4 moderate findings, all one advisory ([GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99), esbuild ≤ 0.24.2: its *development server* answers requests from any website) pulled in by `drizzle-kit` → `@esbuild-kit/esm-loader`. It does not apply here: drizzle-kit only runs `generate` locally and in CI, never starts an esbuild dev server, and is not in the runtime image. It is accepted and documented in the audit config; it disappears with drizzle-kit 1.0. `npm audit fix --force` must **not** be used for it (it would downgrade drizzle-kit to 0.18).

**Rules for keeping dependencies current and safe:**
- **Lockfile always:** `server/package-lock.json` is committed; CI and the Dockerfile only use `npm ci` (never `npm install`), with `--ignore-scripts` so that no install script of a dependency runs during the build.
- **Few dependencies:** every new runtime package needs a reason in its PR (no frameworks, no utility libraries for things Node has built in, e.g. `crypto.randomUUID`, `fetch`, `node:test`).
- **Renovate** (preferred over Dependabot, because it groups updates and also updates Dockerfile / compose images and their digests): weekly PRs, patch and minor updates of dev dependencies grouped and auto-merged when CI is green; runtime packages, Node / Postgres images and major versions always as a reviewed PR. `minimumReleaseAge: "3 days"`, so a freshly published (possibly hijacked) version is not picked up right away. Security updates are opened immediately, outside the weekly schedule.
- **CI checks on every PR and nightly:** `npm audit --omit=dev --audit-level=high` fails the build; `npm audit signatures` checks registry signatures / provenance; the built image is scanned with **Trivy** (OS packages of the Alpine base and Node modules), failing on high / critical findings with a fix available.
- **Base images are rebuilt weekly** even without code changes, so Alpine and Node security patches arrive without waiting for a release; the deploy uses the new digest after CI passes.
- **Node.js and PostgreSQL release lines:** stay on an LTS / supported major; move to the next Node LTS within a few months after it becomes active LTS (October), Postgres majors once a year at most, with `pg_upgrade` and a backup.
- **Accepted findings** (like the drizzle-kit one above) are listed with a reason and a review date; a finding without an entry fails CI.

## Logging
Every log line of the server is structured and carries the same fields, so a problem can be traced to the exact class and method:

```
[2026-12-07T17:13:18.412Z] [INFO] [RoomManager.createRoom] room created room=K7XQ2M mode=pvp format=singles
[2026-12-07T17:13:25.087Z] [INFO] [Room.join] player joined room=K7XQ2M seat=1 guest=true
[2026-12-07T17:14:02.530Z] [WARN] [Gateway.onMessage] message dropped conn=c-41 reason=rateLimit msgPerSec=38
[2026-12-07T17:14:09.901Z] [WARN] [TeamValidator.validate] team rejected room=K7XQ2M seat=1 reason="Glurak kann Surfer nicht erlernen"
[2026-12-07T17:15:44.218Z] [ERROR] [HostSession.applyCommand] command failed room=K7XQ2M requestId=12 err="TypeError: …"
    at HostSession.applyCommand (…)
```

**Line format:** `[Timestamp] [Level] [Class.method] message key=value …`, every one of the three leading fields in square brackets, separated by single spaces; for `[ERROR]` the stack follows on indented lines.

- **Fields in every line:** `[Timestamp]` (ISO 8601, UTC, milliseconds), `[Level]` (`[DEBUG]`, `[INFO]`, `[WARN]`, `[ERROR]`), `[Class.method]` where the line was written, then the message and the context as `key=value` pairs (room code, seat, connection id, request id). Levels:
  - `[INFO]`: normal life cycle (server start, room created / started / finished, player joined / left, migrations applied).
  - `[WARN]`: something was rejected or degraded, but the server is fine (invalid message or team, rate limit hit, unknown room code, reconnect after the grace period, slow turn).
  - `[ERROR]`: a bug or an outage (exception in the engine or a room, database unreachable, failed migration); always with the error and stack.
  - `[DEBUG]`: decoded messages, turn details; off in production (`LOG_LEVEL=info`).
- **Library: [pino](https://getpino.io/).** The most used fast logger for Node.js: structured from the start, cheap when a level is off, child loggers for fixed context. Log formatting runs in a worker thread (pino transport), so writing logs never blocks the WebSocket loop.
- **Class and method:** every class gets its own child logger, and the method name is passed with each call; it is **not** read from a stack trace (that is slow and breaks with bundling / minification). A small wrapper keeps the call sites short:

```ts
export class RoomManager {
  private readonly log = ServerLogger.for('RoomManager');

  createRoom(mode: RoomMode, format: BattleFormat): Room {
    const room = /* … */;
    this.log.info('createRoom', 'room created', { room: room.code, mode, format });
    return room;
  }
}
```

  `ServerLogger.for(cls)` returns a `pino` child with `{ cls }`; `info / warn / error / debug(method, msg, ctx?)` add `{ method }`, and `error` accepts an `Error` as `err` (pino's serializer writes message and stack).
- **Output format:** the line format above (human-readable, rendered with `pino-pretty` and a fixed `messageFormat` that produces `[{time}] [{level}] [{cls}.{method}] {msg} {context}`) is used both in development and on the server, where Docker collects stdout (`docker compose logs`, rotated by the Docker log driver). For a log service later, `LOG_FORMAT=json` switches to plain pino JSON lines with the same fields (`time`, `level`, `cls`, `method`, `msg`, context), without touching code.
- **Correlation:** the room code (and the connection id for gateway lines) is in every line of a room, so `grep room=K7XQ2M` shows a whole battle from creation to the result.
- **What is never logged:** session tokens, `resumeToken`s, OAuth codes or secrets, database passwords (pino `redact` for these keys as a safety net), full teams or message payloads at `[INFO]` and above. Player names only where needed. IP addresses only in gateway lines, kept as in the privacy rules above (short retention or truncated).
- **Engine:** the shared `BattleEngine` stays logger-free (it runs in the app too); the server logs around it (`HostSession`, `Room`), and engine exceptions are caught there and logged as `[ERROR]` with the room code, ending only that room.

## Complexity estimate

Local multiplayer (phases 1–5 of the local concept) is implemented, which removes the biggest cost from the original estimate:

| Part | Size | Notes |
|---|---|---|
| Engine in Node | small | Verified: a seeded headless battle (esbuild bundle) runs in Node 24 and is deterministic. The signals stay (D1); a guard script replaces a lint rule. |
| Per-viewer `BattleView` filtering | small–medium | Needed so the server never leaks unrevealed information. |
| Relay server (variant A) | small | 200–300 lines, 1–2 days. |
| Authoritative server (variant B) | medium | Rooms, gateway, limits, reconnect; ~600–1,000 lines of server-specific code, about 1–2 weeks. The battle logic is shared. |
| `ServerTransport` + "Online" UI | small | The transport interface and lobby already exist. |
| Hosting, TLS, deploy, privacy notes | small | One-time setup, then occasional updates. |

**Conclusion:** the server itself is not the hard part. With Node.js it is a thin room layer around `HostSession` + `BattleEngine`, code that already exists and is tested — and the engine already runs headless in Node (smoke-tested). What is left is the room layer and the per-viewer filtering. Choosing Python or ASP.NET would turn the server from the smallest piece into the largest one (a second engine), which is why Node.js is recommended.

## Implementation phases

The order relative to the remaining local work (local phases 3–6) is free; online can even come first, because it needs no native plugin:

1. **Engine in Node (verified):** a seeded headless battle bundled with esbuild runs in Node 24 and is deterministic; the signals stay (D1), `scripts/check-shared-imports.mjs` guards the shared-code import limits instead of a lint rule.
2. **Server, directly authoritative (D3):** `server/` package, `ServerLogger` (pino), rooms, lobby, `MatchmakingService`, gateway, Valibot message schemas, strict team validation (learnsets, abilities, cup rules), `HostSession` in the room, Docker image.
3. **Client:** online lobby (player list, room tabs, live deltas), random battle dialog and search banner, MessagePack codec (shared with the server), shared team validator on import and in team pickers, `ServerTransport`, "Online" option, room code UI, reconnect with `resumeToken`.
4. **Operations:** Renovate, `npm audit` / `npm audit signatures` / Trivy in CI, weekly image rebuild, VPS, stack behind the global nginx (external `proxy` network), deploy workflow, privacy notes, version check.
5. **Coop and 2 vs 2 online:** 2 vs 2 waits for the local 2 vs 2 mode; coop follows from the local implementation with no server-specific work beyond seat counts.
6. **Minigames online:** broadcasting sink and `MinigameEventPlayer` (shared with local multiplayer; `RemoteSeat` already exists), `mg*` messages, clock sync and the 150 ms input window, per-game rate limits, "Minispiel" room mode in the lobby.
7. **Statistics:** `StatsCollector`, aggregate tables with their migration, `/api/stats` and the "Statistiken" page; player results once the login mode exists.
8. **Optional login mode:** only when a feature needs a stable identity. PostgreSQL tables in the Drizzle schema plus generated migrations, OAuth / OIDC with Google, GitHub and Discord, then Twitch, Microsoft, Steam (OpenID 2.0) and Reddit (Apple only with a paid Apple Developer membership), session tokens in `hello`, "delete account", privacy notes.

## Verification
- **Unit:** the engine specs run in Node.js as well as in Karma (same seed and commands, same event stream on both). Room manager: codes, joining full / started rooms, cleanup.
- **Lobby:** snapshot + deltas stay consistent (a client that applies all deltas has the same lists as a new snapshot); `rev` gaps trigger a resync; private rooms never appear in other players' lists; one open room per player; a guest cannot use a reserved name (incl. look-alike letters).
- **Minigames:** a seeded round with scripted inputs gives the same ranking on the server as in a local `MinigameSession`; an input stamped 100 ms late is applied at its step, one 300 ms late at the current step; taps above the rate limit and inputs for foreign slots are dropped; a client that reconnects mid-round continues from `mgSnapshot`.
- **Statistics:** a seeded headless battle produces the expected counters (team, sent out, moves, items, bag items, result); the same battle recorded twice counts once (`recorded_battles`); NPC sides and same-account battles are excluded as specified; account deletion removes `player_mode_stats`; ranking query sums months correctly and hides small samples; the mode ranking's shares add up to 100 %.
- **Random battle:** two clients join the same queue → one private room, battle starts after the countdown; different mode / format never match; no self-match with two tabs; illegal team rejected at `queueJoin`; drop while searching keeps the place for 30 s; drop during the countdown requeues the other player at the front; `queueLeave` and the 10-minute timeout remove the entry.
- **Integration:** start the server in-process on a random port, connect two or four `ServerTransport` clients from a spec, play a full PvP battle; drop a client mid-turn and rejoin with its `resumeToken`; let the grace period run out in coop and check that the NPC takes over.
- **Anti-cheat:** messages that fail the schema, commands outside the open request or not in the engine's `options`, `setTeam` after `ready`, illegal teams (move outside the learnset, ability that does not fit the species, cup violations) are rejected; a client-sent HP / damage / result field never has an effect.
- **Abuse:** oversized messages, malformed MessagePack and text frames, invalid teams, commands for foreign slots, flooding: the server rejects or disconnects without affecting other rooms.
- **E2E:** Playwright with two browser contexts against a local server (`ws://localhost:8787`): create room → join by code → battle → result, both views showing the same HP and log.
- **Database:** integration specs run against a throwaway PostgreSQL (Docker container in CI); the Drizzle migrations apply cleanly to an empty database, and `drizzle-kit generate` produces no new migration on a clean checkout (schema and committed migrations in sync). A CI check also fails if an already merged migration file was changed or removed.
- **Login:** OAuth callback with a mocked provider (state / PKCE mismatch rejected, unknown provider rejected); only provider + user id end up in the database; account deletion removes all rows; guest mode works with the login disabled.
- **Devices (manual):** Android ↔ iOS ↔ web over mobile data and Wi-Fi, switching from Wi-Fi to mobile data mid-battle (reconnect).
