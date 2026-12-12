# Technical concept: Cups mode ("Cups")

**Status:** implemented (2026-12-04), see section 11 for where the code differs from the plan. Six rulesets are specified by the user (2.5–2.10: Junior, Rising, Experts, Natural Cup, the six Region Cups and the Legendary Cup); more may follow. Rulesets in 2.4 are *examples* only.

## Context
The app has three challenge modes, grouped in the start page's "Herausforderungen" submenu (PR #1): Turnier, Arenaleiter-Herausforderung and Top-Vier.

A **Cup** adds a fourth one:
- **Like the Turnier**, a Cup has a configuration screen with sub-settings before it starts.
- **Like the Arenaleiter-Herausforderung**, it plays as a linear run: a fixed sequence of fights, one after the other, one loss ends the run, progress is shown as a row of opponents ("Orden"-like chips).
- **Unlike the Arenaleiter run**, the opponents are not authored. They are rolled at random, and *how* they are rolled is decided by the selected **ruleset** ("Regelwerk").

The core of this concept is therefore a pluggable ruleset interface: the Cups page, run service and battle hookup are written once, and each ruleset is one small file that plugs into a registry.

## Decisions and assumptions
1. **Menu placement (confirmed):** "Cups" is a new button in the **Herausforderungen** submenu, below Top-Vier. Route `/cups`. Like the other challenges it is disabled unless `teamService.activeReady()`.
Still to confirm:

2. **Run rules default to the Arenaleiter rules:** HP is restored between fights, PP and lingering major status carry over (`RunCarry`), one loss ends the run. A ruleset may override this (e.g. full heal), see `CupRuleset.carry`.
3. **Single player first.** A coop Cup (like the coop run) is a later phase.
4. **Opponents are rolled when the Cup starts**, all at once, and stored with the run. The player can see the next opponent's team before the fight, a reload resumes with the same opponents, and the roll is not repeated by retrying.

---

## 1. Terms

| Term | Meaning |
|---|---|
| **Ruleset** (`CupRuleset`) | The pluggable rule definition: who may enter, how opponents are rolled, battle format, carry policy, its own options. One file per ruleset. |
| **Cup config** (`CupConfig`) | The player's choices on the config screen: ruleset id + common settings + the ruleset's own option values. |
| **Cup run** (`CupRun`) | One started Cup: config, the rolled opponents, the index of the next fight, status, carry. Persisted. |
| **Stage** (`CupStage`) | One fight of the run: a rolled trainer (`RunMember`) plus the stage's label ("Runde 1", "Finale"). |

## 2. Pluggable rulesets (`core/cups/`)

Angular-free, like `core/battle/`. Folder layout:

```
core/cups/
  cup-ruleset.ts         interface CupRuleset + option schema types
  cup-registry.ts        CUP_RULESETS, rulesetById(id)
  cup-config.ts          CupConfig, defaults, clamp / sanitize
  cup-plan.ts            builds the stage list (sizes, escalation, final)
  rulesets/
    index.ts             re-exports every ruleset into the registry
    junior-cup.ts / rising-cup.ts / experts-cup.ts / natural-cup.ts
    region-cup.ts        one class, one instance per region
    legendary-cup.ts
    <ruleset>.ts         one file per ruleset the user specifies later
```

### 2.1 The interface (sketch)

```ts
export interface CupRuleset {
  /** Stable id, stored in saved runs ("open", …). Never renamed. */
  readonly id: string;
  /** i18n keys: name and one-line description on the cup card. */
  readonly labelKey: string;
  readonly descriptionKey: string;
  /** Bumped when stored option values change meaning; older runs are dropped. */
  readonly version: number;

  /** Ruleset-specific settings, rendered by the config screen (see 2.2). */
  readonly options: CupOptionDef[];

  /** Fixed common settings; null = the player chooses on the config screen. */
  readonly fixed?: Partial<CupCommonSettings>;

  /** Run rules. Default: { heal: 'hp', carryPp: true, carryStatus: true } (= Arenaleiter). */
  readonly carry?: CupCarryPolicy;

  /** Whether the active player team may enter; returns i18n reason keys when not. */
  checkPlayerTeam(team: TeamPokemon[], cfg: CupConfig): CupEligibility;

  /** The NPC roll for one stage: species / move / item filters, size, type rules. */
  opponentSpec(stage: CupStageInfo, cfg: CupConfig): CupOpponentSpec;

  /** Optional: stage label key, e.g. the last stage is "Finale". Default in cup-plan. */
  stageLabelKey?(stage: CupStageInfo): string;
}
```

