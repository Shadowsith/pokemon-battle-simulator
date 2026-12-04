# Technical concept: tournament mode ("Turnier")

**Status:**
- Part A, single player: **implemented**. It describes the code as built.
- Part B, multiplayer tournament: **implemented** (2026-12-04). Section B0 lists where the code differs from the concept below.
- Part C, multiplayer tournament with up to 16 players (local network): **implemented** (2026-12-04). Section C0 lists where the code differs from the concept below.

## Context
The app has single fights (random / Custom Battle) and linear runs (Arenaleiter, Top-Vier). A knockout tournament adds a new mode. The player and 3/7/15 NPC trainers are placed in a bracket, which is shown as a diagram. The player fights their own matches; NPC-vs-NPC matches get an instant result. The tournament uses the same random-opponent settings as Custom Battles.

Decisions (confirmed):
- Bracket sizes: **4, 8 or 16** entrants.
- NPC vs NPC: **instant result**, a weighted random pick by team strength. No fight is shown.
- Between rounds: **full heal**. Nothing carries over, so `RunCarry` is not used.
- Opponents: **one shared set of random settings**. Each NPC rolls its own team and trainer sprite when the tournament is created. Teams stay fixed for the whole tournament and are shown in the bracket.

---

# Part A: single player (implemented)

## A1. Shared random-opponent settings (`core/models/custom-battle.model.ts`)
- `RandomOpponentRules` holds the opponent-roll part of the settings: `format`, `opponentCount`, `forceDistinctTypes`, `distinctTypes`, `forceSingleType`, `singleType`, `background`.
- `CustomBattleConfig extends RandomOpponentRules` and adds the Custom-only fields `mode`, `team` and `avatarId`.
- Helpers:
  - `defaultOpponentRules()`
  - `clampRules(r)`: enforces the format, count and type rules.
  - `sanitizeRules(raw)`: reads stored data.
  - `rulesToNpcOptions(r)`: turns the rules into `NpcTeamService` options.
- `custom-battle.service` sanitizes through these helpers. Saved presets still load.

## A2. Shared settings UI (`shared/opponent-rules/opponent-rules.component.ts`)
A standalone component. Its inputs are `rules` and an optional `countLabel`; its output is `rulesChange`. It applies `clampRules` itself and holds:
- format (singles/doubles, with the `canDouble` hint)
- team size stepper
- distinct-types / single-type toggles and type chips
- background select

The Custom Battle page and the tournament page both embed `<app-opponent-rules>`. Form styles shared by the config pages live in `shared/styles/_config-form.scss`.

## A3. Pure bracket logic (`core/battle/tournament-bracket.ts`)
`TournamentBracket` is an Angular-free class over entrant ids. A match is `{ a, b, winner }`; `a` and `b` stay `null` until the matches that feed them are decided.

| Member | Behaviour |
|---|---|
| `static create(ids, rng = Math.random)` | Shuffles the ids (Fisher–Yates) and builds `size/2, size/4, …, 1` matches. It fills round 0 and throws unless the size is a power of two (≥ 2). |
| `static from(raw, ids)` | Rebuilds a bracket from JSON. It returns `null` unless every round has the right length, every id is in `ids`, and every winner is one of the match's two entrants. |
| `openMatch(id)` | Returns `{ round, index, match }` for the undecided match with both slots filled in which `id` plays, or `null` (the entrant is out, waiting, or the champion). |
| `record(round, index, winnerId)` | Sets the winner and moves them into slot `a` (even index) or `b` (odd index) of match `index/2` in the next round. It ignores an unknown winner and an already decided match. |
| `resolveRound(round, strength, rng, except?)` | Decides every open match of one round that does not involve `except`. P(A) = sAᵏ / (sAᵏ + sBᵏ) with `STRENGTH_EXPONENT = 4`, and each strength is at least 1. |
| `resolveAll(strength, rng)` | Resolves round by round until a champion exists. It is used after the player is knocked out. |
| `champion()`, `isFinished()`, `rounds`, `roundCount`, `toJSON()` | Read access and persistence. |

The spec (`tournament-bracket.spec.ts`) checks the following:
- 2/3/4 rounds for 4/8/16 entrants, and power-of-two sizes only
- `record` advances the winner and ignores foreign winners
- `except` is never decided
- a seeded rng gives the same results
- the stronger team wins most of many trials
- a JSON round-trip works, and broken data is rejected

## A4. Model (`core/models/tournament.model.ts`)
- `TOURNAMENT_SIZES = [4, 8, 16]` and `TournamentSize`.
- `TournamentConfig extends RandomOpponentRules { size }`, with `defaultTournamentConfig()` (size 8), `isTournamentSize` and `clampTournamentConfig`.
- `TournamentMon { speciesNum, name, types, moves (@pkmn/sim ids), item }`. This is the stored roll, in the shape `BattleSetupService.setOpponentMons` accepts.
- `TournamentEntrant { id, name, trainerId, isPlayer, team, strength }`. The player's `team` is empty because they fight with the active team.
- `Tournament { config, entrants, rounds, status: 'active' | 'won' | 'lost', lostTo }`:
  - It stores the bracket's JSON (`rounds`), not the class.
  - `lostTo` is the *name* of the entrant who knocked the player out.
