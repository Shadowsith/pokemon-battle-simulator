# Add abilities (Gen 8 logic) — implemented

Status: implemented (all four phases). Every Pokémon has an ability; the
player picks among the species' slots in the team builder and in Custom
Battle's team mode, exactly like the nature picker.

Every Pokémon gets an ability. Gen 8 logic for ability slots: a species has
ability slot 1 (`0`), slot 2 (`1`, if it exists) and a hidden ability (`H`);
the player picks one of them per Pokémon in the team builder, exactly like the
nature picker. Event-only abilities (`S`) are excluded. A Pokémon without a
stored choice defaults to slot `0`, which matches wild Pokémon in the games.

Data source is `@pkmn/sim` (Gen 6 dex data, same as natures/moves/items):
`Dex.forGen(6).species.get(id).abilities` → `{ 0: 'Blaze', H: 'Solar Power' }`,
`Dex.forGen(6).abilities.get(id)` → name / shortDesc. The custom battle
engine executes the effects; `@pkmn/sim` is data only, as everywhere else.

## Phase 1 — data model

1. **`src/app/core/models/ability.model.ts`** (new, mirrors `nature.model.ts`):
   - `type AbilityId = string` (@pkmn/sim ability id, also the i18n key suffix `abilities.<id>`).
   - `speciesAbilities(speciesId): AbilityId[]` — the species' selectable slots `0`, `1`, `H` in that order, read from `Dex.forGen(6)`.
   - `defaultAbility(speciesId): AbilityId` — slot `0`.
   - `abilityInfo(id)` — name + shortDesc from `Dex.forGen(6).abilities`.
   - `knownAbilityId(id, speciesId): AbilityId | undefined` — keep only ids the species actually has (used by sanitizers; unknown → undefined = slot-0 default).
2. **`team.model.ts`**: add `ability?: AbilityId` to `TeamPokemon`; extend `sanitizeMon` to validate it via `knownAbilityId(m['ability'], speciesId)` (older saves without the field pass through unchanged — no migration needed).
3. **`pokemon.model.ts`**: add `ability?: AbilityId` to `BattlePokemon`.
4. **`battle-pokemon.ts`**: add `ability?: AbilityId` to `SpeciesSlot`; `toBattlePokemon` carries it through and falls back to `defaultAbility(speciesId)` when missing, so every battle Pokémon always has an ability.
5. **`trainer-run.model.ts`**: add optional `ability?: AbilityId` to `RunMon` (authored NPC teams of Top-Vier / Arenaleiter / Masters 8 can set it; default slot `0` otherwise). Team export/import (`team-transfer.model.ts`) needs no shape change — it goes through `sanitizeMon`.

## Phase 2 — UI (pick the ability like the nature)

6. **German/English ability names**: `scripts/fetch-ability-names.mjs` (new, mirrors `fetch-species-names.mjs`) fetches the German name + flavor text of every Gen 6 ability from PokeAPI into `scripts/ability-names.de.json` and generates `src/app/core/models/ability-names.de.ts` (186 abilities; synchronous lookup like the species names). English names/descriptions come straight from `@pkmn/sim` (`abilityInfo`). `game-names.ts` / `GameNameService` expose `ability(id)` / `abilityDesc(id)`; i18n only carries `abilities.label` plus the `battle.log.ability.*` / `battle.weatherName.*` log keys in `public/assets/i18n/de.json` + `en.json`.
7. **`src/app/shared/ability-select/ability-select.component.ts`** (new, mirrors `nature-select`): a `SearchSelectComponent` whose options are `speciesAbilities(speciesId)` with localized name + shortDesc as hint. Inputs: `speciesId`, `value`; output: `selected`. Rendered only when the species has more than one ability (otherwise the slot-0 default is implied).
8. **`pages/teams/teams.page.html` / `.ts`**: add `<app-ability-select>` next to the nature slot in the Pokémon edit card; `setAbility(index, ability)` in `TeamService` (same update pattern as `setNature`).
9. **`pages/custom-battle`** (team mode): same picker next to its nature slot.
10. **Battle HUD** (`pages/battle/battle.page.html`): show the ability name next to the HP bar / item icon like `hud-item` does (own side always; opponent's ability shown once revealed by an effect).

## Phase 3 — battle engine

11. **`src/app/core/battle/ability-effects.ts`** (new, mirrors `item-effects.ts`): pure functions over BattlePokemon + Move — `entryAbility` (Drizzle / Drought / Sand Stream / Snow Warning set weather; Intimidate drops the foes' Atk), `abilityOffenseMods` (pinch abilities Blaze/Overgrow/Torrent/Swarm ×1.5 below ⅓ HP; Huge Power / Pure Power ×2 Atk; Guts ×1.5 with a status; Technician / Iron Fist / Strong Jaw / Mega Launcher / Tough Claws power boosts; Tinted Lens ×2 on resisted hits), `abilityDefenseMods` (Levitate / Flash Fire / Volt Absorb / Water Absorb / Storm Drain / Lightning Rod / Motor Drive / Sap Sipper immunities, absorb-heal for Volt/Water Absorb; Thick Fat, Filter / Solid Rock, Multiscale, Marvel Scale, Fur Coat), `abilitySpeedMult` (Chlorophyll / Swift Swim / Sand Rush / Slush Rush ×2 in their weather, Quick Feet ×1.5 with a status — wired into `DamageCalcService.effectiveSpeed(mon, weather)`), `abilityResidual` (Rain Dish / Ice Body heal, Dry Skin in rain/sun). Unknown abilities are inert (the name still shows).
12. **Hook points** in `core/battle/engine/`:
    - `battle-engine.ts`: `runEntryAbilities(slot)` runs after every send-out (initial throw and `sendIn`, i.e. switches / replacements / drag-ins); `applyResiduals` applies `abilityResidual`; turn-order speeds pass the weather to `effectiveSpeed`.
    - `resolver/move-resolver.ts`: ability immunities gate before the accuracy roll (like Air Balloon, with absorb-heal); `resolveHit` multiplies the ability offense/defense mods into the damage mods. `resolver/special-moves.ts` (Future Sight hit) applies the ability defense mods too.
13. **Log lines**: `LogRef` gained an `{ ability }` variant (`abilityRef`), rendered by `LogTextService` via `GameNameService.ability` in the viewer's language; new i18n keys `battle.log.ability.{weather,statDrop,immune,absorb,heal,hurt}` + `battle.weatherName.*`.

## Phase 4 — tests

14. `ability.model.spec.ts`: `speciesAbilities` slot order (0, 1, H; no `S`), `knownAbilityId` rejects abilities the species doesn't have, `defaultAbility` / `defaultAbilityByDex` = slot 0, `sanitizeMon` keeps/drops abilities, `toBattlePokemon` defaults to slot 0 and carries an explicit choice.
15. `core/battle/ability-effects.spec.ts`: pure-function tests (entry, offense, defense, speed, residuals) plus headless engine tests — Intimidate on `sendIn`, Drizzle rain on entry, Levitate Ground immunity, Volt Absorb heal, Blaze below ⅓ HP.

## Out of scope for this pass (follow-ups)

- Ability-changing abilities (Trace, Role Play, Skill Swap, Wandering Spirit, Receiver/Power of Alchemy), form-changing abilities ( stance change ), Mega evolution, and abilities interacting with held items (Klutz, Unnerve) — the engine hooks in phase 3 make these incremental additions.
