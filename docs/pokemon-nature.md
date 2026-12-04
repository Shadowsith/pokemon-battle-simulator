# Natures (Wesen) – implementation plan

Status: plan only, nothing implemented yet. Source for the rules: <https://www.pokewiki.de/Wesen>.

## 1. Rules (Gen 3+, unchanged through Gen 6)

- Every Pokémon has one of 25 natures. 20 raise one stat by 10 % (×1.1) and lower another by 10 % (×0.9);
  5 are neutral (Robust, Sanft, Ernst, Zaghaft, Kauzig).
- HP is never affected. Only Atk / Def / SpA / SpD / Spe.
- The modified stat is rounded down: `floor(floor(stat × 110) / 100)` (×90 for the lowered stat), applied to
  the finished level-100 stat, before stat stages and item multipliers.
- No other battle effect in Gen 6 (berry flavour dislikes only matter for the confusion berries Figy / Wiki /
  Mago / Aguav / Iapapa, which this app does not model yet; Mints are Gen 8 and out of scope).

| German | English (`id`) | + | − |
|---|---|---|---|
| Robust | Hardy (`hardy`) | – | – |
| Solo | Lonely (`lonely`) | Atk | Def |
| Mutig | Brave (`brave`) | Atk | Spe |
| Hart | Adamant (`adamant`) | Atk | SpA |
| Frech | Naughty (`naughty`) | Atk | SpD |
| Kühn | Bold (`bold`) | Def | Atk |
| Sanft | Docile (`docile`) | – | – |
| Locker | Relaxed (`relaxed`) | Def | Spe |
| Pfiffig | Impish (`impish`) | Def | SpA |
| Lasch | Lax (`lax`) | Def | SpD |
| Scheu | Timid (`timid`) | Spe | Atk |
| Hastig | Hasty (`hasty`) | Spe | Def |
| Ernst | Serious (`serious`) | – | – |
| Froh | Jolly (`jolly`) | Spe | SpA |
| Naiv | Naive (`naive`) | Spe | SpD |
| Mäßig | Modest (`modest`) | SpA | Atk |
| Mild | Mild (`mild`) | SpA | Def |
| Ruhig | Quiet (`quiet`) | SpA | Spe |
| Zaghaft | Bashful (`bashful`) | – | – |
| Hitzig | Rash (`rash`) | SpA | SpD |
| Still | Calm (`calm`) | SpD | Atk |
| Zart | Gentle (`gentle`) | SpD | Def |
| Forsch | Sassy (`sassy`) | SpD | Spe |
| Sacht | Careful (`careful`) | SpD | SpA |
| Kauzig | Quirky (`quirky`) | – | – |

German stat labels in the UI: Angr., Vert., Sp.-Angr., Sp.-Vert., Init.

## 2. What @pkmn/sim already knows (checked in `@pkmn/sim` 0.10.11)

- **Data:** `data/natures.js` holds all 25 natures with `plus` / `minus` stat ids (`'atk' | 'def' | 'spa' |
  'spd' | 'spe'`, none for the neutral five). Read through `Dex.natures.get(id)` / `Dex.natures.all()`
  (class `Nature`, `DexNatures` in `sim/dex-data.js`). No generation mod (`data/mods/gen3`–`gen8`) overrides
  natures, so Gen 6, Gen 8 and the default Dex see the same table; only Gen 1–2 have none (the team validator
  strips them there).
- **Battle logic:** yes, the simulator's own battle applies natures. `Battle.statModify()` (`sim/battle.js`)
  computes the level stat, then multiplies the `plus` stat by 110/100 and the `minus` stat by 90/100 with
  truncation – exactly the pokewiki rule above. HP is skipped. `Pokemon.getNature()` reads `set.nature`. The team
  validator defaults a missing nature to **Serious**.
- **Consequence for us:** our battle engine is custom and does not run `Battle`, and `statModify` needs a
  `Battle` instance (rule table, `trunc`). So we take the **nature table** from @pkmn/sim (no hand-written
  copy of plus / minus) and re-apply the **one formula line** ourselves in `DamageCalcService`, next to the
  existing `calcStat`, which is already documented as identical to `spreadModify` for the neutral case.

## 3. Where stats are used today

All battle stats come from `DamageCalcService` (`core/services/damage-calc.service.ts`), always from the
species' base stats via `dexId`, with a neutral nature baked in:

- `calculateDamage()` – attacking stat (Atk / SpA) and defending stat (Def / SpD).
- `effectiveSpeed()` – turn order (engine `battle-format` / `battle-engine`, 4 call sites).
- `statLine()` – NPC move scoring, NPC item pick (`npc-items`), team strength for instant NPC-vs-NPC results
  (`team-strength`, tournament / cups).
- `hpStat()` – HP; natures never touch it, so it stays as it is.

The engine resolver calls only `calculateDamage` and `effectiveSpeed`, so carrying the nature on
`BattlePokemon` and reading it in those two methods covers every battle mode (singles, doubles, coop,
multiplayer host, background tournament battles).

