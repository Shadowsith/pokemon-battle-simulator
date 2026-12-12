# Technical concept: Minigames ("Minispiele")

**Status:** phases 1 and 2 implemented (framework, Dynamo, Steinschlag, pages, highscores, sounds). Minigames in local multiplayer are implemented (section 7: two devices over the existing `core/multiplayer/` sessions, host-authoritative step streaming). Open: section 9, phase 3 and later; hot-seat 2 players on one device. Where the implementation differs from the first plan, the text below says so ("Implemented:").

## Context
Next to the battle modes, the app gets a small arcade corner: short party games that last 30–60 seconds, four Pokémon side by side, one of them played by the player, three by NPCs, with a winner podium at the end. The feel is that of the classic console party minigames from the Stadium era: one simple button mechanic, readable at a glance, a loud countdown, a short round, instant ranking.

The minigames have **nothing to do with the battle logic**. They do not use `core/battle/`, the battle engine, teams, moves or the battle page. They only share app-wide pieces: sprites, cries, the audio service, settings, i18n and the trainer avatar.

**Originality rule:** the games below take only the *mechanic* as inspiration (a timed "brace" reaction game and a button-mash charging game). Names, rules details, layout, art, backgrounds, sounds and music are our own. Nothing is copied from the Stadium games (no assets, no screens, no music, no level layout). Pokémon are shown with the existing Showdown sprites like everywhere else in the app.