- `PLAYER_ENTRANT_ID = 'player'`.
- `roundLabelKey(round, roundCount)` names a round by its distance from the final: final, semi, quarter, round of 16, else generic.

## A5. Service (`core/services/tournament.service.ts`)
The service is `providedIn: 'root'`. It holds its state in signals and persists to localStorage under `pbs.tournament`.

- **Signals:**
  - `tournament`
  - `bracket`: rebuilt by `TournamentBracket.from` on every change
  - `nextMatch`: the player's `openMatch`, only while the status is `active`
  - `currentOpponent`
  - `champion`
  - helper `entrant(id)`
- **`create(config)`:**
  - Clamps the config.
  - Rolls `size − 1` NPC teams and the sprites in parallel.
  - **Sprites:** shuffles `TrainerRosterService.all()` without the player's avatar, and gives each NPC a different one. A tiny pool (missing manifest) repeats sprites instead of leaving gaps.
  - **Names:** `trainerLabel(trainerId)`. A repeated name gets a counter ("Ass-Trainer 2").
  - **Teams:** `NpcTeamService.generate(opponentCount, rulesToNpcOptions(cfg))`. If the type rules give too few Pokémon for the format (a rare mono type), the team is rolled again without type rules.
  - **Strength:** the sum of each Pokémon's level-100 stat line from the existing `DamageCalcService.statLine()`. No new lookup was added.
  - **Player entrant:** id `player`, name "Du", sprite = the trainer avatar from settings, strength 0.
  - Builds the bracket with `TournamentBracket.create` and saves it.
- **Hand-off:**
  - `setPending()` stores `{ opponent, config }` as a `TournamentFight`.
  - `takePending()` hands it to the battle screen exactly once.
- **`recordOutcome(won)`:**
  - Records the player's open match.
  - On a win, it calls `resolveRound(thatRound, …, except = player)`. The status becomes `won` once the player is champion; otherwise it stays `active`.
  - On a loss, it calls `resolveAll`, so the bracket still ends with a champion, and sets the status to `lost` with `lostTo`.
- `reset()` clears both the state and the pending fight.
- `route = '/tournament'`.
- `sanitizeTournament(raw)` is exported. It rejects the stored data if:
  - the size is wrong
  - an entrant is missing or broken
  - an id appears twice
  - the `player` entrant is missing
  - an NPC has no team
  - the bracket is invalid or does not fit the size
  - the status is unknown

  Unknown items become `null` through `knownItemId`.

The spec (`tournament.service.spec.ts`) checks:
- resume from storage
- the one-time hand-off
- a win advances and decides the round's other matches
- three wins mean `won`
- a loss resolves the bracket to a champion
- broken stored data is rejected

## A6. Battle screen hookup
- `pages/battle/services/battle-setup.service.ts`:
  - `readonly tournament = inject(TournamentService).takePending()` is the third opponent source, next to Custom Battle and challenge runs.
  - `prepare()`: `setOpponentMons(opponent.team)`, `npcAvatarId` = the entrant's sprite, `npcNameOverride` = the entrant's name. The music is random, because `runMusic` only covers gym and Elite Four runs.
  - `pickFormat()` uses `config.format`. The existing rule still applies: fewer than 2 player Pokémon means singles.
  - `pickScene()` uses `config.background`, and `'random'` rolls `randomOutdoorScene()` for each match.
  - No `applyRunCarry`: every match starts at full HP.
- `pages/battle/battle.page.ts`:
  - `inRunBattle` covers challenge runs and tournament matches, so the result screen shows "Weiter".
  - `continueRun()` handles both. For a tournament match it calls `tournament.recordOutcome(won)` and navigates to `tournament.route`.

## A7. Pages
- Route `tournament` in `app.routes.ts`. The hub button "Turnier" (`team-select`) is disabled unless `teamService.activeReady()`.
- `pages/tournament/tournament.page.*`:
  - **Config view:**
    - size chips (4/8/16)
    - `<app-opponent-rules>` with the label "pro Team"
    - "Turnier starten", with a "starting" loading state while the teams are rolled
    - The format falls back to singles if the active team has fewer than 2 Pokémon (`canDouble`).
  - **Bracket view:**
    - `<app-tournament-bracket>` and a hint line.
    - **Next-match card:** the round label ("Viertelfinale", via `roundLabelKey`, recomputed on language change), the opponent's sprite and name, their team sprites, and "Kampf starten" (`setPending()` → `/battle`).
    - "Aufgeben" resets the tournament.
  - **End states:**
    - "won"
    - "lost to X, champion Y"
    - each with "Neues Turnier" and "Zum Menü"
  - **Team sheet:** tapping an NPC entrant opens an overlay with that entrant's team.
  - **Reload:** the service reloads from localStorage, so a reload resumes.
