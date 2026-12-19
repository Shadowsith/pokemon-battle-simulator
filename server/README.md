# pkmn-clash-server

Dedicated online battle server for Pkmn-Clash (milestone 1: guest mode —
rooms by code, matchmaking, playing without an account). A plain Node.js
process: an HTTP server with `GET /healthz` plus a WebSocket gateway (rooms,
lobby, matchmaking) that runs the shared battle engine from
`../src/app/core` (bundled, never the Angular app). Accounts are prepared but
not wired up yet: the SQLite database, the `users` / `sessions` tables and the
session JWTs exist (see [Database](#database)), the OAuth providers follow.

## Requirements

- Node.js >= 24 (see `engines` in `package.json`)

## Development

```bash
npm ci                                    # install dependencies
npm run dev                               # tsx watch src/main.ts (PORT 8787)
npm run typecheck                         # tsc --noEmit
npm test                                  # node --test test/**/*.spec.ts
npm run build                             # esbuild bundle -> dist/main.js
node dist/main.js                         # run the bundle
curl http://127.0.0.1:8787/healthz        # -> {"ok":true}
npm run db:generate -- --name=…           # new migration from src/db/schema.ts
npm run db:studio                         # drizzle-kit studio (local DB, read)
```

The first start creates `data/pkmn-clash.db` and applies every migration from
`drizzle/` before the port opens.

## Docker

Built from the **repository root** (the bundle includes the shared engine
from `src/app/core`; the image ships the learnsets JSON the server reads):

```bash
docker build -f server/Dockerfile -t pkmn-clash-server .
docker run --rm -p 8787:8787 -v pkmn-data:/app/var pkmn-clash-server
curl http://127.0.0.1:8787/healthz        # -> {"ok":true}
```

The volume keeps the SQLite database across container restarts; without it the
server starts with an empty database each time (and still works).

The image is multi-stage (`node:24-alpine`), runs as the non-root `node`
user, uses `tini` as PID 1 (graceful shutdown: rooms broadcast
`serverShutdown` on SIGTERM) and ships only the bundle, the production
`node_modules` and the learnsets file. The deployment sample (no secrets) is
`deploy/docker-compose.yml`: it builds this image and the web client from the
repository root, puts both into the external `proxy` network without publishing
a port, and leaves TLS plus routing to the global nginx site
`deploy/nginx/proxy.conf` (one host for both, https for the client and wss for
this server).

## Configuration (environment variables)

All values are optional; invalid values fail fast at startup. `TRUSTED_PROXIES`
and `ALLOWED_ORIGINS` are comma-separated lists.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | HTTP / WebSocket port (`0` picks a free port) |
| `HOST` | `0.0.0.0` | Bind address |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `LOG_FORMAT` | `pretty` | `pretty` (development) or `json` (Docker / log services) |
| `WIRE_FORMAT` | `msgpack` | WebSocket wire format: `msgpack` or `json` |
| `ALLOWED_ORIGINS` | *(empty: no check)* | Allowed browser origins (dev only when empty) |
| `TRUSTED_PROXIES` | *(empty)* | Proxy IPs whose `X-Real-IP` header is trusted |
| `DATA_DIR` | *(auto-detected)* | Directory holding `assets/data/learnsets-gen6.json` |
| `LEARNSETS_PATH` | *(auto-detected)* | Explicit path of the learnsets JSON file |
| `DATABASE_FILE` | `data/pkmn-clash.db` | SQLite database file; created on start, migrated before the port opens. `:memory:` only in specs |
| `JWT_SECRET` | *(empty: login off)* | Shared HS256 secret for session tokens, at least 32 characters. Empty keeps the server in guest mode |
| `PUBLIC_URL` | *(empty: no callbacks)* | Public base URL of the server (`https://clash.example.org`), used for the OAuth redirect URIs |
| `OAUTH_<PROVIDER>_CLIENT_ID` / `_SECRET` | *(empty: provider off)* | Credentials of `GOOGLE`, `GITHUB`, `DISCORD`; a provider needs both to appear in the app |
| `DEBUG_CLIENT` | `false` | `true`: send each client a `serverDebug` report after `hello` (debugging only, see below) |

### Client debug report (`DEBUG_CLIENT`)

With `DEBUG_CLIENT=true` (also `1` / `yes` / `on`) the gateway sends every
connection one `serverDebug` message right after its accepted `hello`
(`ServerDebugInfo` in `src/app/core/multiplayer/protocol-online.ts`, built by
`src/debug-info.ts`): server (Node / protocol version, wire format, log level,
start time, uptime, clock), connection (id, resolved IP, TCP peer, whether that
peer is a trusted proxy, `Origin`, `User-Agent`, `X-Forwarded-For`,
`X-Real-IP`, `Host`, client id, app version, validated name / avatar), config
(allowed origins, number of trusted proxies, limits) and counts (connections,
connections from this IP, rooms). No tokens or secrets.

The client (`ServerTransport`) logs it as `[online] serverDebug` to the
browser console and keeps it as `window.__pkmnClashServerDebug`. Devtools,
Playwright or an assistant can read it from there. The report goes to every
player and reveals the configuration, so leave the flag off in normal
operation. A 403 on the upgrade (origin not allowed) happens before `hello`,
so no report comes; the server logs the rejected origin instead.

## AI players (`hello.ai`)

An AI agent plays through `agent-mcp` and declares its model in `hello`:

```ts
{ v: 6, t: 'hello', protocol: 6, appVersion: '0.0.0', name: 'Ahsoka',
  avatarId: 'red', ai: { model: 'Claude Opus 4.5' } }
```

The gateway cleans and bounds the label (`cleanAiModel`, `src/names.ts`) and
closes the connection (`1008`, reason `ai model required`) when nothing usable
is left — an AI cannot join anonymously as a human. Two things are server-made
and cannot be switched off by a client:

- every display name of that connection ends with `" (AI)"`, in the lobby, in
  rooms and in `matchFound` (`withAiMarker`). The name rules allow no
  parentheses, so a human cannot fake the marker either; a human `setProfile`
  with `" (AI)"` is stripped back to a plain name.
- `LobbyPlayer.ai.model` travels with the lobby entry: the app shows it as a
  badge next to the name.

The profile (`PlayerProfile.ai`) carries the model for the whole connection,
so a rename keeps the marker. Uniqueness is computed on the base name, so
`Ahsoka` and `Ahsoka (AI)` cannot coexist (the second becomes `Ahsoka 2`).

Limits (all plain non-negative integers):

| Variable | Default | Meaning |
| --- | --- | --- |
| `MAX_PAYLOAD` | `65536` | Maximum WebSocket message size in bytes |
| `MAX_CONNECTIONS` | `1000` | Global connection cap across all IPs |
| `MAX_CONNECTIONS_PER_IP` | `8` | Open connections per client IP |
| `HELLO_TIMEOUT_MS` | `10000` | A connection without a valid `hello` is closed |
| `IDLE_ROOM_MS` | `600000` | A waiting room without a second player is closed |
| `FINISHED_ROOM_MS` | `120000` | A finished room is closed after this long |
| `MAX_ROOMS` | `500` | Global cap on live rooms |
| `MAX_BUFFERED_BYTES` | `1048576` | Per-connection outbound buffer cap (over it: close 1008) |

## Database

Accounts and login sessions live in **SQLite** (`better-sqlite3`, bundled musl
prebuilds, no compiler in the image), accessed through **Drizzle ORM**. A single
file is enough for this server: everything it keeps is a few small writes per
login, while the load — the battles — stays in memory. The schema is written
against Drizzle's SQLite dialect, so moving to PostgreSQL later (when more than
one server instance runs, or when managed backups/replicas are wanted) is a
driver change plus one migration run.

| File | Purpose |
| --- | --- |
| `src/db/schema.ts` | Tables: `users` (nickname + unique folded nickname, provider identity, timestamps) and `sessions` (JWT-backed, revocable) |
| `src/db/database.ts` | `ServerDatabase`: opens the file, sets the pragmas (WAL, `foreign_keys`, busy timeout), runs the migrations, closes on shutdown |
| `src/auth/jwt.ts` | Signs and verifies session JWTs (HS256 via `jose`); refuses a secret shorter than 32 characters |
| `src/auth/user-service.ts` | Creates and reads users; nicknames use the lobby's rules (`names.ts`) and are unique on the folded form (`NicknameTakenError`) |
| `src/auth/session-service.ts` | Issues sessions (row + token), verifies token **and** row, revokes one or all |
| `src/auth/registered-names.ts` | Cached set of all account nicknames (60 s), so the lobby can reserve them |
| `src/auth/oauth-service.ts` | The OAuth flow: redirect flow for the web build, polling attempt for app shells |
| `drizzle/` | The migrations (committed), numbered `001_…`, `002_…` |
| `drizzle.config.ts` | drizzle-kit configuration (dialect, schema, output, `casing: 'snake_case'`) |

`main.ts` opens and migrates the database **before** the port opens: a broken
migration exits the process, so the still-running container keeps serving
instead of the health check turning green for a half-migrated server. The file
is created on first start (`data/pkmn-clash.db`, git-ignored); deleting it
resets a development database.

### Changing the schema

The database is changed **only** through migrations — never with
`drizzle-kit push`, not even locally:

```bash
npm run db:generate -- --name=add_team_table     # from schema.ts changes
npm run db:generate:custom -- --name=seed_seasons # empty file, filled in by hand
```

`scripts/db-generate.mjs` runs drizzle-kit and then renumbers the new file from
`0000_…` to the project's `001_…` scheme (drizzle-kit has no 3-digit prefix);
the SQL and the snapshots stay exactly as generated. Generated SQL may be
edited before it is merged; a merged migration is immutable — a mistake is
fixed by a new migration. Each migration runs inside a transaction and is
recorded in `__drizzle_migrations` by hash, so a database's state maps back to
a commit.

### Docker

The container runs read-only; the database lives in the named volume
`pkmn-clash-data` mounted on `/app/var` (`DATABASE_FILE=/app/var/pkmn-clash.db`,
set in the image). The image ships `drizzle/`, so migrations run at startup. A
backup is a copy of that volume. `JWT_SECRET` comes from the environment in
`deploy/docker-compose.yml`; without it the server still runs, but cannot issue
sessions.

## Login API (`/auth/`)

Optional account login for the online lobby (concept: "Login modes"). It runs
on the same HTTP port as the gateway, so the reverse proxy has to route
`/auth/` to this container (see `deploy/nginx/proxy.conf`). Guest play never
depends on it: without `JWT_SECRET` or a configured provider the routes answer
`enabled: false` and the app keeps hiding the login.

| Route | Purpose |
| --- | --- |
| `GET /auth/providers` | `{ enabled, providers }` — what the dialog may offer |
| `POST /auth/nickname` `{ nickname }` | `{ available, nickname? \| reason? }` — the sheet checks a chosen name before the provider hop |
| `GET /auth/<provider>/start?return=<app url>` | Redirects the browser to the provider (302) |
| `GET /auth/<provider>/callback?code&state` | Provider returns here; we create/find the user and redirect to the app with `?auth_code=` (302) |
| `POST /auth/session` `{ code }` | Trades the one-time code for the session JWT (`{ token, user }`) |
| `GET /auth/me` | The account behind `Authorization: Bearer <jwt>` |
| `POST /auth/logout` | Revokes that session |
| `DELETE /auth/account` | Deletes the account (sessions cascade, the nickname is free again) |
| `POST /auth/attempt` `{ provider }` | App shells only: starts a login and answers `{ id, url }` for the system browser |
| `GET /auth/attempt/<id>` | Polls it: `{ status: 'pending' \| 'done' \| 'failed' \| 'unknown' }`, `done` carries `token` + `user` once |
| `GET /auth/done` | The "you can close this window" page the system browser shows |

Flow: the app opens `/auth/<provider>/start`, the provider redirects to
`/auth/<provider>/callback`, the server exchanges the provider code, reads
**only** the provider user id and the display name (the provider token is
dropped immediately), finds or creates the user — the nickname is validated
with the lobby rules and made unique (`Ash`, `Ash 2`, …) — and opens a session.
The redirect carries a **one-time code** (60 s, single use), never the JWT;
`POST /auth/session` trades it for the token, so a URL in a log or a browser
history is worthless. `state` (CSRF) and PKCE tie the callback to the attempt,
`return` is restricted to the configured app origins, and CORS answers only
those origins.

App shells (native WebView, Electron) have no URL the browser could return to,
so they use the polling flow: `POST /auth/attempt` answers the provider URL and
an attempt id, the app opens that URL in the system browser and polls
`GET /auth/attempt/<id>` every 2 s. When it is `done` the JWT is in the
response body (readable once, 10 minutes); the browser window only ever shows
`GET /auth/done`. The attempt id never appears in a browser URL.

Provider setup: register `<PUBLIC_URL>/auth/<provider>/callback` as the
redirect URI (Google → OAuth client "Web application", GitHub → OAuth app,
Discord → OAuth2 redirect, Twitch → app in the Twitch developer console,
Microsoft → Entra app registration "Personal Microsoft accounts only",
Reddit → app at reddit.com/prefs/apps), then set the `OAUTH_…` variables. Stored per
account: `nickname`, the provider id pair and the timestamps — no e-mail, no
password, no avatar. "Konto löschen" in the app removes the account and every
session.

The nickname of a new account is the one the player picks in the app: the
sheet asks `POST /auth/nickname` before it starts the login, and `start` /
`POST /auth/attempt` refuse an unusable name (`auth_error=nickname` in the
redirect flow, `{ error: 'nickname' }` for a shell). The provider's display
name is never stored; it is only used when a login arrives without a chosen
name (then made unique: `Ash`, `Ash 2`, …). A returning account keeps its
registered name.

In the lobby the client sends the session token in the WebSocket `hello`, so a
signed-in player is listed with the account's nickname and the "Konto" badge,
and the server refuses guest names that belong to an account. Still open: the
token sits in `localStorage` on native platforms too (Keystore / Keychain via a
secure-storage plugin is the plan), and one account cannot link several
providers yet.

## CI

`.github/workflows/server.yml` runs on every push / PR touching `server/**`
or the shared roots: server type check and tests, `drizzle-kit check` and a
guard that fails when `src/db/schema.ts` changed without a new migration, the
shared-code guard (`check:shared`), the Node engine smoke test
(`check:engine-node`), `npm audit --omit=dev --audit-level=high` and `npm audit
signatures` for the server package, a Docker image build and a Trivy scan of
the image.
Dependency updates go through Renovate (`renovate.json`).