## Assumptions (all confirmed, see section 10)
1. **Menu placement (decided):** "Minispiele" is a new button in the **main menu** of the start page, below "Herausforderungen" (not inside the Herausforderungen submenu from PR #1, because a minigame is not a challenge and needs no team). It is **never disabled**: no active team is needed.
2. **Phase 1 = two games, single player vs. 3 NPCs** on one device (decided). Local multiplayer (hot seat on one screen or over the existing `core/multiplayer/` sessions) comes later; the architecture is prepared for it (section 2.2).
3. **No Pokémon movement:** sprites stay in place. They only get effects that fit the move animation rule in `CLAUDE.md`: tint, glow, a squash (`scaleY`), a short shake (translate), particles around them. Never mirrored, turned or rotated.
4. **(Decided)** **Each player picks one Pokémon from a short list per game** (thematically fitting species), NPCs get the others. The pick is cosmetic only: all Pokémon play by the same rules.

---

## 1. The two starter games

### 1.1 "Steinschlag" (brace reaction game, uses *Härtner*)
**Idea:** Four shell / cocoon Pokémon sit at the bottom of a rocky slope. Rocks tumble down at random times into random lanes. Each player has one button: **Härtner**. While Härtner is active the Pokémon is hard and a rock bounces off. But being hard costs: you cannot stay hard forever.

**Rules (first draft, tunable in one config object):**
- Round length **45 s** (decided, the default for every minigame for now; a constant in the game config), countdown 3-2-1, "Los!".
- Each lane has a **shadow** that grows on the ground before a rock lands (≈ 0.9–1.4 s warning, shorter over the round). Sometimes a rock lands in two lanes at once, late in the round in all four.
- **Härtner is hold-to-brace (decided)** (press and hold, release to relax). A **Härte-Leiste** (gauge) drains while hard and refills while soft. Empty gauge = forced soft for 1.5 s ("erschöpft"). This stops "always hold".
- Rock hits a **soft** Pokémon: −1 point, the sprite shakes and is stunned 1 s (cannot brace). Rock hits a **hard** Pokémon: +1 point, "Klonk!". A perfect brace (pressed in the last 150 ms before impact) gives +2 and a sparkle.
- Decoys (late in the round): a pebble shower that looks like a rock but does nothing; bracing for it only wastes gauge.
- Highest score wins; ties share the place.

**Pokémon pool (Gen 1–6, all learn Härtner):** Safcon (Metapod), Kokuna (Kakuna), Schaloko (Silcoon), Panekon (Cascoon), Puponcho (Spewpa), Kleinstein (Geodude), Kabuto – checked against the Gen 6 learnsets (Shelgon and Shellder do not learn Härtner and were dropped). The list lives in `harden-config.ts`.

**Visuals:** hard state = grey metallic tint + slight `scaleY(0.94)` squash + an outline glow; hit = translate shake + dust particles; rock = an `FxGlyphs`-style rock element falling straight down its lane. New SVG backdrop "Geröllhang" from `scripts/build-backgrounds.mjs`.

### 1.2 "Dynamo" (button-mash charging game)
**Idea:** Four Electric Pokémon each sit on their own generator that lights a tower of lamps. The players hammer their button to charge. The more taps, the higher the lamps light up.

**Rules (first draft):**
- Round length **45 s** (decided, same as every minigame for now), countdown, "Los!". The charge leak keeps the whole round relevant: a pause in the middle costs energy, so pacing your tapping matters.
- Each tap adds charge; charge leaks slowly, so pausing loses power. Charge drives a **lamp tower** (10 levels) and the total energy (the score) is the integral of charge over time.
- **Pure mashing (decided):** one button, no spark bonus, no overload. Spark bonus and overload are noted as possible later variants in 1.3, not part of the first version.
- Highest energy wins.

**Pokémon pool:** Pikachu, Voltobal (Voltorb), Magnetilo (Magnemite), Elekid, Pachirisu, Emolga, Dedenne, Plusle, Minun – final list in the game config.

**Visuals:** charging = yellow glow pulsing faster with the charge, small spark particles; the top lamp flashes when reached; lamps on an SVG power-plant backdrop "Kraftwerk". No sprite movement.

### 1.3 Later candidates (not in phase 1, same "no movement" rule)
Listed only to check that the framework is wide enough:
- *Dynamo variants*: a spark bonus (a second button during a short spark window) and an overload (staying at the top lamp too long halves the charge). Deliberately left out of the first Dynamo.
- *Memory / "Wer ist das?"*: silhouettes appear, tap the right one first (uses sprites + `species-names.de`).
- *Schlafmützen-Wache*: tap when a sleeping Pokémon's eyes open, not before (pure reaction timing).
- *Beerenwaage*: tap to drop berries onto a scale, stop at the target weight (timing / estimation).
- *Echo*: a cry sequence plays, repeat it on four buttons (memory, uses cries).

### 1.4 Survey: Stadium 1 + 2 minigames as base ideas
All 21 minigames of the international Pokémon Stadium (9) and Pokémon Stadium 2 (12), checked against the "no movement" rule (assumption 3). The original titles are **references only**, to know where a mechanic comes from. Our games get their own names, rules details, layout, art and sound (originality rule). Descriptions are from memory and only as precise as the mechanic needs.

**A. Works without movement (good candidates)**

| Reference (game) | Pokémon there | Core mechanic | Our base idea |
|---|---|---|---|
| Rock Harden (S1) | Safcon, Kokuna | brace against falling rocks | **Steinschlag** – implemented |
| Thundering Dynamo (S1) | Pikachu, Voltobal | press buttons to charge a generator | **Dynamo** – implemented (pure mashing) |
| Snore War (S1) | Traumato | a pendulum swings; press when it passes the centre to put the others to sleep; a sleeping player mashes to wake up | **Hypnose-Pendel** – implemented: a pendulum (our own prop) swings over the four lanes; tap in the centre window = the others fall asleep (blue tint, "Zzz" particles), they must mash to wake; tapping off-centre puts **yourself** to sleep. Most hits wins (id `snore`). Pool: Traumato, Hypno, Natu, Pummeluff |
| Clefairy Says (S1) | Piepi | a sequence of directions is shown, repeat it; a mistake is punished | **Nachmacher** – implemented: a growing sequence of 4 direction symbols flashes with one tone each, repeat it on a four-button pad (arrows/WASD/1-4); +1 per symbol, +2 bonus; a mistake or timeout = stunned for one round (id `repeat`). Pool: Piepi, Pii, Pummeluff, Togepi |
| Clear Cut Challenge (S2) | Sichlor, Scherox | a log passes by, slash exactly at the mark | **Kerbenschnitt** – implemented: a log slides past each lane, tap when the mark crosses the line; score by distance to the mark, perfect cut = sparkle. Slash is an effect (claw glyph), not a sprite move (id `cut`). Pool: Sichlor, Scherox, Pinsir, Kapilz |
| Pichu's Power Plant (S2) | Pichu | charge, but keep the charge inside a zone; overcharging shocks you | *Spannungshalter*: tap to raise the charge, it decays; time inside the green zone scores, over the top = shock + stun. Reuses the Dynamo code (the "overload" variant from 1.3) |
| Streaming Stampede (S2) | parade of Pokémon | count how many of one species pass by | **Zählparade** – implemented: a parade of sprites marches along one shared band behind the four lanes (the players' sprites stay put); the target species is announced by sprite and name (`species-names.de` via `GameNameService`); every tap counts +1, at the end the raw counts are rated by closeness (`10 − |count − actual|`, an exact count adds a +5 bonus) so the closest count wins and two exact counters tie (id `stampede`). NPCs count every target passing the middle of the band with a difficulty accuracy. Pool: Bisasam, Schiggy, Pikachu, Pummeluff, Mauzi, Enton, Karpador, Evoli |
| Eager Eevee (S2) | Evoli | a cover lifts; grab when it is food, not when it is a decoy | **Zugriff** – implemented: covers in each lane lift at random times; tap only while a berry shows (+1, the berry flies to the sprite), a decoy (Voltorb) costs −1 + stun (id `grab`). Pool: Evoli, Mauzi, Schlurp, Snubbull |

**B. Original needs movement, but the core works stationary (adaptable)**

| Reference (game) | Pokémon there | Original | Stationary adaptation |
|---|---|---|---|
| Magikarp's Splash (S1) | Karpador | mash to jump as high as possible | *Fontäne*: mashing builds a water column in front of the sprite instead of a jump; highest column at the end wins. Close to Dynamo, so low priority |
| Dig! Dig! Dig! (S1) | Sandan | alternate two buttons to dig down | *Brunnenbohrer*: alternate two buttons in rhythm, a depth gauge goes down in front of the sprite; same button twice = a slip. Needs a two-button input (fits `buttons[]`) |
| Sushi-Go-Round (S1) | Schlurp | walk along a counter and eat dishes | *Beerenband*: a conveyor runs past each lane, tap to eat the passing berry; rare berries give more, bad ones stun. The sprite stays, the band moves |
| Ekans' Hoop Hurl (S1) | Rettan, Digda | throw at Digda that pop out of holes | *Kuckuck*: Digda-like pop-ups in each player's own field, tap the right one while it is up (touch aim, keys 1–3). No thrown Pokémon |
| Egg Emergency (S2) | Chaneira | catch falling eggs, avoid the bad ones | *Eierfang*: the inverse of Steinschlag on the same lane engine: tap to catch an egg in the catch window, let decoys fall. Pool: Chaneira, Heiteira, Kangama |

**C. Movement is the core (not suitable)**

Run, Rattata, Run (S1, race with hurdles), Gutsy Golbat (S2, flying and collecting), Topsy-Turvy (S2, pushing each other out of a ring), Furret's Frolic (S2, running and collecting), Barrier Ball (S2, sliding to block balls), Rampage Rollout (S2, rolling race), Tunnel Tumble (S2, tunnel race), Delibird's Delivery (S2, moving to catch presents).

**Suggested order** (most reuse first): *Spannungshalter* (Dynamo code), *Eierfang* (Steinschlag lanes), *Hypnose-Pendel*, *Kerbenschnitt*, *Zugriff*, *Zählparade*, *Nachmacher*; the B group after that.

## 2. Framework (`core/minigames/`)
Angular-free and DOM-free like `core/battle/`, so the rules are unit-testable with a fake clock.

```
core/minigames/
  minigame.ts            interface MinigameDef, MinigameGame (base class), shared types
  minigame-registry.ts   MINIGAMES, minigameById(id)
  minigame-clock.ts      fixed-step tick loop (60 Hz), injectable time source
  minigame-rng.ts        seeded RNG (reuses the engine's rng implementation, no Math.random)
  minigame-player.ts     MinigamePlayer: slot, species, score, place
  minigame-session.ts    MinigameSession: game + seats + clock + sink (the one loop)
  seat-controller.ts     SeatController base, LocalSeat, NpcSeat (RemoteSeat later)
  minigame-sink.ts       MinigameSink port (DomMinigameSink lives in the page)
  npc-brain.ts           NpcBrain base: reaction time, accuracy, tap rate by difficulty
  results.ts             ranking, ties, podium
  harden/                "Steinschlag"
    harden-config.ts     all tunables (times, gauge, scores, species pool)
    harden-game.ts       class HardenGame extends MinigameGame
    harden-npc.ts        class HardenNpc extends NpcBrain
  dynamo/                "Dynamo"
    dynamo-config.ts
    dynamo-game.ts       class DynamoGame extends MinigameGame
    dynamo-npc.ts        class DynamoNpc extends NpcBrain
```

### 2.1 Base class (sketch)

```ts
export interface MinigameDef {
  readonly id: string;                 // 'harden', 'dynamo'; stored in highscores, never renamed
  readonly labelKey: string;           // i18n
  readonly rulesKey: string;           // short how-to text on the intro screen
  readonly speciesPool: number[];      // dex numbers
  readonly buttons: MinigameButton[];  // e.g. [{ id: 'main', labelKey: 'minigames.harden.button' }]
  create(setup: MinigameSetup): MinigameGame;
}

export abstract class MinigameGame {
  protected readonly players: MinigamePlayer[];
  protected readonly rng: MinigameRng;
  /** Elapsed round time in ms; the clock calls step() at a fixed rate. */
  protected time = 0;

  /** Input from a human or an NPC brain; 'down' / 'up' events per button. */
  abstract input(slot: number, button: string, kind: 'down' | 'up'): void;
  /** Advances the rules by one fixed step and returns what happened (for view + sound). */
  abstract step(dtMs: number): MinigameEvent[];
  /** Read-only snapshot for the view (gauges, rocks, lamps, scores). */
  abstract view(): MinigameView;

  get finished(): boolean;
  results(): MinigameResult[];
}
```

- **Events, not callbacks:** `step()` returns events like `{ kind: 'rockHit', slot, hard: true }`. The page turns them into sounds and CSS effects. This mirrors the battle engine's presenter idea in a much smaller form and is the hook for multiplayer later (events can be broadcast).
- **NPC brains** see the same `view()` the player sees (a shadow, the lamp level) and react after a random reaction time drawn from their difficulty. They never read hidden state (e.g. the next rock's time before its shadow shows). Three difficulties in settings: Leicht / Normal / Schwer.
- **Fixed step + seeded RNG** makes a round reproducible from its seed, which keeps tests deterministic and later lets two devices run the same round.

### 2.2 Multiplayer-ready from day one
Phase 1 is single player vs. NPCs only (decided). The architecture is still cut so that multiplayer is an add-on, not a rewrite. The rules, the seats and the screen never know whether a seat is a local human, an NPC or a remote player.

**Seats and controllers.** Each of the four slots is a *seat* driven by a `SeatController`, the minigame counterpart of the battle engine's `SideController`:

```ts
export abstract class SeatController {
  constructor(readonly slot: number) {}
  /** Called every fixed step with the slot's view; returns the inputs it makes this step. */
  abstract poll(view: MinigameView, time: number): MinigameInput[];
}
// Phase 1:
class LocalSeat extends SeatController {}   // buffers pointer / key events from MinigameInputService
class NpcSeat extends SeatController {}     // wraps the game's NpcBrain
// Later, no change to the game or the page:
class RemoteSeat extends SeatController {}  // inputs that arrived over the session (host side)
```

**One driver, one loop.** `MinigameSession` (Angular-free, in `core/minigames/`) owns the game, the seats and the clock. Each fixed step it polls every seat, feeds the inputs to `game.input()`, calls `game.step()` and hands the resulting events to a `MinigameSink`. The page only provides a sink (`DomMinigameSink`: sounds + CSS effects) and an input source. This is the same split as engine ↔ `BattlePresenter` ↔ `DomPresenter`.

**Rules for the game classes, so they stay network-friendly:**
- Inputs are plain data with a step number: `{ slot, button, kind: 'down' | 'up', step }`. Never DOM events.
- Events and the view are plain JSON (no class instances, no functions, no DOM refs), so they can be sent over the wire unchanged.
- All randomness through the seeded `MinigameRng`, all time through the fixed step counter; no `Math.random`, no `Date.now`, no `requestAnimationFrame` inside `core/minigames/`.
- `game.snapshot()` / `MinigameGame.restore(snapshot)` from the start: needed later to resync a guest that joins late or lags; in phase 1 only used by tests.
- `view(slot)` takes the viewer's slot, so a later guest sees its own lane highlighted (like `perspective` in battles); phase 1 always passes the local slot.

**What multiplayer adds later (section 7), without touching the games:** a `RemoteSeat` on the host, a `BroadcastMinigameSink` + a fan-out sink (host screen + broadcast, like `FanOutPresenter`), a guest-side `MinigameEventPlayer` that renders received events through the same `DomMinigameSink`, and a new message kind in `core/multiplayer/protocol`. Hot seat on one device is just two `LocalSeat`s with different keys.

## 3. Pages (`pages/minigames/`)
Routes in `app.routes.ts`:
- `/minigames` → `MinigamesPage`: a grid of game cards (title, small preview sprite pair, best score).
- `/minigames/:id` → `MinigamePlayPage`: hosts one game through the phases below.

Phases of the play page (one signal, like the tournament's config ↔ bracket switch):
1. **Intro:** title, rules text, the button(s) explained, pick your Pokémon from the pool (NPCs get three others at random), "Start".
2. **Countdown:** 3-2-1-Los, the four Pokémon visible.
3. **Playing:** the game view component, a big on-screen button (touch) plus keyboard (`Space` / `Enter`) and gamepad (A = game button, D-pad / stick = pad buttons; see `docs/controller-support.md`). Timer bar on top, scores per lane.
4. **Result:** podium (1st–4th with sprites and scores), the winner's cry, "Nochmal" / "Anderes Spiel" / "Zurück". New highscore is highlighted.

Component split so no file grows large:
```
pages/minigames/
  minigames.page.*                 list
  minigame-play.page.*             phase switch, clock, input, sounds
  components/
    minigame-intro/                pick + rules
    minigame-countdown/
    minigame-podium/
    minigame-button/               big press/hold button (pointer + keyboard)
  games/
    harden-view/                   renders HardenGame.view(): lanes, shadows, rocks, gauges
    dynamo-view/                   renders DynamoGame.view(): generators, lamp towers
  services/
    minigame-runner.service.ts     owns the clock loop (requestAnimationFrame → fixed steps)
    minigame-input.service.ts      maps pointer / keys to input(slot, button, kind)
    minigame-score.service.ts      highscores in localStorage
```
Styles: a shared `_minigame-stage.scss` partial for the four-lane layout (2×2 on narrow phones in portrait, 1×4 in landscape / desktop).

**Input fairness on touch:** `pointerdown` (not `click`) for low latency; `touch-action: none` on the button; a minimum interval of ~40 ms between counted taps so a bouncing finger or a held auto-repeat key does not count twice (`keydown` repeats ignored via `event.repeat`).

## 4. Sound, music, backgrounds
- **Sound effects:** original synthesized clips via `scripts/synth-move-sounds.mjs`, recipes in a new `recipes/minigames.mjs`, output to `public/assets/sounds/misc/free/` (like `ball_open`). Needed: countdown beep, "Los!" gong, rock tumble, brace "klonk", hit thud, perfect sparkle, generator hum (loop), top-lamp ding, round end whistle, podium fanfare. `AudioService` gets a small `minigameSfx(id)` method using the existing misc lookup.
- **Cries:** the existing cries for the pick screen and the winner.
- **Music:** one original upbeat minigame theme via `scripts/free-music/build.py` (recipe in the generation module it fits, theme id `minigame`), played with `playMusicTrack`. Until it exists the page runs without music (the audio service is a no-op for missing files).
- **Backgrounds:** two new SVG scenes, `geroellhang` and `kraftwerk`, drawn by `scripts/build-backgrounds.mjs` (recipes in `scripts/backgrounds/`). They are only used by the minigame views, not by `battle-background`.
  *Implemented:* for now both scenes are pure CSS gradients in the view components (slope with boulders, power-plant grid); the SVG scenes stay a polish step.

## 5. Persistence and settings
- `pbs.minigameScores`: per game id the best score, the date and the species, plus the count of wins. Sanitized on load (unknown game ids dropped).
- New settings in `SettingsService`: NPC difficulty for minigames (Leicht / Normal / Schwer, default Normal). Sound and music follow the existing audio settings.
  *Implemented:* the difficulty is chosen on the intro screen and stored with the last picked species in `pbs.minigamePrefs` (`MinigameScoreService`), not in the settings page.

## 6. i18n
New `minigames.*` block in `de.json` and `en.json`: `teamSelect.minigames`, `minigames.title`, `minigames.start`, `minigames.again`, `minigames.otherGame`, `minigames.countdownGo`, `minigames.place.{1..4}`, `minigames.newRecord`, and per game `minigames.<id>.{name,rules,button,…}` (e.g. `minigames.harden.exhausted` = "Erschöpft!", `minigames.dynamo.button` = "Laden!").

## 7. Multiplayer (implemented for sessions; hot seat open)
- **Over the existing sessions (implemented):** a new mode `minigame` in the `/multiplayer` lobby. The host picks the game and the NPC difficulty; both seats pick their Pokémon right in the lobby (`mgPick`, shown per seat as the species sprite) — the play page opens straight into the countdown (`/minigames/:id?mp=1`). No teams are needed; a seat is ready without a team.
  - **The host simulates and streams; the guest never calculates** (the battle engine's rule). The host's `BroadcastMinigameSink` (`core/multiplayer/minigame-link.ts`, the counterpart of the engine's `BroadcastPresenter`) sends one `mgFrame { step, events, view }` per simulated step: the step's events plus the **full view for the guest's slot** (the games' views are small JSON, 60 frames/s is trivial for LAN/TCP). Because every frame carries the whole view, no determinism is needed on the wire and a reconnecting guest simply resumes with the next frame.
  - **The guest renders:** `MinigameEventPlayer` (`core/minigames/minigame-event-player.ts`) feeds each frame's events into its `DomMinigameSink` and puts the frame's view on the screen; stale/repeated frames are dropped. Its button presses go to the host as `mgInput` batches; the host's `RemoteSeat` (`core/minigames/remote-seat.ts`) buffers them and releases them at the next step, like a `LocalSeat`.
  - **Round start:** the `mgStart` message carries game id, seed, NPC difficulty and the four lanes (`MinigameStartConfig`; humans keep slot = seat, the NPC lanes are drawn species-wise from the pool, seeded). Both devices run the countdown locally.
  - **Round end:** the host sends `mgEnd` with the ranking; both show the podium (no highscores in multiplayer). "Nochmal" reuses the battle rematch vote — once both seats confirmed, the host sends a fresh `mgStart` (new seed, same lobby picks) and both play pages restart in place.
  - **Disconnects:** like the coop battle. If the guest is lost for good, the host swaps its lane for an NPC (`MinigameSession.replaceSeat`, brains of the chosen difficulty). If the host is lost, the guest's round ends and it returns to the multiplayer page; during the grace period the play page shows a "Verbindung verloren – warte …" banner.
  - **Protocol (v5):** `mgStart` / `mgFrame` / `mgEnd` (host → guest), `mgPick` / `mgInput` (guest → host); the lobby carries `game` and per-seat `species`; `SessionInfo` advertises the game so the join list shows it. All messages are guarded in `protocol.ts`. Covered by `minigame-link.spec.ts` (a full round over `LoopbackTransport`), `minigame-mp.spec.ts`, the protocol spec and an E2E run with two tabs (`e2e/minigame-multiplayer.spec.ts`).
- **Hot seat on one device (open):** up to 2 players on one screen, each with their own big button (left/right half) and keys (`A` / `L`). Only needs two `LocalSeat`s; no network.

## 8. Tests
- `harden-game.spec.ts`: rock on hard = +1, on soft = −1 + stun, perfect brace window, gauge drain / refill / exhaustion, decoys cost gauge only, round ends at 45 s, same seed = same rock schedule.
- `dynamo-game.spec.ts`: taps raise charge, leak without taps, charge capped at the top level, repeat inputs inside 40 ms ignored, score = integral of charge.
- `npc-brain.spec.ts`: reaction times inside the difficulty range, NPCs never act before a cue is visible.
- `results.spec.ts`: ranking with ties.
- `minigame-session.spec.ts`: four `NpcSeat`s play a full round headless; same seed + same inputs = same events and results; `snapshot()` → `restore()` → continuing gives the same result as never pausing.
- `stampede-game.spec.ts`: same seed = same parade (a different one otherwise), members stay inside the round, the target appears within [minTarget, maxTarget], taps raise the count (debounce window), the answer stays hidden until the reveal on the last step, closeness rating (exact = bonus, off = `10 − diff`), two exact counters tie, the shared parade looks the same from every lane, NPC accuracy by difficulty.
- `minigame-score.service.spec.ts`: save, best only, sanitize.
- E2E smoke (`e2e/`): start page → Minispiele → Dynamo → start → (clock sped up in test mode) → podium shown.

## 9. Phases
1. **Framework + Dynamo:** done.
2. **Steinschlag:** done (view with CSS background, sound recipes in `scripts/move-sounds/recipes/minigames.mjs`).
3. **Multiplayer over sessions:** done (section 7; two devices, host-authoritative step streaming).
4. **Polish (open):** minigame theme music via `scripts/free-music/build.py`, SVG backgrounds `geroellhang` / `kraftwerk`. (Gamepad input: done.)
5. **Later (open):** hot-seat 2 players, more games from 1.3, a "Minispiel-Cup" (several games in a row, points per placement).

## 10. Decisions
All open questions are answered:
- Härtner is held (with the gauge).
- Dynamo starts as pure mashing, without spark or overload.
- Phase 1 is single player vs. NPCs only; the architecture is prepared for multiplayer (2.2).
- "Minispiele" sits in the main menu.
- A round lasts 45 s.
- Minigames are independent of the active team: the player picks freely from the game's species pool.