- `pages/tournament/tournament-bracket/`:
  - An input-driven component: inputs `rounds`, `entrants` and `nextKey` (`"round:index"` of the player's open match); output `entrantSelected`.
  - One column per round, with matches grouped in feeding pairs and CSS connector lines.
  - The winner is shown bold, the loser dimmed, and the player's path and next match are highlighted.
  - It scrolls sideways on phones.

## A8. Verification (done)
- Karma specs for the bracket and the service, listed above. `custom-battle.model.spec` stays green.
- E2E: `e2e/single-player.spec.ts` › "tournament match reaches the battle page".

---

# Part B: multiplayer tournament

## B0. As built (2026-12-04)
The concept below was implemented with these differences and simplifications:
- **Entrant ids** are `seat0` / `seat1` (`seatEntrantId(seat)` in `tournament.model.ts`). `TournamentEntrant` got no `seat` field.
- **`sanitizeTournament(raw, humanIds)`** stays in `tournament.service.ts`.
- **`TournamentRun`** (`core/multiplayer/tournament-run.ts`) names its methods `report`, `finalMatch`, `voteFinal`, `recordFinal` and `forfeit`. `state` is the `Tournament` itself; there is no busy marker, so the other device never shows "X kämpft gegen Y".
- **No `HostSession.begin()` / `startBattle()`**:
  - `HostSession.setTournament(state)` broadcasts the state, keeps it, and sends it to every guest the host welcomes (a reattach included).
  - New devices are already turned away because both seats stay taken.
  - The final is the only battle of a tournament, so the host starts it with the plain `start({ tournament, background })`.
- **1 vs 1 modes:** `isOneVsOneMode(mode)` in `events.ts` (`'pvp-1v1'` and `'tournament'`) drives `assignmentFor` and the full teams in `emitStart`.
- **Session lifetime:** `BattleFlowService.dispose()` does not leave the session after a final (`config.tournament`), so the hub still shows the result.
- **Tournament end:** "Neues Turnier" was left out. The hub's end state only offers leaving the session.
- **Shared UI:** the bracket got a `highlightId` input. The opponent display and the team sheet were extracted as `tournament-opponent` / `tournament-team-sheet`, and the panel styles as `pages/tournament/_tournament-panel.scss`.
- **Final result:** the PvP final's result reaches the bracket from `BattleFlowService.finish()` on the host (`SessionService.recordTournamentFinal`). The E2E test does not reach the final; specs cover the start config and the vote / record logic.

## B1. Goal
Two players on two devices (local multiplayer, `core/multiplayer/`) enter **one shared bracket** filled up with NPC trainers. The bracket, the NPC field and the results are the same on both devices.

Confirmed scope:
- **2 players.** Exactly two human entrants (host + one guest). Up to 16 players are planned in Part C.
- **Parallel NPC matches.** Each player fights their own matches against NPCs at the same time as the other player. Neither waits for the other.
- **Meeting only in the final.** The two players start in opposite halves of the bracket, so they can meet at most in the final. That match is a real **PvP battle** over the existing host/guest link.

## B2. Decisions
"Players", "Seeding" and "Human vs NPC" (parallel play) were confirmed (see B1); the other rows were implemented as proposed.

| Topic | Decision | Why |
|---|---|---|
| Players | **2** (seats 0/1, `maxSeats: 2`) | Same as all current modes. The transports and session have only been tested with one guest. Section B9 lists what 3–4 players need. |
| Sizes and rules | Same as single player: 4/8/16 entrants, `RandomOpponentRules`. The **host** chooses them in the lobby. | Reuses `TournamentConfig` and `<app-opponent-rules>`. |
| Seeding | The two players start in **opposite halves** of the bracket. Positions within each half are random. | They can only meet in the final, and neither player ever waits for the other before that (see B5). |
| Human vs NPC | Played **locally** on the player's own device with the single-player battle path. The device reports the result to the host. | No engine or protocol work for these matches. Both players can fight at the same time. Trusting the guest's report is fine for local play (the same trust model as today: the guest already receives the full opposing party, see `multiplayer-server-concept.md`). |
| Human vs human | A **PvP 1 vs 1 battle** over `BattleLink`, with the host's engine as authority. It uses the tournament format (singles or doubles) and full teams (up to 6). | Reuses the whole PvP stack. |
| NPC vs NPC | Instant, weighted by strength, as in single player. It is decided by the **host only**, as soon as both entrants of the match are known. | One source of truth. Results come out early, so players' next opponents are known early. |
| Teams | Each player's lobby-validated team is **locked** at the start and used for every match (NPC and PvP). | The bracket shows that team. Switching the active team mid-tournament has no effect. |
| Healing | Full heal every match. | Same as single player. |
| Persistence | **In memory** for the session's lifetime, on the host (authority) and the guest (mirror). | Same as the coop run: resuming needs the same partner and teams. It also never overwrites the single-player save `pbs.tournament`. |
| Leaving | If the guest is lost after the grace period, its open match counts as a loss (an NPC opponent advances; in PvP, the host wins). If the host leaves, the session ends: the guest sees "Verbindung verloren" and the tournament is over. | Same as the existing session rules. |

## B3. Shared core changes (single player keeps working)
1. **`TournamentBracket`** (`core/battle/tournament-bracket.ts`):
   - `create(ids, rng, apart: readonly string[] = [])` places up to two `apart` ids in opposite halves: a random slot in the top half for the first, in the bottom half for the second. The others are shuffled into the free slots.
   - `resolveRound` / `resolveAll` take `except: ReadonlySet<string>` instead of a single id. Matches involving any of these ids are never decided instantly.
   - `resolveAll(strength, rng, except)` then also means "decide every NPC-only match whose two entrants are known". The host calls it after every result.
   - New `knockedOutBy(id): string | null` (the winner of the match `id` lost, or null). Both devices use it to show each player's state without a stored status.
   - Single player calls with `new Set([PLAYER_ENTRANT_ID])` and gets the same results as before.
2. **Model** (`tournament.model.ts`):
   - `TournamentEntrant` gets an optional `seat?: number` for human entrants in multiplayer, with ids `seat0` / `seat1`.
   - `isPlayer` stays true for every human entrant.
   - `sanitizeTournament(raw, humanIds = [PLAYER_ENTRANT_ID])` moves into the model file, so the guest can validate the host's state with `['seat0', 'seat1']`. It checks for human entrants instead of `player` only. `TournamentService.load` passes the default.
3. **Rolling** (`TournamentService`): `create` is split.
   - New public `rollEntrants(cfg, humans: { id, name, trainerId, seat? }[])` rolls `size − humans.length` NPCs. It excludes every human's avatar from the sprite pool and reuses the existing name, fallback and strength logic.
   - `create(config)` becomes `rollEntrants` with the single "Du" entrant, plus `TournamentBracket.create` and `set`.
   - The multiplayer host calls `rollEntrants` with both seats (names and avatars from the lobby). It then seeds with `apart = ['seat0', 'seat1']`.
4. **Hand-off** (`TournamentFight`): it becomes mode-neutral, so the battle screen needs no multiplayer-specific code for NPC matches:
   ```ts
   interface TournamentFight {
     opponent: TournamentEntrant;
     config: TournamentConfig;
     /** Multiplayer: the locked lobby team; absent = the active team. */
     team?: TeamPokemon[];
     /** Called with the outcome when the player presses "Weiter". */
     report(won: boolean): void;
     /** Page the result screen returns to. */
     returnRoute: string;
   }
   ```
   - `TournamentService` keeps the one hand-off slot: `setPending(fight?)`. Without an argument it builds the single-player fight, with `report = recordOutcome` and `returnRoute = '/tournament'`. `takePending()` is unchanged.
   - `BattleSetupService` uses `fight.team` for the player party when it is set.
   - `battle.page.continueRun()` calls `fight.report(won)` and navigates to `fight.returnRoute`, instead of using `TournamentService` directly.

## B4. Multiplayer host logic (`core/multiplayer/tournament-run.ts`, new)
`TournamentRun` is a plain, Angular-free class next to `CoopRun`. It lives on the host only.

```ts
class TournamentRun {
  constructor(tournament: Tournament, rng?: Rng);
  get state(): MpTournamentState;              // what is broadcast
  openMatch(seat: number): MatchRef | null;    // seat → 'seat0' / 'seat1'
  report(seat: number, round: number, index: number, won: boolean): boolean; // human vs NPC
  recordPvp(round: number, index: number, winnerSeat: number): boolean;      // human vs human
  forfeit(seat: number): boolean;              // lost guest / "Turnier aufgeben"
  setBusy(seat: number, on: boolean): void;    // "is fighting" marker for the other device
  pvpMatch(): MatchRef | null;                 // open match with both humans
  isFinished(): boolean;
}
interface MpTournamentState { tournament: Tournament; busy: number[]; }
```

- **`report`** only counts if `(round, index)` is that seat's open match and the opponent is an NPC. A repeated or stale report changes nothing and returns `false`, like `CoopRun.record`.
- **After every change**, it calls `bracket.resolveAll(strength, rng, humansStillIn)`. Once no human is left in the bracket, it calls it with an empty set, so a champion always exists.
- **`Tournament.status` / `lostTo`** are not used in multiplayer. Each device derives each player's state from the bracket:
  - `openMatch`: can fight now
  - slot still empty: waiting
  - `knockedOutBy`: out
  - `champion`: won

Spec (`tournament-run.spec.ts`, plain classes with a seeded rng):
- a foreign, stale or repeated report is ignored
- NPC matches are decided as soon as both entrants are known
- the humans meet at the earliest in the final
- a PvP result advances the winner
- a forfeit counts as a loss
- when both humans are out, the bracket is resolved to a champion

## B5. Flow
1. **Lobby:**
   - The host picks the mode "Turnier", the size chips and `<app-opponent-rules>`.
   - Doubles is only allowed if both validated teams have at least 2 Pokémon.
   - The `lobby` message carries `tournament: TournamentConfig`, and `format` is the config's format.
   - Ready works as today.
2. **Start (host):**
   - `SessionService.start()` calls `rollEntrants` for both seats, seeds the bracket, creates `TournamentRun` and broadcasts `tournament`.
   - `HostSession.begin()` (new) sets `started` without emitting a battle `start`: the lobby is closed to new seats and reattach catch-up is turned on.
   - Both devices show the **tournament hub**.
3. **Human vs NPC match:** the player presses "Kampf starten".
   - The device sends `tournamentFight { round, index }`. The host marks the seat as busy and broadcasts, so the other device shows "X kämpft gegen Y".
   - The device builds the `TournamentFight` with the locked team, `report = won => session.reportTournament(round, index, won)` and `returnRoute = '/multiplayer'`, then opens `/battle` as a **local** battle (no `BattleLink`).
   - On "Weiter", it sends `tournamentReport { round, index, won }`. The host's own report goes straight to `TournamentRun.report`.
   - The host applies the result, clears the busy mark, resolves NPC matches and broadcasts.
4. **Human vs human match** (only possible in the final, because of the seeding):
   - Each player presses "Kampf starten" (`tournamentFight`). The host waits for both: "Warte auf X …".
   - The host then starts a PvP battle through `HostSession.startBattle(extras)` (new: `start` if no battle has run yet, otherwise `restart`) with `extras.tournament = { round, index }`, the config's background (`'random'` is rolled for each match) and the locked full teams.
   - The battle runs exactly as PvP 1 vs 1.
   - When the battle reaches its result, the host's `BattleFlowService.finish()` calls `session.recordTournamentPvp(round, index, winnerSeat)`, the same way it already reports a coop-run leg.
   - The result screen shows "Weiter" (not "Revanche") and both devices return to the hub.
5. **End:**
   - The tournament is over when the bracket has a champion.
   - The hub shows "🏆 X hat das Turnier gewonnen!" (a player or an NPC) and each player's own result ("Ausgeschieden gegen Y").
   - Buttons: "Neues Turnier" (host only: back to the lobby with the same seats, ready reset) and "Lobby verlassen".
6. **Knocked out early:** the player watches the bracket live and can leave.
   - A guest who leaves early ends nothing for the host. The host only plays NPCs from then on.
   - A host who leaves ends the session. The hub warns about this before leaving.

## B6. Protocol (`core/multiplayer/protocol.ts`)
Bump `PROTOCOL_VERSION` to **2**. The lobby mode guard changes, and the hello check (`msg.protocol !== PROTOCOL_VERSION`) cleanly rejects an older app with "Bitte beide Apps aktualisieren."

| Message | Direction | Payload | Guard / handling |
|---|---|---|---|
| `lobby` (extended) | host → client | `mode: 'tournament'`, `tournament?: TournamentConfig` | The mode is added to the guard. The guest reads the config through `clampTournamentConfig`, for display only. |
| `tournament` (new) | host → client | `state: unknown` (`MpTournamentState`) | Shape-checked only (`'state' in raw`). The guest validates it with `sanitizeTournament(state.tournament, ['seat0','seat1'])` and drops it if the result is `null`. It is sent after every change and in `sendCatchUp` for a reattached guest. |
| `tournamentFight` (new) | client → host | `round`, `index` | Numbers. The host only accepts the seat's own open match. |
| `tournamentReport` (new) | client → host | `round`, `index`, `won` | Numbers / boolean. The host checks it with `TournamentRun.report`. |
| `start` (extended) | host → client | `EngineConfig.tournament?: { round, index }` | The battle page shows "Weiter" and returns to the hub. |

Session wiring:
- `MultiplayerMode` gets `'tournament'`.
- `assignmentFor` treats it like `'pvp-1v1'` (seat 0 = `player`, seat 1 = `opponent`, `pos: null`).
- `emitStart` passes full teams for it, not the multi-battle slice, and copies `extras.tournament` into the config.
- `HostSession.dispatch` forwards the two new client messages through a `tournament$` subject. `ClientSession` exposes the `tournament` state as a signal through `SessionService`.
- The tournament logic itself stays in `TournamentRun` and `SessionService`. `session.ts` (~800 lines) only gets the dispatch cases, `begin()` and `startBattle()`.

## B7. UI
- `pages/multiplayer/`: the mode select gets "Turnier". In host mode, the lobby shows the size chips and `<app-opponent-rules>`; the guest sees the chosen settings as text.
- **New child component `pages/multiplayer/tournament-hub/`**, shown once the session has a tournament state. It contains:
  - `<app-tournament-bracket>` (reused unchanged; `nextKey` = the local seat's open match). A second highlight for the partner's path needs a `highlightIds` input instead of the fixed `PLAYER_ENTRANT_ID`.
  - the next-match card with these states:
    - "Kampf starten"
    - "Warte auf X …" (PvP vote, or the partner is still in the match that feeds yours)
    - "X kämpft gegen Y"
    - "Ausgeschieden gegen Y"
    - end state
  - the team sheet on tap.
- So the single-player page and the hub stay the same, the **next-match card** and the **team sheet** move from `tournament.page.html` into small shared components in `pages/tournament/` (`tournament-next-match`, `tournament-team-sheet`). Both pages use them.
- i18n: new keys under `multiplayer.tournament.*` (German UI) and `multiplayer.mode.tournament`.

## B8. Files
- Modify:
  - `core/battle/tournament-bracket.ts` (+ spec): `apart`, `except` set, `knockedOutBy`
  - `core/models/tournament.model.ts`: `seat`, `sanitizeTournament(raw, humanIds)`
  - `core/services/tournament.service.ts` (+ spec): `rollEntrants`, neutral `setPending`
  - `pages/battle/services/battle-setup.service.ts`: `fight.team`
  - `pages/battle/battle.page.ts`: `continueRun` via `fight.report`; "Weiter" for `config.tournament`
  - `pages/battle/services/battle-flow.service.ts`: PvP result → `recordTournamentPvp`
  - `core/battle/engine/events.ts`: mode, `EngineConfig.tournament`
  - `core/multiplayer/protocol.ts` (+ spec)
  - `core/multiplayer/session.ts` (+ spec): dispatch, `begin`, `startBattle`, catch-up, `assignmentFor`
  - `core/multiplayer/session.service.ts`: host / start / report / state signal
  - `pages/multiplayer/multiplayer.page.*`
  - `pages/tournament/tournament.page.html`: extracted card and sheet
  - `public/assets/i18n/*.json`
  - `CLAUDE.md`, `docs/multiplayer-concept.md` (modes table, handover)
- New:
  - `core/multiplayer/tournament-run.ts` (+ spec)
  - `pages/multiplayer/tournament-hub/*`
  - `pages/tournament/tournament-next-match/*`
  - `pages/tournament/tournament-team-sheet/*`

## B9. Open points / later
- **More than 2 players:** see Part C.
- **Spectating** the partner's NPC match live: not planned. That match runs locally on the partner's device, and the "kämpft gerade" marker is the only sign.
- **Cheating:** the host trusts the guest's NPC-match report (local play only). A server version would run those matches on the server, see `multiplayer-server-concept.md`.

## B10. Verification
- Karma (`CHROME_BIN=/usr/bin/chromium npx ng test --watch=false --browsers=ChromeHeadless`):
  - bracket: `apart` puts the two ids in opposite halves for 4/8/16; `except` with two ids is never decided; `knockedOutBy`
  - `tournament-run.spec.ts`: as listed in B4
  - `protocol.spec.ts`: the new messages and the `tournament` lobby mode pass the guard; broken payloads are rejected; v1 messages are rejected
  - `session.spec.ts` over `LoopbackTransport`:
    - the guest receives the state after `begin`
    - a guest report is broadcast
    - both `tournamentFight` votes start a PvP battle with `config.tournament` and full teams
    - a reattached guest receives the state in its catch-up
    - a lost guest's open match counts as a loss
  - The existing tournament, coop and PvP specs stay green, and single-player results are unchanged.
- `npx tsc -p tsconfig.app.json --noEmit`, `npx ng build --configuration development`.
- E2E (`npm run e2e`, two tabs over BroadcastChannel):
  - The host creates a 4-entrant tournament; both tabs show the same bracket.
  - The guest starts its NPC semi-final; the host tab shows "kämpft gerade".
  - The guest forfeits that battle; the host's bracket shows the NPC advancing and the guest as knocked out.

---

# Part C: multiplayer tournament with up to 16 players

## C0. As built (2026-12-04)
The concept below was implemented with these differences:
- **`TournamentRun.state`** is `MpTournamentState` (`{ tournament, running }`), not just the `Tournament`; the `tournament` protocol message carries that shape and the guest sanitizes `state.tournament` against the lobby's seat ids.
- **Protocol version 3**: `start`, `events`, `request`, `command`, `ack` and `snapshot` carry an optional `battle` string ('main' outside tournaments, "round:index" in one); guests drop messages for battles they do not play. The version-mismatch text is "Bitte alle Apps aktualisieren."
- **`HostSession.begin()`** exists (closes the lobby to new seats without starting a battle); `startBattle(id, seats, extras, sides?)` starts one tournament PvP match and sends the start only to its seats. The per-battle state lives in `HostBattle` (`core/multiplayer/host-battle.ts`); catch-up is per battle.
- **Guest vs guest** runs headless on the host in `BackgroundBattle` (`core/multiplayer/background-battle.ts`): engine + `BroadcastPresenter` + two `RemoteController`s, events/requests through the match's `HostBattle`, result via `recordPvp`. `RemoteController.receive` now also settles the pending request on a forfeit answer (the engine stops on the phase change).
- **`TournamentRun`** derives the human seats from the entrants; `pvpMatch` / `votePvp` / `recordPvp` work for any round; `forfeit` also ends a running PvP match. `running` is broadcast in the state and shown as "läuft" in the bracket.
- **Lobby**: `maxSeats = size` (advertised as `seats`), the lobby lists all seats in a grid and shows "x / size Spieler"; the 60 s turn timer defaults to on for sizes > 2.
- **Hub**: `pvpRequested` (was `finalRequested`); "Warte auf X …" names the PvP opponent; the host hub shows "N Kämpfe laufen" while background battles run. The bracket marks other humans and running matches.
- **Single player and Part B behaviour are unchanged** (2 humans = the special case of Part C).

## C1. Goal
Up to **16 human players**, each on their own device, play one shared bracket. The limit depends on the size: a tournament of size 4/8/16 takes up to 4/8/16 players, and NPC trainers fill the free slots. As in Part B this runs on the **local network** only (LAN transports, plus BroadcastChannel for tabs and tests). It uses the same star layout: one host and up to 15 guests. Guests talk only to the host and never to each other.

Part B (2 players) becomes the special case "2 humans" of Part C. Nothing in Part B's behaviour changes for two players.

## C2. Decisions (proposed)
| Topic | Decision | Why |
|---|---|---|
| Player count | **2 to `size`** humans. The host picks the size before hosting (as today), and the session advertises `maxSeats = size`. "Turnier starten" needs ≥ 2 ready players. Free slots are NPCs; a full lobby means a tournament with no NPCs. | A seat limit that is fixed before guests join, so nobody is turned away at start. It reuses the existing `maxSeats` check in `onHello` and the TXT record `seats`. |
| Seeding | The humans are **spread** over the bracket, so they meet as late as possible (C3). With 2 players this is the current "opposite halves" rule. | Mostly NPC matches early on, PvP later. It also keeps the number of parallel PvP battles low at first. |
| Human vs NPC | Unchanged: played locally on the player's own device and reported to the host. | No change to the trust model (local play). |
| Human vs human | Can now happen **in any round**. **Host vs guest**: as today, the host's battle page runs the engine. **Guest vs guest**: the host runs the battle **headless in the background** (C4), and both guests play it over the existing guest path. | The host stays the only engine authority. No guest-to-guest connection, so no transport change. |
| Parallel battles | Several PvP battles run at the same time (up to 8 in round 0 of a full 16 bracket). Every battle-phase message carries a **battle id**. | Players should not wait for each other's matches unless one feeds the other. |
| PvP start | Both players press "Kampf starten". The host starts the battle once both voted (`voteFinal` becomes `votePvp`, for any human-vs-human match). | The same flow as today's final. |
| Turn timer | The lobby's 60 s turn timer is **switched on by default** in tournaments with more than 2 players (the host can turn it off). | One idle player must not hold up the whole bracket. |
| NPC vs NPC | Unchanged: decided instantly on the host. | |
| Leaving | A guest lost after the grace period forfeits: its open match counts as a loss, a running PvP battle ends with the guest's forfeit, and it plays no further matches. If the host leaves, the session and the tournament end for everyone. | The existing session rules. There is no host migration on the LAN. |
| Spectating | Not planned. The bracket shows which PvP matches are running ("läuft"). | The host knows which PvP battles are running. NPC matches run on the players' own devices, so the host only knows they are open. |

## C3. Seeding (`TournamentBracket`)
`create(ids, rng, apart)` is generalised to `create(ids, rng, spread: readonly string[] = [])`:
- With `h = spread.length` humans and `size` slots, the bracket is split into `k = 2^ceil(log2 h)` equal **sections** of `size / k` slots (each section is one subtree of the bracket).
- Each human gets a different random section and a random slot inside it. The NPCs are shuffled into the free slots.
- Two humans then meet at the earliest in the round where their sections join. With `h = 2` the sections are the two halves, which is exactly the current `apart` rule. With `h > size / 2` the sections are single slots, so human-vs-human matches in round 0 cannot be avoided.
- It throws if `h > size`.

Spec: for h = 2…16 and every size ≥ h, no two humans meet before the latest possible round; same seed, same bracket; the two-player results stay as before.

## C4. Host: parallel battles (`core/multiplayer/`)
Today `HostSession` holds **one** battle: `started`, `eventLog`, `extras`, the sequence number, catch-up and the open requests. For Part C this state moves out of `HostSession` into its own class:

```ts
/** One battle the host runs; the non-tournament modes have exactly one. */
class HostBattle {
  readonly id: string;              // 'main' outside tournaments; tournament: "round:index"
  readonly seats: readonly number[]; // the seats that play it
  readonly config: EngineConfig;
  // event log + seq, catch-up for a reattached seat, open request per seat, rematch votes
}
```

- `HostSession` keeps `Map<string, HostBattle>`. `emitEvents`, `sendRequest`, `sendCatchUp`, `restart` and the snapshot all work on one battle, and send only to that battle's seats (`send(peer, …)`, never `'all'`).
- PvP 1 vs 1, coop and coop run keep using a single battle with the id `'main'`. Their messages and behaviour stay the same. This also brings `session.ts` (~800 lines) back to a size that can take the change.
- **Guest vs guest:** `SessionService` builds the battle without the battle page: a `BattleEngine` with a `BroadcastPresenter` (no `DomPresenter`, so no host screen) and a `RemoteController` for each side. It keeps the engine until the result, then calls `TournamentRun.recordPvp(round, index, winnerSeat)`. The guest on the `player` side sees the battle unmirrored, and the guest on the `opponent` side mirrored. That is the same `perspective` rule that coop and PvP already use, now chosen from the guest's assigned side.
- **Host vs guest:** unchanged (the host's battle page, `BattleLink`). Background battles live in the root `SessionService`, so they keep running while the host is on its own battle page or in the hub.
- `BattleLink` gets the battle id and filters its events, requests, answers and snapshots by it.

## C5. `TournamentRun`
- `TOURNAMENT_SEATS = [0, 1]` goes away. The run gets the list of human seats from the start (`seatEntrantId(seat)` already works for any seat).
- `finalMatch()` becomes `pvpMatch(seat)`: the seat's open match if its opponent is human.
- `voteFinal` / `recordFinal` become `votePvp(seat, round, index)` (true once both seats of that match voted) and `recordPvp(round, index, winnerSeat)`. Votes are kept per match.
- `report` stays as it is (human vs NPC, only the seat's own open match).
- `forfeit(seat)` also works for a seat in a running PvP battle (the other seat wins, the host ends that battle).
- New: `running: string[]` in the state, the keys of PvP matches being played now. The bracket shows them as "läuft".
- After every change: `resolveAll(strength, rng, humansStillIn)` as today, with any number of humans.

Spec additions: 3, 4, 8 and 16 humans; two PvP matches at the same time with separate votes; a vote for a foreign or stale match is ignored; the winner of a PvP match in round 0 can play their next match while another PvP battle is still running; a forfeit during a PvP battle.

## C6. Protocol (`PROTOCOL_VERSION` 3)
| Message | Change |
|---|---|
| `lobby` | Up to 16 `seats`. |
| `start`, `events`, `request`, `command`, `ack`, `snapshot` | New field `battle: string`. A guest drops messages for a battle it does not play. |
| `tournament` | The state also carries `running`. Sent to every seat after each change. |
| `tournamentFight` | Unchanged. For a human-vs-human match it is that seat's PvP vote. |
| `tournamentReport` | Unchanged. |

The hello check rejects v2 apps with "Bitte beide Apps aktualisieren." (the wording becomes "alle Apps").

## C7. Flow
1. **Lobby:** the host picks "Turnier", the size (= max players) and the opponent rules, then hosts. Up to `size − 1` guests join. The lobby shows "5 / 8 Spieler"; the free slots will be NPCs. Doubles needs every team to have ≥ 2 Pokémon.
2. **Start:** `rollEntrants` for every seat (names and avatars from the lobby; every human avatar is excluded from the NPC sprite pool), `TournamentBracket.create(…, spread = all seats)`, `TournamentRun`, broadcast. All devices show the hub.
3. **Matches:** every player plays their own open match as soon as both its entrants are known:
   - against an NPC: locally, then a report (as today);
   - against a human: both press "Kampf starten", then "Warte auf X …" until the other player votes. The host starts the battle on its own page (host involved) or in the background (two guests).
4. **Result:** the host records it, resolves the NPC matches that are now known, and broadcasts. Both players of a PvP match return to the hub with "Weiter".
5. **Knocked out:** the player watches the bracket live and may leave. That changes nothing for the others. The host, even once knocked out, must stay until the end, because it runs the other battles. The hub says so before the host leaves.
6. **End:** once there is a champion, the hub shows the winner (a player or an NPC) and each player's own result.

## C8. UI
- **Lobby:** a compact list or grid for up to 16 seats (name, avatar, team preview, ready).
- **Bracket:** `highlightId` (own path) stays. Other humans get a small marker (for example their avatar and a border), and running PvP matches show "läuft". The 16 bracket already scrolls sideways on phones.
- **Next-match card:** the existing states ("Kampf starten", "Warte auf X …", "Ausgeschieden gegen Y", end state). The opponent can now be a human; it is shown with their avatar and locked team.
- **Host:** while background battles run, the hub shows "N Kämpfe laufen" (no spectating).
- i18n: a few new keys under `multiplayer.tournament.*`.

## C9. Files
- Modify:
  - `core/battle/tournament-bracket.ts` (+ spec): `spread` seeding
  - `core/multiplayer/tournament-run.ts` (+ spec): any number of seats, `votePvp` / `recordPvp`, `running`
  - `core/multiplayer/session.ts` (+ spec): `HostBattle` map, battle ids, per-battle catch-up
  - `core/multiplayer/protocol.ts` (+ spec): v3, `battle` field
  - `core/multiplayer/battle-link.ts`: battle id filter
  - `core/multiplayer/session.service.ts`: `maxSeats = size`, background battles, PvP votes in any round
  - `pages/multiplayer/` and `pages/multiplayer/tournament-hub/`: lobby list, hub states
  - `pages/tournament/tournament-bracket/`: human markers, "läuft"
  - `public/assets/i18n/*.json`, `docs/multiplayer-concept.md`, `CLAUDE.md`
- New:
  - `core/multiplayer/host-battle.ts` (+ spec), split out of `session.ts`
  - the background-battle runner in `core/multiplayer/` (engine + `BroadcastPresenter` + two `RemoteController`s), if it does not fit cleanly into `SessionService`

## C10. Risks / open points
- **Host load:** up to 8 engines at once on the host, plus its own battle with animations. The engine is turn-based and headless, so this should be cheap, but it needs a test on a mid-range Android phone.
- **Host in the background:** if the host's app goes to the background (phone screen off), Android and iOS may pause it, and every running battle stops. The hub asks the host to keep the app open. A foreground service on Android would be a later option.
- **LAN plugins with many guests:** the Android, Electron and iOS hosts already accept several guests (peer ids "c1", "c2", …), but they have only been tested with one. Needs a device test with ≥ 3 guests, also for DNS-SD discovery with many devices on one network.
- **Trust:** unchanged. The host trusts each guest's NPC-match report.
- **Host migration:** not planned. If the host leaves, the tournament ends for everyone.

## C11. Verification
- Karma: the bracket, `TournamentRun` and protocol specs listed above. `session.spec.ts` over `LoopbackTransport` with 4 seats: two guest-vs-guest battles run at the same time, each guest only receives its own battle's events, a reattached guest gets the catch-up of its own battle, and a lost guest forfeits its running battle. The Part B specs and all PvP / coop specs stay green.
- E2E (BroadcastChannel, 4 tabs): the host creates an 8-entrant tournament with 3 guests, every tab shows the same bracket, two guests meet and play a PvP match (one forfeits), and the bracket advances on all tabs.
- Device test: one host and at least 3 guests on a real LAN (Android + desktop).