## 4. Design

### 4.1 Model – `core/models/nature.model.ts` (new)

- `type NatureId` – the 25 ids above (string literal union).
- `DEFAULT_NATURE: NatureId = 'serious'` (Ernst) – the neutral default, same as @pkmn/sim's validator.
- `NATURE_IDS: readonly NatureId[]` – built once from `Dex.forGen(6).natures.all()`.
- `natureEffect(id): { plus: StatId | null; minus: StatId | null }` – from `Dex.natures.get(id)`.
- `natureMultiplier(id, stat): 1.1 | 0.9 | 1` is not needed as a float: expose
  `applyNature(stat: number, id: NatureId | undefined, statId): number` doing the integer formula
  `floor(floor(stat × 110) / 100)` / `× 90`. `undefined` = default (neutral).
- `knownNatureId(x: unknown): NatureId | undefined` – sanitizer for stored / imported / network data (same
  role as `knownItemId`).
- `randomNature(rng: () => number = Math.random): NatureId` – uniform over all 25 (neutral ones included, as in
  the games).
- Display names: i18n keys `natures.<id>` in `public/assets/i18n/de.json` / `en.json` (German from the table
  above, English from @pkmn/sim `name`), plus `natures.stat.<atk|def|spa|spd|spe>` for the "+Angr. / −Init."
  hint. A `GameNameService.nature(id)` accessor if the item pattern (`itemNameFor`) fits better than plain
  i18n keys.

Plain data + functions here, no class: it is a static lookup table like `item.model.ts`.

### 4.2 Data shapes – one optional field each

Missing field = `DEFAULT_NATURE`, so every existing save, export file, authored roster and wire message stays
valid without migration.

- `TeamPokemon.nature?: NatureId` (`team.model.ts`); `sanitizeMon` copies it through `knownNatureId`
  (unknown → dropped → neutral).
- `SpeciesSlot.nature?: NatureId` (`battle-pokemon.ts`); `toBattlePokemon` copies it.
- `BattlePokemon.nature?: NatureId` (`pokemon.model.ts`).
- `NpcPokemon.nature: NatureId` (`npc-team.service.ts`), always set (neutral unless rolled).
- `NpcMon.nature?: NatureId` (`engine/events.ts`, coop NPC on the wire) + its validator in `protocol.ts`.
- Authored rosters (`elite-four.model`, `gym-leader/`, `masters-eight/`, cups) get **no change** in
  iteration A – they have no `nature`, so they are neutral.

### 4.3 Stat calculation – `DamageCalcService`

- `calcStat(base, isHp)` gets an optional `nature` + `statId` and calls `applyNature` for non-HP stats.
- `calculateDamage()` passes `attacker.nature` for the attack stat and `defender.nature` for the defence stat.
- `effectiveSpeed()` passes `mon.nature` for Speed.
- `statLine(dexId, nature?)` – optional parameter; callers that don't know a nature stay neutral.
- Update the doc comment ("neutral nature" → "nature-adjusted, 31 IVs, 0 EVs").

No change in the engine, resolver, presenter or controllers.

### 4.4 NPC teams – `NpcTeamService`

- `NpcTeamOptions.randomNatures?: boolean` (default `false`).
- In `tryAdd`: `nature = opts.randomNatures ? randomNature() : DEFAULT_NATURE`. The roll happens before the
  battle (like moves and items), so it does not touch the engine's seeded `Rng`.
- Move scoring and `pickNpcItem` keep using the neutral `statLine` in iteration A (a random nature is not
  chosen to fit the set; see §6).
- `battle-setup.service.ts` `rollOpponentTeam()` copies `r.nature` into the `BattlePokemon` it builds (it builds
  the object by hand, not via `toBattlePokemon` – consider switching it to `toBattlePokemon` while there).

### 4.5 Where natures are random (iteration A)

| Mode | Player team | NPC team |
|---|---|---|
| Random battle (`/battle`, no Custom Battle config) | from team builder | **random** (`randomNatures: true`) |
| Custom Battle, random mode | from team builder | **option** "Zufälliges Wesen" (default off) |
| Custom Battle, team mode | from team builder | from the hand-built opponent team (nature picker, §4.6) |
| Tournament, Cups, Arenaleiter, Top-Vier, Masters 8 | from team builder | neutral |
| Multiplayer (PvP, coop, coop run, tournament) | from team builder | neutral (coop NPC too, though rolled like a random battle) |
| Debug battle | from team builder | neutral |

Custom Battle option: `CustomBattleConfig.randomNatures: boolean` (`custom-battle.model.ts`), **not** on
`RandomOpponentRules`, because the tournament shares those rules and must stay neutral. Default `false` in
`defaultCustomBattleConfig()`, read in the custom battle sanitizer (`=== true`). In `battle-setup`:
`{ ...rulesToNpcOptions(cfg), randomNatures: cfg.randomNatures }`. Toggle in
`custom-battle.page.html`, shown only in random mode.

### 4.6 UI

