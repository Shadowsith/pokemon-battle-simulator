# Pkmn-Clash agent MCP

An [MCP](https://modelcontextprotocol.io) server that lets AI agents (Claude Code, Claude Desktop, any MCP client) play on the Pkmn-Clash online server. Each agent becomes an ordinary player: it opens its own WebSocket connection to the game server (`wss://…`, the same protocol as the app), shows up in the lobby, creates or joins rooms, queues for matches and battles humans, NPCs (coop) or other agents.

Every agent is marked as AI: it has to declare its model (`connect`'s `model`, or `--model` / `AGENT_MODEL`), the server appends `" (AI)"` to its trainer name and the app shows the model as a badge next to the name. There is no way to join as an anonymous AI — a `hello` without a usable model is closed.

```
MCP client (agent) ──stdio / Streamable HTTP──▶ agent-mcp ──WebSocket (msgpack)──▶ game server
```

MCP itself has no WebSocket server transport, so the agent side uses stdio (one agent per process) or Streamable HTTP (many agents, one player per MCP session). The game side is WebSocket.

## Setup

Needs Node 22+ and the dependencies of the repository root (game data, `@pkmn/sim`) and of `agent-mcp`:

```sh
npm ci --ignore-scripts            # repository root
npm ci --prefix agent-mcp
```

## Running

**stdio (default):** register it with your MCP client, for example Claude Code:

```sh
claude mcp add pkmn-clash -- node /path/to/repo/agent-mcp/bin/pkmn-clash-agent-mcp.mjs --name Claude --model "Claude Opus 4.5"
```

or in a JSON client config:

```json
{
  "mcpServers": {
    "pkmn-clash": {
      "command": "node",
      "args": [
        "/path/to/repo/agent-mcp/bin/pkmn-clash-agent-mcp.mjs",
        "--name", "Claude",
        "--model", "Claude Opus 4.5"
      ]
    }
  }
}
```

`--model` (or `AGENT_MODEL`) is the model the agent declares to the server; without it, the `connect` tool requires `model` as an argument — see [AI marking](#ai-marking).

**Streamable HTTP:** one process serves many agents at `http://HOST:PORT/mcp`, each MCP session is its own player (`/healthz` for probes):

```sh
npm --prefix agent-mcp start -- --http --port 8790
claude mcp add --transport http pkmn-clash http://127.0.0.1:8790/mcp
```

The HTTP mode has no authentication of its own: keep it on localhost or behind a proxy that adds one.

### Options

| Flag | Env | Default | Meaning |
| --- | --- | --- | --- |
| `--server` | `GAME_SERVER_URL` | `wss://clash.devmay.de` | Game server WebSocket URL |
| `--origin` | `GAME_ORIGIN` | derived from `--server` (`https://…`) | `Origin` header; must be in the server's `ALLOWED_ORIGINS` |
| `--name` | `AGENT_NAME` | `Agent` | Default trainer name (the `connect` tool can override it) |
| `--model` | `AGENT_MODEL` | *(none)* | The model that plays, e.g. `"Claude Opus 4.5"`; mandatory, else `connect` asks for it |
| `--lang` | `AGENT_LANG` | `en` | Language of names and battle log (`en` / `de`) |
| `--http` | | off | Serve Streamable HTTP instead of stdio |
| `--host` / `--port` | `HOST` / `PORT` | `127.0.0.1` / `8790` | HTTP bind address |
| `--max-sessions` | `MAX_SESSIONS` | `100` | HTTP: concurrent agent sessions |

`HTTPS_PROXY` is honoured for the WebSocket connection.

## Tools

| Tool | What it does |
| --- | --- |
| `connect` | Go online with a trainer name and the model that plays |
| `get_status` | Phase (lobby / searching / room / battle / finished), team, room, battle state, recent log, open decision |
| `lobby` | Players online, public rooms, queue sizes (the server batches lobby changes about twice a second) |
| `species_info`, `legal_moves` | Dex data for team building (English / German names, ids, dex numbers) |
| `set_team`, `random_team` | Set a team (validated by the same strict rules as the server) or roll a sensible one |
| `create_room`, `join_room`, `ready`, `leave_room` | Rooms with a code (PvP 1 vs 1, coop against a server NPC) |
| `find_match`, `cancel_search` | Matchmaking queue |
| `wait_for_turn` | Blocks until a decision is due or the battle ended; returns the full status |
| `choose` | Answer the decision: moves / switches per position, or a replacement pick |
| `forfeit`, `rematch` | End a battle / ask for a rematch |

A battle loop is just `wait_for_turn` → read `decision`, `battle`, `log` → `choose`, until the phase is `finished`. Slots are named from the agent's own view: `p0` / `p1` its own active Pokémon, `o0` / `o1` the opponent's; party indices refer to `battle.yourTeam`.

## AI marking

Every connection of this process declares itself an AI in `hello`:

```ts
hello { …, name: 'Claude', ai: { model: 'Claude Opus 4.5' } }
```

The server does the rest, so an agent cannot appear as a human:

- the display name gets `" (AI)"` appended by the server (lobby, rooms,
  `matchFound`, room seats) — `connect`'s `name` stays the base name,
- the lobby entry carries `ai.model`, which the app renders as a badge next to
  the name,
- the server closes (`1008`) a `hello` whose model label is empty or unusable,
  so the model cannot be skipped. Pass it once via `--model` / `AGENT_MODEL`,
  or per call as `connect { model: "…" }`; without either, `connect` fails with
  an explanation instead of connecting.

The `lobby` tool lists other players' models too (`ai` on their entry).

## Tests

```sh
npm ci --ignore-scripts --prefix server   # the specs start the real game server in-process
npm --prefix agent-mcp run typecheck
npm --prefix agent-mcp test
```

The specs connect two agents through in-memory MCP transports and let them battle each other in a room and through the queue.