`CupOpponentSpec` is what the NPC roll needs, independent of any ruleset:

```ts
export interface CupOpponentSpec {
  teamSize: number;                       // 1..6, = CupConfig "Pokémon pro Team"
  /** Species pool filter on top of the global ones (fully evolved, legendaries setting). */
  species?: (s: SpeciesInfo) => boolean;
  /** Whether the default "fully evolved only" filter applies (a little-cup-like rule turns it off). */
  fullyEvolvedOnly?: boolean;
  /** Overrides the "Legendäre erlauben" setting for this cup; undefined = follow the setting. */
  legendaries?: boolean;
  /** Cap on legendaries per team (Experts Cup: 1); undefined = no cap. */
  maxLegendaries?: number;
  /** Same type rules the tournament uses (NpcTeamOptions). */
  types?: NpcTeamOptions;
  bannedMoves?: string[];
  bannedItems?: string[];
  /** false = NPCs hold no items. */
  items?: boolean;
  /** Which learnset table the moves come from (Natural Cup: level-up / evolution only). */
  learnset?: 'all' | 'natural';
  /** Relaxes the NPC moveset thresholds (default: 3 attacks with >= 70 BP). */
  moveset?: { minDamagingBp?: number; minDamaging?: number };
}
```

Rulesets only *describe* restrictions; they never roll anything themselves. This keeps them tiny, pure and unit-testable, and keeps the random roll in one place (`NpcTeamService`).

### 2.2 Option schema (sub-configurations)
A ruleset declares its own settings as data, and the config page renders them generically, so a new ruleset never needs page code:

```ts
type CupOptionDef =
  | { kind: 'toggle'; key: string; labelKey: string; default: boolean }
  | { kind: 'stepper'; key: string; labelKey: string; min: number; max: number; default: number }
  | { kind: 'select'; key: string; labelKey: string; choices: { value: string; labelKey: string }[]; default: string }
  | { kind: 'types'; key: string; labelKey: string; max: number; default: string[] }; // type chips
```

Values live in `CupConfig.options: Record<string, boolean | number | string | string[]>` and are sanitized against the schema (unknown keys dropped, out-of-range values clamped, missing keys get the default).

### 2.3 Common settings (every cup)
Shown above the ruleset's own options, each can be pinned by `ruleset.fixed`:

| Setting | Values | Default |
|---|---|---|
| Format | Einzel / Doppel (doubles needs 2+ Pokémon) | Einzel |
| Number of stages | 3–8 | 5 |
| **Pokémon pro Team** (user) | 1–6, applies to the NPCs **and** the player (see 2.11); doubles needs ≥ 2 | 6 |
| Background | like `opponent-rules` (random or a fixed scene) | random |
| Final opponent | on/off: the last stage is a stronger "Cup-Champion" (best roll of N, own title, same team size) | on |

Format and background reuse the controls of `shared/opponent-rules`. If that component grows too many inputs, its format/background part is split into a small `shared/battle-basics` component that both use.

### 2.4 Example rulesets (EXAMPLES ONLY, not decided)
To show that the interface is wide enough. The real list comes from the user.
- *Placeholder "Offener Cup"*: no longer needed, the Experts Cup (2.7) takes its role.
- *Example: Typ-Cup*: option `types` (one type); player and NPC teams must all have that type.
- *Example: Generationen-Cup*: option `select` gen 1–6; only species of that generation (dex number range).
- First real ruleset: see 2.5 (Junior Cup).
- *Example: Ohne Items*: `items: false` for NPCs and the player's held items ignored or forbidden.

### 2.5 Ruleset 1: "Junior Cup" (specified by the user)
**Rule (user):** only Pokémon in their **first evolution stage** may take part, e.g. Pichu, Raupi, Bisasam, Habitak.

**Name (decided):** "Junior Cup" in every language (de and en alike), id `junior`, file `rulesets/junior-cup.ts`.

**Definition in data terms** (Gen 6 dex from `@pkmn/sim`, nat. dex 1–721):
- *first stage* = the species has **no pre-evolution** (`!prevo`) **and can still evolve** in Gen 6 (`nfe`).
- This gives **251 species**. Baby Pokémon count as first stage: Pichu, Pantimimi, Mampfaxo and Wonneira are in, while Pikachu, Pantimos and Chaneira are out (they have a pre-evolution).
- Evolutions added after Gen 6 do not count (`nfe` is per generation): Porenta and Corasonn stay single-stage; Sichlor counts because Scherox exists in Gen 6.
- **Decided:** Pokémon that never evolve (Tauros, Lapras, Kangama, Porenta, …, 115 species) are **excluded**: a participant must have at least one further evolution, as in the usual "Little Cup" convention.
- No Gen 1–6 legendary evolves, so the "Legendäre erlauben" setting has no effect here.

