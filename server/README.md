# pkmn-clash-server

Dedicated online battle server for Pkmn-Clash (milestone 1: guest mode —
rooms by code, matchmaking, no accounts, no database). A plain Node.js
process: an HTTP server with `GET /healthz` plus a WebSocket gateway (rooms,
lobby, matchmaking) that runs the shared battle engine from
`../src/app/core` (bundled, never the Angular app).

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
```

## Docker

Built from the **repository root** (the bundle includes the shared engine
from `src/app/core`; the image ships the learnsets JSON the server reads):

```bash
docker build -f server/Dockerfile -t pkmn-clash-server .
docker run --rm -p 8787:8787 pkmn-clash-server
curl http://127.0.0.1:8787/healthz        # -> {"ok":true}
```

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

## CI

`.github/workflows/server.yml` runs on every push / PR touching `server/**`
or the shared roots: server type check and tests, the shared-code guard
(`check:shared`), the Node engine smoke test (`check:engine-node`), `npm
audit --omit=dev --audit-level=high` and `npm audit signatures` for the
server package, a Docker image build and a Trivy scan of the image.
Dependency updates go through Renovate (`renovate.json`).
