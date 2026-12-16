# Battle statistics (Statistiken)

Local statistics of every battle fought on the device, shown on the
Statistiken page (`/stats`, main menu next to the Team-Builder). Nothing
leaves the device: the numbers live in localStorage (`pbs.battleStats`).

## What is counted

| Number | Counted when |
| --- | --- |
| NPC battles won / lost | A battle against an NPC ends (random, Custom Battle, runs, tournament, coop vs NPC). |
| PvP battles won / lost | A PvP battle ends (1 vs 1, 2 vs 2, tournament PvP match). |
| Team uses | Once per battle fought with a saved team. |
| Pokémon / type-combination uses | Every send-out of one of the player's Pokémon (lead, replacement, switch-in). |
| Move / move-type uses | Every move the player's Pokémon uses (turn 1 of a two-turn move does not count). |
| Efficiency ("hits") | Every damaging hit (incl. a hit on a Substitute) one of the player's Pokémon lands on an opponent: credited to the Pokémon, its type combination, the move, the move's type and the team. |
| Switches | Every recall of a living Pokémon (voluntary switch, Baton Pass, U-turn …). The type chart splits a dual type into both types. |
| Bag items | Every item the player uses from the bag. |
| Runs won / lost | A Cup, Arenaleiter, Top-Vier or Masters 8 run, or a single-player tournament, is decided (all fights won / one lost). |

A battle without a result (a guest whose host disappeared), the debug battle
and spectating are not counted. In multi battles (coop, 2 vs 2) only this
device's position counts. A battle is filed under the active saved team (in
multiplayer: the saved team with the same species in the same order).

## Scopes

Every battle is added to the total, to its team (`byTeam`) and, inside a
challenge, to that challenge (`byChallenge`: `gyms`, `elite-four`,
`masters-eight`, `tournament`, `cup:<rulesetId>`). The page's picker shows
any of these scopes with the same charts.

## Code

- `core/stats/battle-stats.model.ts` – shapes, adding, sanitizing, rankings (pure).
- `core/stats/battle-stats-recorder.ts` – `BattleStatsRecorder` (one battle)
  and `StatsRecordingPresenter`, a presenter decorator the battle page wraps
  around its `DomPresenter`; it sees the same calls on host and guest.
- `core/services/battle-stats.service.ts` – persistence.
- `pages/stats/` – the page; chart options in `stats-charts.ts` (horizontal
  bars for rankings and records, radar charts for types and type
  combinations). Shared ECharts setup and palette in `shared/charts/`.
