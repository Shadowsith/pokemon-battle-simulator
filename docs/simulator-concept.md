# Simulator

The simulator (main menu → **Simulator**, route `/simulator`) lets the NPC AI
play a battle or a whole challenge many times and turns the results into
statistics and charts. Typical questions: *How often does my team beat this
opponent?* *Which gym leader ends most Kanto runs?* *Which of my Pokémon does
the work?*

## Settings

| Setting | Options |
| --- | --- |
| Own team | any saved team (default: the active one) |
| Opponent – **Team** | any saved team, singles or doubles |
| Opponent – **Kampf-Konfiguration** | a saved Custom Battle configuration (fixed team or random rules, item rules, format); new ones are created on the Custom Battle page ("Neu anlegen" links there) |
| Opponent – **Eigene Gegner** | the Custom Battle editor right on the simulator page: random pick or a hand-built party (species, moves, items, natures, abilities) with the same format / background / team-size / type rules (the bag rules stay off); nothing is saved |
| Opponent – **Herausforderung** | Arenaleiter (region), Top-Vier (region), Masters 8, Cup (ruleset + its settings: team size, fights, champion, ruleset options) or Turnier (4 / 8 / 16 entrants); the run modes use the options card (HP / AP refresh, NPC items) |
| Runs | 1 – 10 000 |

The page validates before it starts: every Pokémon needs a move, doubles need
two Pokémon per side, and for a cup the team must fit the ruleset
(`CupRuleset.monIssues` / `teamIssues`, worded by `CupIssueTextService`). A
larger team enters a cup with its first members that are allowed together
(`cupEntry`). The Random Cup rolls the player's team per variant.

## How a simulation runs

1. **Plan** (`SimulationPlannerService`, main thread): resolves teams and
   rosters into a plain-JSON `SimPlan`. Random opponents (Custom Battle random
   mode, cups, tournaments) are rolled with the regular NPC roll, up to
   `SIM_MAX_VARIANTS` (25) times; run *i* plays variant *i mod n*. A
   tournament's path is the player's side of a bracket whose NPC matches are
   decided instantly by team strength (as in the tournament mode); full heal
   every round.
2. **Play** (`core/simulator/`, Angular-free): `SimulationRunner` plays each
   fight with the real `BattleEngine`, both sides driven by `NpcController` (incl. its voluntary switches from `NpcSwitchAdvisor`),
   a headless presenter that counts move uses and credits K.O.s to the last
   attacker. Between fights of a run the recovery rules apply (`nextCarry`,
   same rules as `RunProgressService`); the first lost fight ends the run.
   After `SIM_TURN_LIMIT` (300) rounds a fight counts as a time-limit draw.
   Seeds: run *i*, fight *k* uses `${seed}:${i}:${k}`, so a plan replays
   exactly.
3. **Workers** (`SimulationService`): the runs are split into up to four
   ranges, one web worker each (`simulation.worker.ts`), which post statistics
   snapshots about every 200 ms. The page shows progress, the live win rate
   and an ETA; *Abbrechen* terminates the workers and keeps the finished runs
   as a cancelled result. Without worker support the same chunks play on the
   main thread in yielding steps. One fight takes about 2 ms.

The market and the out-of-battle bag are not simulated; the player's AI gets
the standard bag only when the rules refill it every fight, or the Custom
Battle configuration's player bag.

## Statistics (`SimulationStats`)

Mergeable counters: runs / wins / time limits, battles and rounds, a rounds
histogram, per fight position (reached, won, time limits, rounds, survivors),
per player Pokémon (party slot + species: fights, faints, K.O.s, HP left, move
uses), per opposing species (fights, faints) and the per-run outcome string
(`w` / `l` / `t`, for the convergence chart).

The report (`simulation-report`) shows headline tiles (win / clear rate with a
95 % Wilson interval), ECharts charts (outcome donut, running win rate, win
rate per fight, where runs end, battle length, K.O.s per Pokémon) and tables
as the charts' table view. ECharts is loaded lazily from a tree-shaken build
(`shared/charts/echarts-setup.ts`, shared with the statistics page) through `ngx-echarts`; colours come from the validated
reference palette, with separate light and dark steps.

## Storing and files

`SimulationStoreService` keeps up to 50 results in localStorage
(`pbs.simulations`) and exports / imports them as JSON through
`TeamFileService` (download in the browser, share sheet in the app). The file
envelope is `{ kind: 'pkmn-clash-simulation', version: 1, simulation }`;
imports are sanitized (`parseSimulationFile`). The last setup is remembered in
`pbs.simulatorSetup`.