**Ruleset contents:**
- `checkPlayerTeam`: every slot must be a first-stage species; otherwise the start is disabled and the offending Pokémon are listed ("Bisaflor ist keine erste Entwicklungsstufe").
- `opponentSpec`: `fullyEvolvedOnly: false`, `species: s => s.evoStage === 1 && !s.fullyEvolved`. Team size, format and the other common settings stay free.
- Level stays 100 like everywhere else in the app (no level 5 like the games' Little Cup).
- **Evolith (Eviolite)** is already modelled (`item-effects.ts`, Def/SpDef ×1.5 while `canEvolve`). It fits this cup perfectly: `pickNpcItem` gets a hint to prefer it here, and the player may hold it too.
- NPC movesets: the roll requires 3 attacks with ≥ 70 BP. 241 of the 251 species manage that; the other 10 (Raupy, Hornliu, Karpador, Waumpel, Isso, Zirpurze, Wadribie, Burmy, Zapplardin, Purmel) are simply never rolled for NPCs. The player may still use them. No moveset change needed.

**Data change:** see 2.6 (`evoStage` field in `species-gen6.json`), so the check needs no `@pkmn/sim` lookup at runtime.

### 2.6 Ruleset 2: "Rising Cup" (specified by the user)
**Rule (user):** all Pokémon that have **exactly one pre-evolution**.

**Name (decided):** "Rising Cup" in every language, id `rising`, file `rulesets/rising-cup.ts`.

**Definition in data terms:** the species has a pre-evolution (`prevo`) and that pre-evolution has none itself. This gives **266 species**, no legendaries:
- **86 middle stages** that can still evolve (Bisaknosp, Kirlia, Vibrava, Pikachu, …) and
- **180 final stages of two-stage lines** (Arbok, Dodri, Schwalboss, Pelipper, …).
- Baby lines count by the dex: Pikachu (from Pichu), Chaneira (from Wonneira), Relaxo (from Mampfaxo) and Marill (from Azurill) are in; Raichu, Heiteira and Azumarill are out (two pre-evolutions).
- Reading used: both middle and final stages are allowed, because both have exactly one pre-evolution. Middle stages may hold Evolith (×1.5 defences), final stages may not, which roughly balances the two groups.

**Ruleset contents:**
- `checkPlayerTeam`: every slot must have exactly one pre-evolution.
- `opponentSpec`: `fullyEvolvedOnly: false`, `species: s => s.evoStage === 2`.
- NPC movesets: 260 of the 266 manage 3 attacks with ≥ 70 BP; Puponcho, Safcon, Kokuna, Woingenau, Schaloko and Panekon are never rolled for NPCs.
- Evolith preference for NPCs only on middle stages (`canEvolve`).

**Data change:** instead of only `firstStage`, `species-gen6.json` gets `evoStage: 1 | 2 | 3` (number of pre-evolutions + 1, from `prevo` in `build-team-data.mjs`). The Junior Cup then checks `evoStage === 1 && !fullyEvolved`, this cup `evoStage === 2`, and later rulesets can reuse it.

### 2.7 Ruleset 3: "Experts Cup" (specified by the user)
**Rule (user):** every Pokémon is allowed. NPCs only pick **final evolutions** when rolling their teams.

**Name (decided):** "Experts Cup" in every language, id `experts`, file `rulesets/experts-cup.ts`.

**Ruleset contents:**
- **At most one legendary Pokémon per team (user)**, for the player and the NPCs alike. "Legendary" is the existing `SpeciesInfo.legendary` flag: Legendary, Mythical and Sub-Legendary (Mewtu, Mew, Arktos, Latias, …).
- `checkPlayerTeam`: any ready team may enter, unless it holds two or more legendaries; then the start is disabled and the legendaries are listed.
- `opponentSpec`: today's NPC roll with `fullyEvolvedOnly: true` (= `!nfe`), which also includes Pokémon that never evolve (Tauros, Lapras, …), since they are final stages too, plus `maxLegendaries: 1`.
- The global "Legendäre erlauben" setting still applies to NPCs on top: off → no legendary NPCs, on → at most one per NPC team. It never restricts the player's team (as today).
- This is the cup closest to the existing random battles, so it **replaces the "Offener Cup" placeholder** from 2.4: phase 1 ships Junior, Rising and Experts Cup and no placeholder.

### 2.8 Ruleset 4: "Natural Cup" (specified by the user)
**Rule (user):** every Pokémon is allowed, but only with moves it learns **by itself, without TMs or HMs** (TM/VM).

**Name (decided):** "Natural Cup" in every language, id `natural`, file `rulesets/natural-cup.ts`.

**Which learn sources count** (`@pkmn/sim` learnsets tag each move with its source: `L` level-up, `R` on evolution, `M` TM/HM, `E` egg/breeding, `T` move tutor, `S` event, `D` dream world, `V` virtual console):
- **Decided:** **level-up (`L`) and evolution moves (`R`) only**. TM/HM, tutor, egg, event, dream world and virtual console moves are not allowed.
- Moves the species' **pre-evolutions** learn by level-up count too (Glurak may use what Glumanda learns), as in the existing learnset data.
- Any generation ≤ 6 counts, like the existing `legalMoves` (a move dropped from a later level-up list stays legal).

**Data change:** `build-team-data.mjs` writes a second table `learnsets-natural-gen6.json` (same shape as `learnsets-gen6.json`, filtered by source). `DexDataService.legalMoves(id, { natural: true })` reads it.

**Ruleset contents:**
- `checkPlayerTeam`: every move of every slot must be in the natural table; otherwise the start is disabled and the offending moves are listed ("Glurak: Erdbeben (TM)").
- `opponentSpec`: `fullyEvolvedOnly: true` (assumed, like the Experts Cup) and `learnset: 'natural'`.
- **NPC movesets need a relaxed rule:** with level-up moves only, an average final stage has ~17 legal moves instead of ~78, and only 316 of 384 still find 3 attacks with ≥ 70 BP (Impoleon, Schwalboss, Smogmog, … would never appear). `CupOpponentSpec` therefore gets `moveset?: { minDamagingBp?: number; minDamaging?: number }`; the Natural Cup lowers the bar (e.g. 2 attacks, ≥ 60 BP; tuned by a spec that counts how many species pass) so most final stages stay in the pool.
- Legendaries: no extra cap (only the Experts Cup has one); the global setting applies to NPCs.

### 2.9 Ruleset family 5: "Region Cups" (specified by the user)
**Rule (user):** in the Kanto Cup only Kanto Pokémon are allowed, in the Johto Cup only Johto Pokémon, and so on.

**Cups and names:** six cups, one card each in the cup list: Kanto Cup, Johto Cup, Hoenn Cup, Sinnoh Cup, Einall Cup (en: Unova Cup), Kalos Cup. The cup word stays English like the other cups; the region name follows the UI language, using the region labels the gym rosters already have. Ids `region-kanto` … `region-kalos`.

**Implementation:** one parametrised ruleset class, not six files: `rulesets/region-cup.ts` exports `RegionCupRuleset` (constructor takes the region id and its dex range) and the registry adds one instance per region. A seventh region later is one line.

**Which Pokémon belong to a region:** by **national dex number**, i.e. the generation that introduced the species:

| Cup | Dex range | Species | NPC pool (see below) | of which legendary |
|---|---|---|---|---|
| Kanto | 1–151 | 151 | 81 | 5 |
| Johto | 152–251 | 100 | 69 | 6 |
| Hoenn | 252–386 | 135 | 78 | 10 |
| Sinnoh | 387–493 | 107 | 75 | 14 |
| Einall | 494–649 | 156 | 82 | 13 |
| Kalos | 650–721 | 72 | 38 | 6 |

Consequences of the dex-number rule (stated so they can be changed): later evolutions of old Pokémon belong to their own region, so Magnezone, Rihornior and Togekiss are **not** in the Kanto Cup but in the Sinnoh Cup; Pichu (Johto) is not in the Kanto Cup, Pikachu (Kanto) not in the Johto Cup. The regional Pokédexes of the games (e.g. Johto's dex with many Kanto Pokémon) are deliberately not used, because they differ per game version.

**NPC teams:** NPCs focus on the strongest form available **within the region**: a species qualifies when none of its evolutions is in the same dex range. So the Kanto Cup NPCs may field Magneton, Golbat, Rizeros, Sichlor, Chaneira or Porygon (their evolutions are from later regions), which the normal `fullyEvolved` filter would drop. Baby Pokémon are excluded from the NPC pool (a species whose evolution has a *lower* dex number: Pichu, Pii, Elekid, Azurill, Mampfaxo, …); the player may still use them.

**Ruleset contents:**
- `checkPlayerTeam`: every slot's dex number must be in the cup's range; otherwise the start is disabled and the Pokémon from other regions are listed.
- `opponentSpec`: `fullyEvolvedOnly: false`, `species: s => inRange(s.num) && finalInRegion(s) && !isBaby(s)`. Needs the evolution data in `species-gen6.json`: an `evos: number[]` field (dex numbers of direct evolutions) next to `evoStage`.
- Moves and items: no extra restrictions.
- **At most one legendary Pokémon per team (user)**, for the player and the NPCs, exactly like the Experts Cup: `checkPlayerTeam` lists the legendaries when there are two or more, `opponentSpec` sets `maxLegendaries: 1`, and the global setting still applies to NPCs on top. The check is a shared helper (`core/cups/rules/legendary-cap.ts`) used by both rulesets.

### 2.10 Ruleset 6: "Legendary Cup" (specified by the user)
**Rule (user):** only legendary Pokémon are allowed, and the same Pokémon may not appear twice in a team.

**Name (decided):** "Legendary Cup" in every language, id `legendary`, file `rulesets/legendary-cup.ts`.

**Which Pokémon:** the existing `SpeciesInfo.legendary` flag (Legendary, Mythical, Sub-Legendary), which gives **54 species** in dex 1–721, from Arktos to Volcanion, including Mew, Phione, Manaphy and Victini. All of them are final stages and all find 3 attacks with ≥ 70 BP, so the NPC roll needs no moveset change. Alternate formes (Deoxys forms, Kyurem fusions, …) stay out, as everywhere in the app.

**Ruleset contents:**
- `checkPlayerTeam`: every slot must be legendary, and no species may appear twice (species clause: same dex number = same Pokémon); otherwise the start is disabled and the offending slots are listed ("Mewtu ist nicht legendär" / "Rayquaza ist doppelt").
- `opponentSpec`: `species: s => s.legendary`, `legendaries: true` (this cup **overrides** the global "Legendäre erlauben" setting, otherwise the pool would be empty). The NPC roll already never repeats a species within a team.
- Different NPC teams in the same run may share a species (54 species for up to 8 × 6 slots).
- The species clause is a shared helper (`core/cups/rules/species-clause.ts`) so other cups can switch it on later.

### 2.11 Team size and the player's team selection (specified by the user)
**Rule (user):** the number of Pokémon per team is a setting of every cup, the player has to keep to it as well, and if the player's team holds more Pokémon, the player picks which ones take part.

- **Setting:** "Pokémon pro Team" (1–6, default 6, doubles ≥ 2) in the common settings (2.3). It replaces the opponent-only team size of `opponent-rules`; there is no "growing" team size, because both sides always have the same count. A ruleset may pin it via `fixed.teamSize`.
- **More Pokémon than the setting** (e.g. 6 in the team, cup with 3): after "Cup starten" a **team selection** step opens ("Wähle 3 Pokémon"). The player taps exactly N Pokémon of the active team; the tap order is the party order, so the first pick leads. Pokémon the ruleset forbids are greyed out with the reason (e.g. "Bisaflor: keine erste Entwicklungsstufe"), so a mixed team can still enter a Junior Cup with its eligible members.
- **Exactly N:** no selection step, the whole team enters (still checked).
- **Fewer than N** (confirmed): the start is disabled ("Dein Team hat nur 2 Pokémon, dieser Cup verlangt 3"). The player lowers the setting or fills the team.
- **Eligibility is checked on the selection**, not the whole team: `checkPlayerTeam` receives the N chosen Pokémon. Team-wide rules (one legendary at most, species clause) also count only the selection. "Cup starten" is enabled when at least one valid selection exists (enough eligible members).
- **The selection is fixed for the whole run** and stored in the run as a snapshot (`CupRun.entry: TeamPokemon[]`), like the tournament's locked multiplayer team (`TournamentFight.team`). Editing the team in the team builder during a run therefore does not change the cup team, and `RunCarry` (keyed by party slot) stays consistent.
- Component: `pages/cups/cup-team-pick` (bottom sheet with the team's six sprites, counter "2 / 3", "Bestätigen"). It is generic and can later serve the tournament or Custom Battle.

### 2.12 Ruleset 7: "Random Cup" (specified by the user)
**Rule (user):** the player gets a team of randomly rolled Pokémon, just like the NPCs. Neither side is limited to final evolutions: any Pokémon may appear. Moves are completely random, with at most two status moves, and weak attacks (< 50 power) without an extra effect are ignored.

**Name:** "Random Cup" in every language, id `random`, file `rulesets/random-cup.ts`.

**Ruleset contents:**
- `entrySpec()` (new hook on `CupRuleset`, default `null`): the roll for the player's own team. When it returns a spec (`rollsEntry`), the cups page skips the eligibility check and the team selection, `CupRollerService.rollEntry()` rolls the entry together with the stages, and "Nochmal antreten" rolls a new team. The active team plays no part (team size defaults to 6, doubles always possible).
- `opponentSpec` and `entrySpec` are the same: `fullyEvolvedOnly: false`, `moveRoll: 'random'`, `movesPerMon: 4` (the player's move limit, so both sides are equal).
- **Random moves** (`core/battle/random-moveset.ts`, used by `NpcTeamService` when `moveRoll: 'random'`): any legal move of the species, at most two status moves, no strong-attack threshold and no NPC avoid list. A damaging move is ignored when its Gen 6 base power is below 50 **and** it has no extra effect (`hasExtraEffect`: secondary effect, stat change, recoil / drain, multi-hit, priority, high crit, never misses, variable / fixed damage, trapping, switching, …). In practice that drops Pfund, Kratzer, Rankenhieb, Aquaknarre, Pikser, Windstoß, Zahltag, Trugschlag, Zurückhaltung, Säuselstimme and Feenbrise; Glut, Ruckzuckhieb, Doppelkick, Absorber and the like stay.
- Items are rolled like the NPCs' (`pickNpcItem`), natures stay neutral, legendaries follow the global "Legendäre erlauben" setting for both sides.

### 2.13 Ruleset 8: "Mono Cup" (specified by the user)
**Rule (user):** every Pokémon of a team has at least one type in common, as primary or secondary type (e.g. every Pokémon is a Water type). The NPC teams follow the same rule, but each team picks its own type, independent of the player's.

**Name:** "Mono Cup" in every language, id `mono`, file `rulesets/mono-cup.ts`.

**Ruleset contents:**
- Team-wide rule `rules/shared-type.ts`: `sharedTypeIssues` reports `cups.issue.noSharedType` once when a selection of two or more Pokémon has no common type (types read from the dex). `hasValidSelection` additionally needs `size` eligible Pokémon that share one type (`largestSharedTypeGroup`), so the start button and the team picker block a team without a large enough mono-type group.
- NPCs: `CupRuleset.opponentSpecs(plan, cfg)` (new hook, default `opponentSpec` per stage) lets a ruleset plan the whole run. The Mono Cup shuffles the 18 types and gives every stage the next one (`speciesFilter`: the species has the type as primary or secondary type), so no type repeats within a run of up to 18 fights; the champion's three rolls share its stage's type. Otherwise the normal roll: final stages, legendaries follow the global setting. Every type has at least 13 non-legendary final stages, enough for a team of six.

## 3. NPC roll changes (`core/services/npc-team.service.ts`)
`NpcTeamService.generate(size, opts)` already supports type rules. It gets the remaining `CupOpponentSpec` fields as optional extensions of `NpcTeamOptions`, all defaulting to today's behaviour:
- `speciesFilter?`, `fullyEvolvedOnly?` (default true), `legendaries?` (default: setting), `maxLegendaries?` (skip further legendaries once the cap is reached, like the distinct-type rule)
- `bannedMoves?` (merged into the move filter next to `NPC_AVOID`)
- `learnset?: 'natural'` (reads the natural learnset table) and `moveset?` (overrides `MIN_DAMAGING_BP` / `MIN_DAMAGING` for this roll)
- `bannedItems?` / `items?: false` (passed to `pickNpcItem`)

Custom Battle and the tournament keep calling it unchanged. A small adapter `cupSpecToNpcOptions(spec)` lives in `core/cups/`. If the restricted pool yields too few Pokémon (a narrow rule), the roll returns what it found and the cup service reports a clear error on the config screen ("Mit diesem Regelwerk lassen sich keine Gegnerteams bilden") instead of silently relaxing the rules, unlike the tournament's retry.

**Final opponent / escalation:** "best roll of N" rolls N candidate teams for the last stage and keeps the strongest by the tournament's strength measure (sum of `DamageCalcService.statLine()`). That measure moves from `tournament.service` into a shared helper (`core/battle/team-strength.ts`) so cup and tournament use the same number.

## 4. Run state (`core/services/cup-run.service.ts`)

### 4.1 Reuse of `TrainerRunService`
`TrainerRunService` already does everything a cup run needs (index, won/lost, `RunCarry`, pending hand-off to the battle screen, persistence), but it reads its members from an authored `RunRegion`. Plan:

1. Extract the generic part into `RunProgressService<M extends RunMember>` (abstract): run lifecycle, carry, pending, persistence, sanitize. Its abstract hook is `protected members(run): M[]` instead of `lookupRegion`.
2. `TrainerRunService` becomes a thin subclass that resolves members from the authored region (Gym / Elite Four unchanged from the outside).
3. `CupRunService extends RunProgressService<CupStage>` stores the rolled stages inside the run itself.

Stored as `pbs.cupRun`:

```ts
interface CupRun extends TrainerRunBase {   // index, status, lostTo, carry, format
  config: CupConfig;                         // incl. rulesetId + ruleset version
  stages: CupStage[];                        // CupStage extends RunMember { labelKey: string; strength: number }
  entry: TeamPokemon[];                      // the player's chosen Pokémon (2.11), snapshot for the whole run
}
```

Each `CupStage` *is* a `RunMember` (trainerId, name, title, team of `RunMon`), so the battle screen does not need to know where it came from. Names and sprites are rolled like in the tournament (`TrainerRosterService`, without the player's avatar, no repeats).

Sanitize drops the run when the ruleset id is unknown or its `version` changed, and validates stages like `sanitizeTournament` does (unknown items → `null` via `knownItemId`).

Optional, later: `pbs.cupTrophies` records won cups per ruleset (shown as a trophy row on the cup list).

### 4.2 Carry policy
`CupRuleset.carry` maps to the existing behaviour: `'hp'` = today's run rules (`applyRunCarry`), `'full'` = like the tournament, no carry. No new carry mechanics are needed for phase 1.

## 5. Battle screen hookup (`pages/battle/`)
Minimal, because a cup stage is a `RunMember` and `CupRunService` is a run service:
- `battle-setup.service.ts`: add `cupSvc` to the list in `takeChallenge()`. The player's party is `run.entry` instead of the active team (the same override path the tournament uses for `TournamentFight.team`; `pickFormat()` counts that party). `pickFormat()` already reads the run's format. `pickScene()`: cup runs use `config.background` (random outdoor scene per fight when "random"). `runMusic()`: cups get a random theme (or a `musicTheme` from the ruleset later).
- `applyRunCarry()`: skipped when the ruleset's carry is `'full'`.
- `battle.page.ts`: `continueRun()` already calls `svc.recordOutcome(won, carry)` and returns to `svc.route` = `/cups`. Nothing new.
- VS intro: the stage's title (e.g. "Cup-Herausforderer", final "Cup-Champion") via `npcNameOverride` like gym leaders.

## 6. Page (`pages/cups/`)
One routed page with three views, like `tournament` (config ↔ bracket) and `elite-four` (run view):

1. **Cup list** – one card per registered ruleset (name, description, a lock hint when the active team is not eligible, trophy if won). Phase 1 shows Junior, Rising, Experts, Natural, Legendary and the six Region Cups (the Region Cups grouped under a "Region Cups" heading).
2. **Config** – common settings (2.3) and the generic renderer for `ruleset.options` (2.2), the eligibility result (reasons listed, start disabled when no valid selection exists), "Cup starten" → team selection when the team is larger than the setting (2.11) → loading state while the NPC teams are rolled.
3. **Run view** – reuses the look of the Arenaleiter run: a row of stage chips (done / next / open), the next opponent card (sprite, name, title, team sprites, stage label) with "Kampf starten", "Aufgeben", and win / defeat screens ("Cup gewonnen!", "Ausgeschieden gegen …").

If an active cup run exists, opening `/cups` goes straight to the run view (like the gym page). Components split per view (`cup-list`, `cup-config`, `cup-run`, `cup-option-field`) so no file grows large; styles reuse `shared/styles/_config-form.scss` and the elite-four run styles (extract the shared run-row SCSS into a partial instead of copying it).

i18n: new `cups.*` block in `de.json` / `en.json` (`teamSelect.cups`, `cups.title`, `cups.stage`, `cups.final`, `cups.start`, `cups.won`, `cups.lostTo`, `cups.ineligible.*`, one `cups.rulesets.<id>.{name,description}` per ruleset, option labels under `cups.options.*`).

## 7. Compatibility with the Masters-8 plan
A separate thread plans the Masters-8 challenge (anime tournament of authored top trainers, Ash = Red). The two plans stay compatible this way:
- **Same menu:** both are buttons in the Herausforderungen submenu; the menu becomes a list of challenge entries (one `ion-button` each). No layout change needed for 5 entries.
- **Shared shapes:** both fight `RunMember`s. Masters-8 uses authored members, cups use rolled ones; the battle hookup is identical.
- **Shared bricks, no ownership clash:** the `RunProgressService` extraction (4.1) and the shared `team-strength` helper (3) are useful for both. Whichever plan is implemented first does the extraction; the other builds on it. If Masters-8 is bracket-based it reuses `TournamentBracket`, which this plan does not touch.
- **No cup-specific code in shared files** beyond adding `cupSvc` to `takeChallenge()` and one menu button.

## 8. Tests
- `core/cups/*.spec.ts`: registry ids unique; option sanitize (clamp, defaults, unknown keys); `cup-plan` stage count / team size / final stage; selection rules (exactly N, fewer than N blocked, ineligible members not selectable, team-wide rules on the selection only); each ruleset's `checkPlayerTeam` and `opponentSpec`.
- `npc-team.service.spec.ts`: new filters (species filter honoured, banned moves never picked, `items: false` → no items), old callers unchanged.
- `cup-run.service.spec.ts`: start rolls N stages, win advances, final win = `won`, loss = `lost` with `lostTo`, carry vs full heal, the run fights with `entry` and ignores later team-builder edits, resume from storage, unknown ruleset / version → run dropped.
- Regression: existing `trainer-run` / gym / elite-four specs stay green after the extraction.
- E2E smoke (`e2e/`): Herausforderungen → Cups → Experts Cup → start → first fight opens the battle screen.

## 9. Phases
1. **Framework + first cup:** `core/cups/` (interface, registry, config, plan, Junior Cup, Rising Cup, Experts Cup, Natural Cup, the six Region Cups, Legendary Cup), NPC roll extensions, `RunProgressService` extraction, `CupRunService`, page with the three views, menu button, battle hookup, tests.
2. **Real rulesets:** one file per ruleset the user specifies, plus their i18n strings and specs. No page or service changes expected; if a ruleset needs a new kind of option or restriction, extend the schema / spec once.
3. **Extras (optional):** trophies, per-ruleset music or scene, coop cup over `coop-run`, cup presets (save a config like Custom Battle).

## 10. Open questions for the user
Answered: the rulesets (2.5–2.10), the player's team is checked (2.11), team size for both sides (2.11).

Still open (the plan uses the stated default until answered):
1. Run rules: HP restored + PP/status carried (like Arenaleiter), or full heal (like Turnier)? Per ruleset or global? *Default: like Arenaleiter, for every cup.*
2. How many fights per cup, fixed or configurable? Is there a special final opponent? *Default: configurable 3–8 (5), final "Cup-Champion" on.*
3. Should won cups be recorded (trophies)? *Default: phase 3.*

## 11. As built (2026-12-04)
- Everything above is implemented, with these small differences:
- `CupOpponentSpec` is not a separate type: `CupRuleset.opponentSpec()` returns `NpcTeamOptions` directly (new optional fields `speciesFilter`, `fullyEvolvedOnly`, `legendaries`, `maxLegendaries`, `learnset`, `minDamagingBp`, `minDamaging`, `preferEviolite`), so no adapter is needed.
- The Junior Cup keeps the default moveset bar; the Natural Cup lowers it to 2 attacks with >= 60 BP.
- The player's party in a cup comes from `RunProgressService.entryTeam()`; the battle screen uses it the same way as the tournament's locked multiplayer team.
- When a cup is opened for the first time, "Pokémon pro Team" starts at the size of the active team (at most 6), so a small team is not blocked by the default of 6.
- Shared run-track / panel styles moved to `shared/styles/_run-track.scss` (used by the Arenaleiter / Top-Vier page and the cups page).
- No ruleset declares options yet; the schema, its sanitizer and the generic renderer (`cup-option-field`) are in place for future cups.


## 12. Zufallsteam entry (2026-12-12)

While the active team is the rolled default **Zufallsteam** (`SavedTeam.random`, see `core/services/random-team.service.ts`), a cup does not check the active team: like the Random Cup it rolls the player's entry. `CupRuleset.randomEntrySpec(cfg)` returns `entrySpec()` if the ruleset has one, else its `opponentSpec` for a non-champion stage, so the entry obeys the same pool (evolution stage, region, legendary cap, natural learnset, Mono type). `CupRollerService.rollRandomEntry` rolls it with natures, abilities and useful items, validates it with `teamIssues` and retries up to 5 times before failing with `CupRollError`. The run stores `rolledEntry: true`, and "Nochmal antreten" rolls a new entry. The Random Cup goes through the same path, so its entry now carries natures and abilities too.