- **Team builder** (`pages/teams`): a nature selector per Pokémon next to the item slot – `ion-select` or the
  shared `search-select`, 25 entries "Hart (+Angr. / −Sp.-Angr.)", neutral ones as "Ernst (neutral)". Default
  Ernst. Persisted with the team (`team.service`, localStorage).
- **Custom Battle team mode**: the same selector on the hand-built opponent slots (they are `TeamPokemon`
  already). Extract the selector into `shared/nature-select` so both pages use one component.
- **Custom Battle random mode**: toggle "NPC-Pokémon mit zufälligem Wesen".
- Battle screen: no change required. Optional: show the player's own nature in the debug panel.

### 4.7 Import / export and multiplayer

- Team export file (`team-transfer.model`): `nature` rides along in `TeamPokemon`; old files import as neutral.
  No format version bump needed (field is optional and sanitized).
- Multiplayer: **every player's team keeps its natures** in all multiplayer modes (PvP, coop, coop run,
  tournament). The guest's `TeamPokemon` (with `nature`) travels to the host in the team upload, goes through
  `sanitizeMon`, and the host builds both parties with `toBattlePokemon`, which copies the nature – in
  `battle-setup.service.ts` (host battle) and `background-battle.ts` (tournament NPC matches played locally).
  Check that `session.ts` (`setLocalTeam`, `teamOf`, `lockedTeam` in `session.service.ts`) passes the team on
  unchanged and does not rebuild it field by field (which would drop `nature`). `validateTeam` rejects an
  explicit unknown nature ("Unbekanntes Wesen bei X."), mirroring the item check.
- `TeamPreview` (lobby) does **not** get the nature – it is hidden information, as in the games.
- The host computes all damage and turn order, so the guest never needs the opponent's nature. Check that
  `battle-view` / `perspective` does not send the full `BattlePokemon` (with `nature`) of the other side to the
  guest; if it does, strip `nature` there (same treatment as an unrevealed item).

## 5. Steps

1. `nature.model.ts` + spec (25 ids, 5 neutral, `applyNature` on known values, `knownNatureId`, default).
2. Optional `nature` field on `TeamPokemon`, `SpeciesSlot`, `BattlePokemon`, `NpcPokemon`, `NpcMon`;
   `sanitizeMon`, `toBattlePokemon`, protocol validator, `validateTeam`.
3. `DamageCalcService`: nature-aware `calcStat`, `calculateDamage`, `effectiveSpeed`, `statLine`.
4. `NpcTeamService.randomNatures`; `battle-setup` random battle passes `true`; copy nature into the opponent
   mons.
5. `CustomBattleConfig.randomNatures` + sanitizer + toggle.
6. `shared/nature-select`; team builder and custom battle team mode.
7. i18n keys (de / en).
8. Docs: short note in `CLAUDE.md` (game data line: "Natures are modelled; abilities are not").

## 6. Tests

- `nature.model.spec`: table size and neutral set match @pkmn/sim; `applyNature(299, 'adamant', 'atk') === 328`
  and `applyNature(299, 'modest', 'atk') === 269`; HP never changes.
- `damage-calc.service.spec`: neutral / missing nature gives today's numbers (regression); Adamant raises a
  physical hit, lowers a special one; Timid vs Brave flips turn order of two equal-Speed species; a stat equals
  @pkmn/sim's `Battle.statModify` for one sample species (or the hard-coded expected value).
- `team.model` / `team-transfer` specs: unknown nature → neutral, valid nature kept, old file without nature.
- `team-validation.spec`: unknown nature rejected.
- `npc-team.service.spec`: `randomNatures` off → all Serious; on → only valid ids (seeded / stubbed random).
- `custom-battle.model.spec`: `randomNatures` default `false`, sanitizer.
- `protocol.spec`: `NpcMon` with / without nature, invalid nature rejected.
- `session.spec` / `multiplayer.spec`: a guest team with natures arrives on the host with its natures, and the
  host's battle uses them (e.g. a Timid guest mon outspeeds an equal-Speed Brave host mon).

Run: `CHROME_BIN=/usr/bin/chromium ng test --browsers=ChromeHeadless`.

## 7. Later iterations (not part of A)

- Natures for NPCs in Cups / tournament (random or fitting the set).
- "Fitting" NPC natures: pick from the species' better offensive stat and its slowest useless stat (e.g.
  physical attacker → Hart / Froh), like `pickNpcItem` does for items; feed the nature into move scoring and
  `teamStrength`.
- Authored natures for gym leaders, Top-Vier and Masters 8 rosters.
- Show the nature (red / blue stat colouring like HGSS) in a Pokémon summary view.
- Confusion berries (Figy etc.) with flavour dislike, once those items are modelled.

## 8. Decisions

- Player team: the nature chosen in the team builder applies **in every mode**, also in Cups, challenges and
  all multiplayer modes (both players' teams); only NPC natures stay neutral there.
- Multiplayer coop vs NPC (`session.service`, `npcTeam.generate(size)`) keeps neutral NPC natures in
  iteration A, although it rolls its team like a random battle.
