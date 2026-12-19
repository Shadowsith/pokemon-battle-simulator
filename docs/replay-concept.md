# Technical concept: Battle replays (`.crply`)

**Status:** phases 1 and 2 implemented (file format, `ReplayRecorder`, `ReplayStoreService` with export / import, the result screen's "Replay speichern" button; the menu "Sonstiges", the replay list `/replays`, `ReplayFlow` playback with the control bar). Phase 3 (filters, pins, the 100-replay limit, spectator view of any replay) is open.

## Context
After a battle the player can keep it as a **replay** and watch it again later, on the same device or on another one (export / import as a file). A replay file has the extension **`.crply`** ("Clash Replay") but is plain JSON (UTF-8, no compression), so it can be opened in any text editor.

Replays are watched in a new start page submenu **"Sonstiges"** ("Misc") → **"Replays"**.

## Assumptions (to confirm)
1. **Saving is a choice, never automatic** (decided by Philip): every battle is recorded in memory while it runs; the result screen offers "Replay speichern". Nothing is written unless the player presses it. There is no auto-save option.
2. **Every battle fought on the battle page can be saved:** random battle, Custom Battle, Cups / Arenaleiter / Top-Vier / Masters 8 fights, tournament matches the player fights, and every multiplayer battle (PvP 1 vs 1, 2 vs 2, coop, coop run, tournament PvP) on the host, on a guest and on a spectator's device. **Not** recorded: the debug battle (the debug panel changes the state outside the engine), NPC-vs-NPC tournament results (no battle is played), simulator runs and minigames.
3. **A replay shows what the recording device showed:** the player's own side, mirrored for a guest, with the opponent's items / abilities hidden until they were revealed in the battle. A replay is not a tool to look at hidden information.
4. **Replays stay on the device** (no upload, no online gallery). Sharing happens through the file.

---

## 1. Recording approach: event log, not seed + commands

The engine is deterministic (`core/battle/engine/rng.ts`: same seed + same commands = same battle), so a replay could store just the seed, the teams and every command, and re-run the engine at playback. **We do not do that.** A replay stores the **event stream** the multiplayer guest already receives (`BattleEvent` in `core/battle/engine/events.ts`: one presenter call + the view patch that changed), and plays it with the same `EventPlayer` a guest uses.

| | Seed + commands (re-simulate) | Event log (replay what was shown) |
|---|---|---|
| Survives engine changes (bug fixes, balance, new abilities, AI changes) | no: one changed damage roll and the replay desyncs | **yes**: nothing is computed at playback |
| Works on a guest / spectator | no: the guest has no engine and no hidden info (natures, the host's full teams) | **yes**: the guest records the events it plays |
| Seeking / jumping to a round | needs a re-run up to that point | fold the patches (cheap, section 5) |
| Code that already exists | the engine | `BroadcastPresenter`, `EventPlayer`, `Perspective`, `BattleLogBook` |
| File size | tiny (a few KB) | larger (estimate: 0.3–1.5 MB per battle, section 6) |

The size is the only downside, and it is acceptable for a local file. The seed is still stored in the header for debugging (section 2), but nothing reads it at playback.

**Consequence for the code:** a replay is "an offline spectator". The battle page already knows how to play a battle it does not run (guest + `SpectatorFlow`); the replay player is a third such flow, fed from a file instead of a socket.

## 2. Data format

A `.crply` file is one JSON object, the **envelope** (`core/replay/replay-file.ts`), modelled on the simulator's `SimulationFile` (`kind` + `version` + payload):

```jsonc
{
  "kind": "pkmn-clash-replay",       // marks the file; anything else is rejected
  "version": 1,                       // replay file format, see "Versioning"
  "replay": {
    "id": "c0a8…",                    // uuid, also the storage key
    "name": "Glurak vs. Siegfried",   // editable by the player; default from the header
    "createdAt": "2026-12-18T19:42:10.000Z",
    "app": { "version": "1.4.0", "build": "web" },   // package.json version + shell (web / android / ios / electron)
    "header": { … },                  // who / what / where, section 2.1
    "events": [ … ],                  // the BattleEvent stream, section 2.2
    "summary": { … }                  // derived numbers for the list, section 2.3
  }
}
```

### 2.1 Header (`ReplayHeader`)

Everything the battle page needs before the first event, so the playback can build the VS intro, the HUD and the field exactly like the recording device did.

| Field | Content |
|---|---|
| `mode` | `'random' \| 'custom' \| 'cup' \| 'gyms' \| 'elite-four' \| 'masters-eight' \| 'tournament' \| MultiplayerMode` (for the list's icon and filter) |
| `format` | `'singles' \| 'doubles'` |
| `viewer` | `{ side: Side; seat: number \| null; role: 'player' \| 'guest' \| 'spectator'; watched?: Side }`: how the recording device saw the battle, picks the `Perspective` / `SpectatorPerspective` at playback |
| `trainers` | per side: `{ name, avatarId, partner?: { name, avatarId } }` (names as shown at the time; `name` for authored trainers like "Siegfried") |
| `context` | optional i18n-ready label: `{ key: 'replay.context.gym', params: { region: 'Kanto', n: 3 } }`, cup name, tournament round … |
| `background` | the `BattleBackground` (scene + time of day) |
| `music` | the track actually played (`MUSIC_TRACKS` name), so the replay sounds the same. `AudioService.startBattleMusic` has to return the track it picked (small change) |
| `seed` | the engine seed (debug only, never used at playback) |
| `protocol` | `PROTOCOL_VERSION` of the event contract at recording time (`core/multiplayer/protocol.ts`) |

Teams are **not** in the header: the first event's patch is a full `BattleView` (`ViewTracker.diff()` sends every field on its first call), which carries both parties with HP, items, abilities and their reveal flags. Natures never travel (`wireTeam` strips them), so they are not in replays either.

### 2.2 Events

`events` is the `BattleEvent[]` exactly as the wire contract defines it, in the **host engine's point of view** (the `viewer` field says how to mirror it), `seq` strictly increasing from 1:

```jsonc
{ "seq": 1,   "call": null, "patch": { "format": "singles", "phase": "intro", "playerTeam": [ … ], … } },
{ "seq": 14,  "call": { "m": "sendOut", "slot": "p0" }, "patch": { "activePlayer": [0] } },
{ "seq": 37,  "call": { "m": "playMove", "move": "flamethrower", "user": "p0", "target": "o0" } },
{ "seq": 38,  "call": { "m": "hitSound", "effectiveness": 2 }, "patch": { "opponentTeam": [ … ], "log": { "key": "battle.log.superEffective" } } }
```

- **Requests and answers are not recorded** (`WireRequest` / `WireAnswer`): what a side chose is visible in the events that follow. Menu prompts ("Was wird Glurak tun?") are device-local and never in the stream anyway.
- **Turn timer, connection banners, "Partner übernommen" prompts** are device-local and not recorded.
- **Reconnects (guest):** after a reconnect the guest gets a snapshot (`EventPlayer.reset(view, seq)`); the recorder stores it as an event `{ seq, call: null, patch: <full view> }`, so the stream stays playable without a gap. Events up to that `seq` that were never received are simply missing.
- **Limit:** at most `ReplayRecorder.MAX_EVENTS = 20 000` events per battle (a normal battle has a few hundred). Beyond it recording stops and the replay is marked `truncated: true` in the summary; the list shows "unvollständig".

### 2.3 Summary (derived, for the list)

Computed once when the replay is saved, so the list never parses the event stream:

`{ outcome: 'win' | 'loss' | null, rounds: number, durationMs: number, playerTeam: number[], opponentTeam: number[], truncated: boolean, bytes: number }` (dex numbers for the sprite row; `outcome` from the recording viewer's perspective; `null` = ended by disconnect; `durationMs` = recorded wall-clock time from first to last event).

### 2.4 Versioning

Three numbers, each with one job:

1. **`version` (file format)**, starts at 1. Bumped when the envelope / header shape changes. A `ReplayMigrator` (`core/replay/replay-migrations.ts`) holds one step per bump (`v1 → v2`, `v2 → v3` …) and lifts an old file to the current shape on import and on load from storage. A file with a **newer** version than the app knows is rejected with "Dieses Replay stammt aus einer neueren App-Version".
2. **`header.protocol` (event contract)**: the `PROTOCOL_VERSION` the events were written with. The event contract only ever grows (new optional fields, new `PresenterCall` kinds), so old replays stay playable. At playback the `EventPlayer` ignores calls it does not know (it already does: unknown move ids are skipped; an unknown `m` falls through the switch). When a release ever changes an existing call incompatibly, it adds a migration step in the same `ReplayMigrator`, keyed by `protocol`.
3. **`app.version`**: informational only (shown in the replay's details, helps with bug reports).

**Log lines** are i18n keys + params (`core/battle/log-line.ts`) and are rendered at playback in the viewer's language. Rule from now on: **a `battle.log.*` key that ever reached a release is never deleted or reused with a different meaning** (rename = new key, old key stays in `de.json` / `en.json`); otherwise old replays show raw keys. A unit test (section 8) loads a fixed v1 replay fixture and fails if one of its log keys is missing from the i18n files.

**Validation on import** (`parseReplayFile`): `kind` must match, `version` ≤ current, `events` an array with increasing `seq`, every `call.m` a string, `header.viewer.side` valid. Unknown extra fields are kept (forward compatible). Invalid files are rejected with one message ("Keine gültige Replay-Datei"), nothing half-imported.

## 3. Recording (`ReplayRecorder`)

`core/replay/replay-recorder.ts`, Angular-free: collects `BattleEvent`s, the header and the timing of one battle; `reset()` on a new battle / rematch; `build(name): SavedReplay` creates the stored shape.

Where the events come from, per role (`pages/battle/services/battle-flow.service.ts`):

| Role | Source |
|---|---|
| Single player | `FanOutPresenter(shown, recordingBroadcast)`: a `BroadcastPresenter` whose `emit` pushes into the recorder. Today a single-player battle has no broadcast presenter; it gets one just for the recording. `FanOutPresenter` takes a list of broadcast presenters instead of one (small change) |
| Multiplayer host | the existing `BroadcastPresenter`'s `emit` goes to the session **and** the recorder (one tee, no second tracker) |
| Guest | every event handed to its `EventPlayer.push`, plus snapshots from `reset` (section 2.2) |
| Spectator | every event the `SpectatorFlow` plays (the watched seat at the end is stored as `viewer.watched`; a spectator switching sides during the battle keeps the events of the whole battle, only the final side is stored) |

Before the result screen shows, `BattleFlowService.finish()` calls `broadcast.flush()` already (the result is no presenter call), so the last event carries `phase: 'result'` and the outcome.

**Note:** `BroadcastPresenter` marks a move as revealed when it names it (`BattleState.revealMove`). In a single-player battle this is new behaviour, but harmless: the reveal flags only decide what a guest sees and what the HUD shows of the opponent. It should be checked in phase 1 that the HUD does not start to show the opponent's revealed moves where it did not before.

**Wall-clock times** are kept per event (`t`, ms since the first event) only in memory, for `summary.durationMs`; they are not needed for playback (the `wait` calls carry the pacing) and are not stored per event.

## 4. Storage

Replays are too large for localStorage (≈ 5 MB per origin, and teams / stats / simulations already live there). They go into **IndexedDB**, which the Capacitor WebViews (Android, iOS) and Electron support as well:

- Database `pkmn-clash`, object stores:
  - `replayIndex`: key `id` → `{ id, name, createdAt, header, summary, app }` (everything the list needs, small),
  - `replayEvents`: key `id` → `{ id, events }` (only loaded when the replay is played or exported).
- `core/services/replay-store.service.ts` (`ReplayStoreService`): `list()`, `save(replay)`, `load(id)`, `rename(id, name)`, `remove(id)`, `import(file)`, `export(id)`; a small `IdbStore` helper class (`core/storage/idb-store.ts`, no new dependency) wraps the IndexedDB API in promises. Written so a second backend (e.g. Capacitor Filesystem) could implement the same interface later.
- **Limits:** at most **100** saved replays (decided; a count limit, no size limit). Saving the 101st asks "Ältestes Replay löschen?" (yes = the oldest unprotected one is deleted). Each replay has a **"Behalten"** pin (`pinned`) that protects it from that. The list shows the total size.
- On the web the store asks `navigator.storage.persist()` once when the first replay is saved, so the browser does not evict it under storage pressure.
- **Export** (`.crply`): the same path as teams and simulations (`team-file.service`): browser = download, native = `Filesystem.writeFile` into the cache + `Share.share`. File name `replay-<slug of name>-<YYYY-MM-DD>.crply`, content = the envelope as compact JSON (`JSON.stringify(envelope)`, no indentation: pretty-printing would roughly double the size).
- **Import:** a file picker (`accept=".crply,application/json"`) on the replay list; also drag & drop on the list in the desktop / web build. A replay whose `id` already exists is offered as "Ersetzen" / "Als Kopie" (new id).
- **Opening a `.crply` from the OS** (Android intent filter, iOS document type, Electron file association) is a later phase (section 9).

## 5. Playback

### 5.1 Pages and routes

- `/replays` → `pages/replays/replays.page.*`: the list (section 7).
- `/replays/:id` → the **battle page** in replay mode (route `data: { replay: true }`), like `debug-battle` reuses it. The page gets a `ReplayFlow` (`pages/battle/services/replay-flow.ts`, sibling of `SpectatorFlow`) instead of the engine wiring; `BattleFlowService` picks it when the route says replay. The result screen then shows "Nochmal ansehen" / "Zur Replay-Liste" instead of the battle buttons.

### 5.2 What `ReplayFlow` does

1. Loads the replay (`ReplayStoreService.load`), runs it through the `ReplayMigrator`.
2. Sets up the page from the header: format, background, trainer names / avatars, music track (`AudioService.playMusicTrack(header.music)`), then the VS intro as usual.
3. Builds the view: `Perspective(viewer.side, …)` for player / guest replays, `SpectatorPerspective(watched, …)` for spectator replays (names from `header.trainers`).
4. Feeds the events into an `EventPlayer` with a `ReplayPresenter` (5.4) in front of the `DomPresenter`. The battle menu stays closed the whole time (no `LocalController`, nothing asks).

### 5.3 Controls

A control bar under the field (`pages/battle/replay-bar/`, same place as the `spectator-bar`):

| Action | Touch | Keyboard | Gamepad |
|---|---|---|---|
| Play / pause | ⏯ button | Space / K | A |
| Speed 1× → 2× → 4× | speed button | + / − | R1 / L1 |
| Previous / next round | ⏮ / ⏭ buttons | ← / → | ← / → |
| Jump to a round | round slider (1 … n), or tap a round in the event log | – | – |
| Event log | "Log" badge (as in battles) | L / M | Start |
| Leave | back button | Esc | B |

- **Pause** takes effect after the call that is playing (an animation is never frozen halfway): the `ReplayPresenter` holds the next call until "play".
- **Speed:** `1×` = as recorded. `2×` = every `wait(ms)` halved, animations run at normal speed. `4×` ("Schnell") = waits at a quarter, and the long calls (`playMove`, `hitFlash`, `protect`, `guard`, `sendOut` / `recall`) are skipped; only their patches are applied and the sounds play. A real 2× animation speed would need a time scale in `Fx` / the Web Animations calls of `move-animation`; that is a later phase (section 9), not needed for a useful first version.
- **Jumping (seek):** when the replay is loaded, `ReplayIndex` (`core/replay/replay-index.ts`, Angular-free) folds all patches once and keeps a **keyframe** (the full `BattleView` + `seq`) at the first event of every round (`turn` changes) and at the start. A jump to round *n* calls `EventPlayer.reset(keyframe.view, keyframe.seq)` (exists for reconnects) and continues playing from there; the event log book is rebuilt up to that point from the same fold. Jumping backwards works the same way. Keyframes are computed, **not stored** in the file (no redundancy, no consistency problems).
- **Sounds and music** follow the settings as in a battle; the music restarts on a jump only when it was stopped (e.g. after the result).

### 5.4 `ReplayPresenter`

`core/replay/replay-presenter.ts`: wraps the page's presenter like `RetirablePresenter` in `spectator-flow.ts` does; implements pause (a promise gate before each call), the speed rules of 5.3 and a "skip" mode used while a jump is applied (all calls resolve at once). One class, unit-tested with the `HeadlessPresenter`.

## 6. Size estimate

A view patch sends a changed field whole, so every HP change sends the whole party of that side (≈ 1.5–2.5 KB as JSON for six Pokémon). A typical singles battle of 20–30 rounds has ≈ 400–900 events, about a third of them with a party patch: **≈ 0.3–1.5 MB**, doubles somewhat more. Measuring real numbers with the battle fuzz tests (`fuzz.spec.ts`) is still to do; `replay-round-trip.spec.ts` records one scripted battle per run and asserts the envelope's `summary.bytes` matches the written file.

If files turn out too large, the **file format** can later store party patches as per-member diffs (`v2`, migrated by `ReplayMigrator`) without touching the wire contract. Compression is deliberately not used: the format is meant to stay readable JSON.

## 7. Menu "Sonstiges" and the replay list

### 7.1 Start page

A new main menu button **"Sonstiges"** opens a submenu, built like "Herausforderungen" (`menu` signal of `StartPage` gets a third value `'misc'`; back button returns to `main`):

```
Hauptmenü                       Sonstiges
  Zufälligen Kampf starten        Replays
  Benutzerdefinierter Kampf       Statistiken     ← moved from the main menu
  Herausforderungen  ▸            Debug-Kampf     ← moved from the main menu
  Simulator                       Zurück
  Minispiele
  Mehrspieler / Online
  Team-Builder
  Sonstiges  ▸        ← new, where Statistiken was
  Einstellungen
```

Decided by Philip: **"Statistiken" and "Debug-Kampf" move into "Sonstiges"** together with "Replays", which shortens the main menu by one entry. Their routes (`/stats`, `/debug-battle`) and pages stay unchanged; only the buttons move in `start.page.html`. "Replays" and "Statistiken" need no active team; "Debug-Kampf" stays disabled without a ready team, as today. Going back from these pages lands on the main menu, as it does from the challenge pages today (the `menu` signal is not kept across navigation).

If the tutorial (`docs/tutorial-concept.md`) is built, its steps change accordingly: `tut_main_stats` and `tut_main_debug_battle` become `tut_misc_stats` / `tut_misc_debug_battle` in a "Sonstiges" block, plus new steps `tut_main_misc` and `tut_misc_replays`.

### 7.2 Replay list (`/replays`)

- One card per replay, newest first: name, date / time (device locale), mode + context label, format, outcome badge (Sieg / Niederlage / abgebrochen, from the viewer's side), rounds, both sprite rows, pin icon.
- Filter chips: Alle / Einzelspieler / Mehrspieler / Herausforderungen; search by name.
- Per card: **Abspielen** (tap the card), and a menu with **Umbenennen**, **Exportieren**, **Behalten / Nicht mehr behalten**, **Löschen** (confirm).
- Header actions: **Importieren**; footer: "n Replays · x MB".
- Empty state: "Noch keine Replays. Nach jedem Kampf kannst du ihn auf dem Ergebnisbildschirm speichern."
- Controller support via `FocusNavService` like the other list pages.

### 7.3 Result screen

In every branch of the result overlay (`battle.page.html`, `phase() === 'result'`) except the replay itself and the debug battle, one more button **"Replay speichern"** (outline). After saving it turns into a disabled "Replay gespeichert ✓"; a toast offers "Umbenennen". A rematch / "Weiter" in a run starts a new recording; an unsaved recording is lost then (no warning, the button was visible).

## 8. Architecture overview and tests

- `core/replay/` (Angular-free): `replay.model.ts` (`SavedReplay`, `ReplayHeader`, `ReplaySummary`), `replay-file.ts` (envelope, `toReplayFile`, `parseReplayFile`, `replayFileName`, constants `REPLAY_FILE_KIND`, `REPLAY_FILE_VERSION`, `REPLAY_FILE_EXTENSION = '.crply'`), `replay-migrations.ts` (`ReplayMigrator`), `replay-recorder.ts`, `replay-index.ts` (keyframes, rounds), `replay-presenter.ts`.
- `core/storage/idb-store.ts`, `core/services/replay-store.service.ts`.
- `pages/replays/` (list), `pages/battle/services/replay-flow.ts`, `pages/battle/replay-bar/`.
- Changes: `battle-flow.service.ts` (recorder wiring, replay mode), `broadcast-presenter.ts` (`FanOutPresenter` with several broadcasts), `audio.service.ts` (return the picked track), `battle-setup.service.ts` (header data: mode, context, trainers), `start.page.*` (submenu), `app.routes.ts`, `battle.page.html` (result buttons), `de.json` / `en.json`.

**Tests**
- Unit: `parseReplayFile` (valid, wrong kind, newer version, broken seq), `ReplayMigrator` chain, `ReplayRecorder` (reset on rematch, `MAX_EVENTS`, reconnect snapshot), `ReplayIndex` (keyframes = state after full replay equals the host's final `viewOf`), `ReplayPresenter` (pause, speeds, skip).
- **Round trip:** a headless battle (as in `multiplayer.spec.ts`) recorded → envelope → JSON → parsed → replayed through an `EventPlayer` into a fresh `BattleState`: final view equals the engine's final view; the log book has the same lines.
- **Fixture:** `src/app/core/replay/testing/v1-singles.crply` (small, committed) must parse, play to the result and only use log keys present in both i18n files. It guards backward compatibility in every later release.
- E2E (Playwright): fight a random battle → "Replay speichern" → Sonstiges → Replays → play → jump to round 2 → result screen of the replay.

## 9. Phases

1. **Format + recording + storage:** `core/replay/` model, file, recorder, `ReplayStoreService`, the "Replay speichern" button, export / import. Measure sizes (section 6).
2. **Playback:** menu "Sonstiges", list page, `ReplayFlow`, control bar with play / pause, speeds, round jumps, event log.
3. **Polish:** filter / search, pins and the 100-replay limit, spectator view of a PvP replay ("Neutral ansehen" with `SpectatorPerspective` for any replay), opening `.crply` files from the OS (Android intent filter, iOS `CFBundleDocumentTypes`, Electron file association), real animation speed-up (time scale in `Fx`).

## 10. Texts (i18n)

Keys go into `public/assets/i18n/de.json` / `en.json`. New namespace `replay.*`; the menu entries go under `teamSelect.*` next to the other start page buttons.

| Key | DE | EN |
|---|---|---|
| `teamSelect.misc` | Sonstiges | Misc |
| `teamSelect.replays` | Replays | Replays |
| `battle.result.saveReplay` | Replay speichern | Save replay |
| `battle.result.replaySaved` | Replay gespeichert ✓ | Replay saved ✓ |
| `battle.result.replayAgain` | Nochmal ansehen | Watch again |
| `battle.result.toReplays` | Zur Replay-Liste | Back to replays |
| `replay.title` | Replays | Replays |
| `replay.empty` | Noch keine Replays. Nach jedem Kampf kannst du ihn auf dem Ergebnisbildschirm speichern. | No replays yet. After each battle you can save it on the result screen. |
| `replay.import` | Importieren | Import |
| `replay.export` | Exportieren | Export |
| `replay.rename` | Umbenennen | Rename |
| `replay.delete` | Löschen | Delete |
| `replay.deleteConfirm` | Replay „{{name}}“ wirklich löschen? | Really delete replay "{{name}}"? |
| `replay.pin` | Behalten | Keep |
| `replay.unpin` | Nicht mehr behalten | Stop keeping |
| `replay.limitReached` | Du hast schon {{max}} Replays. Ältestes Replay löschen? | You already have {{max}} replays. Delete the oldest one? |
| `replay.footer` | {{count}} Replays · {{size}} | {{count}} replays · {{size}} |
| `replay.filter.all` | Alle | All |
| `replay.filter.single` | Einzelspieler | Single player |
| `replay.filter.multi` | Mehrspieler | Multiplayer |
| `replay.filter.challenges` | Herausforderungen | Challenges |
| `replay.search` | Replay suchen | Search replays |
| `replay.outcome.win` | Sieg | Win |
| `replay.outcome.loss` | Niederlage | Loss |
| `replay.outcome.aborted` | Abgebrochen | Aborted |
| `replay.truncated` | unvollständig | incomplete |
| `replay.rounds` | {{n}} Runden | {{n}} rounds |
| `replay.defaultName` | {{player}} vs. {{opponent}} | {{player}} vs. {{opponent}} |
| `replay.import.invalid` | Keine gültige Replay-Datei. | Not a valid replay file. |
| `replay.import.newer` | Dieses Replay stammt aus einer neueren App-Version. Bitte aktualisiere die App. | This replay comes from a newer app version. Please update the app. |
| `replay.import.duplicate` | Dieses Replay ist schon gespeichert. | This replay is already saved. |
| `replay.import.replace` | Ersetzen | Replace |
| `replay.import.copy` | Als Kopie | As a copy |
| `replay.import.done` | Replay „{{name}}“ importiert. | Replay "{{name}}" imported. |
| `replay.shareTitle` | Replay teilen | Share replay |
| `replay.controls.play` | Abspielen | Play |
| `replay.controls.pause` | Pause | Pause |
| `replay.controls.speed` | Tempo {{speed}} | Speed {{speed}} |
| `replay.controls.prevRound` | Vorherige Runde | Previous round |
| `replay.controls.nextRound` | Nächste Runde | Next round |
| `replay.controls.round` | Runde {{n}} / {{total}} | Round {{n}} / {{total}} |
| `replay.badge` | REPLAY | REPLAY |
| `replay.details.recordedWith` | Aufgenommen mit Version {{version}} | Recorded with version {{version}} |
| `replay.mode.random` | Zufallskampf | Random battle |
| `replay.mode.custom` | Benutzerdefinierter Kampf | Custom battle |
| `replay.mode.cup` | Cup | Cup |
| `replay.mode.gyms` | Arenaleiter | Gym leaders |
| `replay.mode.eliteFour` | Top-Vier | Elite Four |
| `replay.mode.mastersEight` | Masters 8 | Masters 8 |
| `replay.mode.tournament` | Turnier | Tournament |
| `replay.mode.pvp1v1` | PvP 1 vs 1 | PvP 1 vs 1 |
| `replay.mode.pvp2v2` | PvP 2 vs 2 | PvP 2 vs 2 |
| `replay.mode.coop` | Koop gegen NPC | Co-op vs NPC |
| `replay.mode.coopRun` | Koop-Run | Co-op run |
| `replay.context.gym` | {{region}}, Arena {{n}} | {{region}}, gym {{n}} |
| `replay.context.eliteFour` | {{region}}, Kampf {{n}} | {{region}}, battle {{n}} |
| `replay.context.cup` | {{cup}}, Kampf {{n}} | {{cup}}, battle {{n}} |
| `replay.context.tournament` | Runde {{n}} | Round {{n}} |
| `replay.viewer.guest` | aus Sicht von {{name}} | from {{name}}'s view |
| `replay.viewer.spectator` | als Zuschauer | as a spectator |

`replay.mode.*` and the existing mode names in `de.json` / `en.json` should be checked against each other during implementation; existing keys are reused where they say the same thing.

## 11. Decisions and open questions

Decided (Philip, 2026-12-19):
- "Statistiken" and "Debug-Kampf" move into "Sonstiges" (section 7.1).
- No automatic saving; a replay is only stored when the player presses "Replay speichern" (assumption 1).
- At most 100 saved replays, counted by number, not by size (section 4).

No questions are open.

