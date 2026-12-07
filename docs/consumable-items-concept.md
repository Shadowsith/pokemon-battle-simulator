# Consumable items ("Beutel") – concept

Status: **Phase A implemented** (A0–A6, E2E in `e2e/single-player.spec.ts`) –
catalogue (`bag-item.model.ts`), `Bag` (`core/battle/bag.ts`), icons
(`scripts/build-bag-icons.mjs` → `public/assets/sprites/bag/`, rendered by
`item-icon`), the pure rules (`core/battle/bag-effects.ts`), the engine's item
command / order bucket / reservation / consumption (`engine/bag-action.ts`,
`battle-engine.ts`, `controller.ts`, `battle-format.ts`), the presenter call
`useItem` (DOM animation + synthesized chime, wire call in multiplayer), the
battle menu's bag / target / move views (`pages/battle/bag-menu`,
`battle.page.*`), NPC item use (`npc-bag.ts`), Custom Battle `ItemRules`
(`item-rules.model.ts`, `shared/item-rules`) and the multiplayer lobby preset
(per-seat bags in `EngineConfig.items`, protocol v4). Phase B started: **B0–B4 are implemented** – HP / fainted carry
(`RunCarry.hp`, null = revived to full, applied by `applyCarry`),
`RunInventory` (money + bag) persisted with every run, prize money paid by
`recordOutcome` and shown on the result screen, the run inventory's bag
entering run battles and the remaining bag returned via
`recordOutcome(won, carry, { bag })`, authored NPC bags (`RunMember.bag`),
`RunRecoveryRules` with classic / challenge / hardcore presets
(`run-recovery-rules.model.ts`; cups take the ruleset's preset, Junior Cup
sells no Top-Genesung; Arenaleiter / Top-Vier / Masters 8 play challenge),
the shop + wallet + out-of-battle bag on the run pages
(`shared/run-inventory`, service `buyItem` / `sellItem` /
`useItemOutOfBattle`, concept 8.3), Gen 6 prices on `BagItem`.
Implemented on top: a per-run **options card** (`shared/run-options`,
`RunOptions` stored with the run) shown when every challenge / cup starts —
refresh HP (default on), refresh PP (default on), NPC item usage, market —
overriding the mode's preset via `applyRunOptions`.
Still open: multiplayer inventories / shop requests (B5), PP Up (B6).

## 1. Goal and scope

Players (and optionally NPCs) can use **consumable bag items** during a battle:
potions, status cures, revives, PP restorers and X items. Using an item takes
the whole turn of the Pokémon whose command it replaces.

- **Phase A** (first iteration) is about the battle itself and **Custom Battle**:
  the player's bag contents, whether NPCs use items and which ones are set up
  on the Custom Battle screen. Multiplayer battles get the same feature.
- **Phase B** puts items into run modes (cups, gym / Elite Four challenges,
  tournament, later Masters 8): prize money (Pokédollars), a shop between
  fights, an inventory that lasts through the run, and per-challenge rules for
  what is restored between fights.

Not in scope: Poké Balls (trainer battles only), held-item management in battle
(Trick / Knock Off already work on held items), key items, Mega Stones.

### Terms

| Term | Meaning |
|---|---|
| **Held item** | Existing `HeldItem` (`item.model.ts`): Leftovers, berries, gems … held by a Pokémon, triggered automatically. Unchanged. |
| **Bag item** | New: a consumable the **trainer** uses as their action for a turn. |
| **Bag** | Item id → count, owned by one trainer for one battle. |
| **Inventory** | Phase B: a bag plus money that lasts through a whole run. |

## 2. Item catalogue (Gen 6 values)

`@pkmn/sim` does **not** know these items (`Dex.items.get('potion').exists ===
false`), and the Showdown item icon sheet has no icons for them. So the
catalogue is a **hand-written static table** (not generated), with its own
names, descriptions and icons.

| Pocket | Item (DE / EN) | Effect |
|---|---|---|
| HP | Trank / Potion | +20 HP |
| HP | Supertrank / Super Potion | +50 HP |
| HP | Hypertrank / Hyper Potion | +200 HP |
| HP | Top-Trank / Max Potion | full HP |
| HP | Top-Genesung / Full Restore | full HP + cures major status and confusion |
| HP | Tafelwasser / Sprudel / Limonade / Kuhmuh-Milch | +50 / +60 / +80 / +100 HP (cheap shop alternatives, phase B) |
| Status | Gegengift / Antidote | cures psn / tox |
| Status | Feuerheiler / Burn Heal | cures brn |
| Status | Eisheiler / Ice Heal | cures frz |
| Status | Aufwecker / Awakening | cures slp |
| Status | Paraheiler / Paralyze Heal | cures par |
| Status | Hyperheiler / Full Heal | cures any major status and confusion |
| Status | Pokéflöte / Poké Flute | wakes every active Pokémon of both sides (optional) |
| Revive | Beleber / Revive | fainted → 50 % HP |
| Revive | Top-Beleber / Max Revive | fainted → 100 % HP |
| PP | Äther / Ether | +10 PP to one move |
| PP | Top-Äther / Max Ether | one move to full PP |
| PP | Elixier / Elixir | +10 PP to every move |
| PP | Top-Elixier / Max Elixir | every move to full PP |
| Battle | X-Angriff, X-Abwehr, X-Spezi-Angriff, X-Spezi-Verteidigung, X-Tempo, X-Treffer | +1 stage Atk / Def / SpA / SpD / Spe / Accuracy (Gen 6: +1; Gen 7 changed it to +2) |
| Battle | Angriffplus / Dire Hit | raises crit stage (**needs crit stages, which the engine doesn't model yet**) |
| Battle | Megablock / Guard Spec. | Mist on the user's side for 5 turns (**needs Mist mechanics, which the engine doesn't model yet**) |

**AP-Plus / AP-Top (PP Up / PP Max) are not bag items.** In the games they
raise a move's *maximum* PP permanently and cannot be used in battle.
`DamageCalcService.maxPp` currently returns the move's base PP (no PP Ups).
They therefore belong to phase B as a permanent run upgrade (see 8.6), not to
the battle bag. The PP *restorers* are Äther / Elixier.

Dire Hit and Guard Spec. are deferred until the engine has crit stages / Mist;
the catalogue only lists items whose effects the engine can apply.

## 3. Battle rules

1. **An item replaces the position's command.** In the command phase each
   position chooses Move, Switch **or Item**. The Pokémon in that position
   does not attack that turn, even if the item targets a different party
   member.
2. **Turn order: an item is always the first action of the round**, before
   switches and moves (as in the games). `orderActions` (`battle-format.ts`)
   gets a third bucket: `item` > `switch` > `move`.
   - **Speed plays no role for items** – neither for the item bucket as a
     whole nor within it. A slow Pokémon's trainer uses the item before the
     fastest foe moves. Priority moves (Quick Attack, Protect …) and Trick Room
     don't change this either; they only order the move bucket.
   - **Several items in one round** (player and NPC, or both positions in
     doubles) are executed one after the other like normal actions, each with
     its own log line and animation, in a fixed order (side by side, then
     position – player before opponent). The order is irrelevant for the
     outcome: a bag item only ever affects the using trainer's own party
     (rule 3), so one side's item never affects the opposing Pokémon at that
     moment, and the other side's item can't change what this one does.
   - Because items act first, the target is always in the state it was in when
     the item was chosen (no "potion on a Pokémon that was just KO'd").
3. **Targets:** any party member **the trainer owns**, active or on the bench
   (coop: only the trainer's own members, via `BattleState.owners`).
   - HP items: living, not at full HP.
   - Status items: living, has a matching status.
   - Revives: fainted only. A revived bench Pokémon stays on the bench; a
     revived member whose position is empty in doubles (no reserve left) is
     sent into that position at the end of the round, like a replacement
     (proposal, see open questions).
   - Äther / Top-Äther: a target **and** one move that is missing PP.
   - X items: the active Pokémon of the commanding position only.
4. **No useless items:** an item that would have no effect can't be chosen
   (greyed out in the menu, rejected by validation – the games' "Es hätte keine
   Wirkung."). Validation also counts items reserved by earlier commands of the
   same turn (doubles: two positions can't both spend the last Hypertrank, or
   both revive the same Pokémon).
5. **Consumption:** the count is decremented when the action executes. If the
   battle ends before (can't happen with item priority, but forfeit can), the
   item is not spent.
6. **Locks:** a position without a command request (charging / recharging)
   can't use items. Encore, Taunt and Choice locks do **not** block the bag
   (they limit moves, not the trainer). Embargo / Heal Block are not modelled;
   if they ever are, they apply here.
7. **NPC PP:** the NPC side doesn't track PP (`ppSides.opponent === false`), so
   PP items are never offered to an NPC. In PvP both sides track PP and may use
   them.
8. **Log and presentation:**
   - "{trainer} setzt {item} ein." then the effect line ("Die KP von {name}
     wurden aufgefüllt.", "{name} ist wieder wach.", "{name} wurde wiederbelebt.",
     "Der Angriff von {name} steigt.").
   - Active target: an item-use animation on its sprite (item icon pops up, sparkles,
     HP bar fills through the existing HP patch); bench target: log line only.
   - Sound `item_use` (and `item_revive`), synthesized like the other free misc
     sounds (`scripts/move-sounds/recipes/misc.mjs`).

## 4. Data model and engine (Angular-free)

New files, following the existing layout:

- `core/models/bag-item.model.ts` – `BagItem { id, pocket, effect, price,
  icon }`, `BagItemEffect` (`heal { amount | fraction, cures? }`, `cure {
  statuses }`, `revive { fraction }`, `restorePp { amount | full, allMoves }`,
  `boost { stat, stages }`), `BAG_ITEMS`, `bagItem(id)`, `knownBagItemId(id)`
  for sanitizers. German / English names via i18n keys (`items.bag.<id>`), not
  hard-coded in the table.
- `core/battle/bag.ts` – `class Bag`: counts per item id, `count(id)`,
  `take(id)`, `add(id, n)`, `toJSON()` / `Bag.from(untrusted)` (clamped
  0..99, unknown ids dropped). Shared by battle, config and run inventory.
- `core/battle/bag-effects.ts` – pure rules: `canUseOn(item, mon, moveId?,
  ctx)` and `applyBagItem(item, mon, ctx) → { hp, status, boosts, pp, log }`.
  Spec-tested in isolation like `item-effects`.
- `core/battle/engine/bag-action.ts` – executes an item action against the
  `BattleState` and `BattlePresenter` (keeps `battle-engine.ts`, ~520 lines, from
  growing).

Engine changes:

- `Command` (`controller.ts`) gets
  `{ kind: 'item'; itemId: string; target: number /* party idx */; moveId?: string }`.
- `CommandRequest` gets `items: ItemOffer[]` – the items this position's
  trainer may use right now, each with its valid targets (empty = bag closed /
  not allowed). `isValidCommand` checks against it; the engine's reservation
  check (rule 4) runs in `collectCommands` like the existing switch dedupe.
- `TurnAction.kind` gains `'item'`; `executeTurn` dispatches to `bag-action`.
- `BattleState` gets `bags: Record<Side, Bag[]>` – one bag per **owner
  position** (index 0 when one trainer runs the side, 0/1 in coop), set by the
  battle setup like the teams.
- `BattlePresenter` gets `useItem(itemId: string, slot: Slot | null)`
  (`null` = bench target): `DomPresenter` animates it, `HeadlessPresenter` no-ops,
  `BroadcastPresenter` serialises it.
- Fallback AI (invalid command, turn timer) never picks items for the player.

## 5. Battle UI

- `MenuState` gains `'bag' | 'bagTarget' | 'bagMove'`.
- **Bag view:** pocket tabs (KP, Status, Beleber, AP, Kampf), a list of items
  with icon, name, count and one-line description; items without any valid
  target are greyed out. Empty bag or items disallowed → button disabled with a
  hint ("In diesem Kampf sind keine Items erlaubt.").
- **Target view:** reuses the party list of the Pokémon menu (HP bar, status
  badge); invalid targets greyed out. Äther: then a move list with PP.
- Choosing commits `{ kind: 'item', … }` through `LocalController.commit`; in
  doubles "Zurück" / `undo` works as for moves.
- The bag counts shown subtract items already reserved by the other position
  this turn.
- Portrait and landscape layouts (`battle-portrait.scss`).
- **Icons:** the Showdown sheet has no potion icons. Recommendation: a small
  `scripts/build-bag-icons.mjs` that draws original SVG icons into
  `public/assets/sprites/bag/` (in line with the original backgrounds / music);
  `item-icon` learns to render them.
- Debug battle: the debug panel can fill / edit the player's bag.

## 6. NPC item use

`npc-ai.ts` gets a separate scorer, `npc-bag.ts`, that competes with the best
move score in `NpcController.chooseMove`:

- **Heal** when the active Pokémon is at ≤ 30–40 % HP, the heal is
  meaningful (≥ ~40 % of max HP) **and** the foe can't KO it anyway after
  the heal (otherwise healing wastes the turn). Prefer Hypertrank over Top-Trank
  when it heals enough.
- **Cure** sleep / freeze / paralysis on the active Pokémon when it still has
  good moves; ignore poison on a Pokémon that is about to faint.
- **Revive** a strong fainted member when the active Pokémon isn't in danger.
- **X items** at high HP in the first turns, at most twice per Pokémon.
- **Anti-stall:** max uses per battle (config), no heal two turns in a row
  with the same Pokémon, never heal when the foe's damage per turn exceeds the
  heal amount.
- Decisions use the battle rng (deterministic replays, host-only in
  multiplayer).
- Instant NPC-vs-NPC tournament results ignore items.

## 7. Custom Battle configuration (phase A5)

`CustomBattleConfig` gets `items: ItemRules`:

```ts
interface ItemRules {
  player: { enabled: boolean; bag: Record<string, number> };
  opponent:
    | { mode: 'none' }
    | { mode: 'random'; count: number; pockets: BagPocket[] }
    | { mode: 'custom'; bag: Record<string, number> };
  /** Max items one trainer may use in one battle (0 = unlimited). */
  maxUsesPerBattle: number;
}
```

- Player: presets ("Keine", "Standard", "Viel", "Eigene") plus a stepper per
  item (0..99).
- Opponent: none / random (N items rolled from the chosen pockets, seeded by
  the battle rng) / custom bag.
- Lives in a reusable `shared/item-rules` component (like `opponent-rules`),
  so tournament, cups and the multiplayer lobby can use it later.
- `sanitizeItemRules` in the model; saved Custom Battles without the field load
  as `player: disabled, opponent: none` (old saves behave as before), and get
  a spec.

## 8. Phase B – runs, money and shop

### 8.1 Prize money

- `RunInventory { money: number; bag: Bag }`, persisted with the run
  (`RunProgress` in `run-progress.service.ts`, so gyms, Elite Four, cups and
  Masters 8 all inherit it; the tournament stores it in `Tournament`).
- Every won fight pays `prize = base × stage factor` (champion / Elite Four
  bonus), shown on the result screen ("Du erhältst 2.400 ₽."). Values are
  balance settings (8.4), not game data, since every Pokémon is level 100.

### 8.2 Shop ("Markt")

- `shared/item-shop` component: catalogue with prices, buy (and sell at half
  price), wallet display. Opened from the run page between fights (button next to
  "Nächster Kampf").
- Which items are for sale is part of the challenge rules (e.g. Junior Cup:
  no Top-Genesung).
- Optional **Pokémon-Center**: full heal of the team between fights, free or
  for a price (another way to set the "reset" rules).

### 8.3 Using items outside battle

Healing *before* a fight needs a bag screen on the run page: the same item
logic (`bag-effects.ts`) applied to the carried team, with target and move
picking but no turn rules.

### 8.4 Per-challenge rules

```ts
interface RunRecoveryRules {
  hp: 'full' | 'carry';
  status: 'reset' | 'carry';
  pp: 'reset' | 'carry';
  fainted: 'revive' | 'stay';      // carry + stay = fainted members stay fainted
  bag: 'refill' | 'keep';          // refill = start bag every fight; keep = run inventory
  itemsAllowed: boolean;
  shop: boolean;
  startMoney: number;
  prizePerWin: number;
  npcItems: ItemRules['opponent'];
}
```

With presets: "Klassisch" (everything restored, no items), "Herausforderung"
(HP / status / PP carried, shop on), "Hardcore" (nothing restored, no shop).
Authored trainers (gym leaders, Elite Four, Masters) may get an authored
`bag` in their `RunMember` (e.g. two Hypertränke, like in the games), used when
`npcItems` is "authored".

**Required engine / run change:** `RunCarry` currently says "HP is always
restored" and stores only status and PP. `hp: 'carry'` and `fainted: 'stay'`
need `RunCarry.hp` (per party slot), and `entryTeam` / `toBattlePokemon` must
apply it. Without that, the shop has nothing to heal between fights.

### 8.5 Battle result back to the run

The battle page must hand back the remaining bag (and money for items it
spent) just like it returns the carry today (`recordOutcome(won, carry)` →
`recordOutcome(won, carry, bag)`).

### 8.6 PP Up / PP Max (optional)

As permanent upgrades bought in the shop: they raise one move's max PP of one
run member (`maxPp × 1.2` per PP Up, × 1.6 max). Needs a per-run max-PP table
the engine reads instead of the base PP.

## 9. Multiplayer (phase A6 / B5)

Host-authoritative, like everything else:

- `EngineCommand` (`events.ts`) gets
  `{ kind: 'item'; itemId; target: number; moveId?: string }`;
  `WireCommandRequest` gets the position's `items` offers; `fromEngineCommand`
  maps and the engine validates (a guest can't use items it doesn't have).
- `PresenterCall` gets `{ m: 'useItem'; item; slot: SlotRef | null }`.
- `BattleView` gets the bags (or at least the viewing seat's bag), so the
  guest's menu shows the right counts; `perspective.ts` mirrors them with the sides, and the
  new log lines are side-bound (trainer name).
- `EngineConfig` carries `items: ItemRules` and the starting bag per seat; the
  lobby host chooses the rules (both PvP players get the same). Coop: one bag
  per player (owner position).
- Phase B: coop run / tournament inventories per player, kept by the host;
  shop purchases are a request (`shop-buy`) the host validates and answers with
  the new inventory. In the tournament, NPC matches run on each device, so the
  match report must also send the remaining bag and money.
- Protocol version bump plus `protocol.spec` / `multiplayer.spec` /
  `coop.spec` cases.

## 10. Implementation plan

### Phase A – the bag in battle

| Step | Content |
|---|---|
| **A0** | Catalogue and data model: `bag-item.model.ts`, `Bag`, `bag-effects.ts` with spec, i18n names (DE / EN), icons script. *(Added: the items don't exist in `@pkmn/sim`, so everything else depends on this.)* |
| **A1** | Bag UI in the battle menu (pockets, list, counts, target and move picking), read-only: shows a debug bag but can't commit yet. |
| **A2** | Engine: `item` command, order bucket, validation and reservation, `bag-action`, presenter `useItem` + `DomPresenter` animation + sound, log lines. The player starts with a test bag (e.g. 3 Hypertränke) in Custom / Debug Battle. Design the wire shape already here so A6 is small. |
| **A3** | All catalogue effects (HP, status, revive incl. doubles refill, PP, X items), each with engine specs. |
| **A4** | NPC item use (`npc-bag.ts`, anti-stall, rng-driven), specs for "heals when sensible, doesn't loop". |
| **A5** | Custom Battle config (`ItemRules`, `shared/item-rules`, sanitizer + migration of saved battles, random NPC bags). |
| **A6** | Multiplayer: wire command / request / presenter call / view, guest menu, lobby rules, protocol version, specs. |
| **A7** | E2E: use a Hypertrank in a Custom Battle (Playwright), docs and CLAUDE.md update. |

### Phase B – runs

| Step | Content |
|---|---|
| **B0** | HP (and fainted) carry in `RunCarry`. *(Added: prerequisite for meaningful healing between fights.)* |
| **B1** | Pokédollars: `RunInventory`, prize money on the result screen, persistence + sanitizer. |
| **B2** | Run inventory flowing into and out of battles (8.5), out-of-battle item use on the run page (8.3). |
| **B3** | Shop UI between fights (catalogue per challenge, buy / sell), optional Pokémon-Center. |
| **B4** | `RunRecoveryRules` per challenge (cups, gyms, Elite Four, tournament, Masters 8) with presets; authored trainer bags. |
| **B5** | Multiplayer: inventories per player, shop requests, tournament reports with bag and money. |
| **B6** | (Optional) PP Up / PP Max as permanent upgrades. |

## 11. Validation – what the original plan was missing

1. **Item data source (→ A0).** The items are not in `@pkmn/sim` and the icon
   sheet has no icons: catalogue, names, descriptions and icons must be made
   first.
2. **AP-Plus is not a battle item.** It permanently raises max PP and can't
   be used in battle; the in-battle PP items are Äther / Elixier. Moved to B6.
3. **Dire Hit / Guard Spec.** need mechanics the engine doesn't have yet (crit
   stages, Mist) – deferred or need their own step.
4. **Turn order and targeting rules** (items first, bench targets, revive in
   doubles, reservations within a turn, no useless items) had to be decided –
   see section 3.
5. **Presentation** (presenter call, animation, sound, log lines incl.
   multiplayer replay and perspective) was not a step of its own; it's part of A2.
6. **HP carry between fights (→ B0).** Runs currently always restore HP, so
   the shop / out-of-battle healing would have no purpose without it.
7. **Out-of-battle item use** ("heal before the fight") needs its own UI (B2).
8. **Battle → run return channel** for the remaining bag (8.5).
9. **Persistence and migration:** saved Custom Battles and running runs /
   tournaments from before the change must load (sanitizers with defaults).
10. **Balance / anti-stall:** max item uses per battle, NPC heal loops,
    X item + Baton Pass, revive spam.
11. **Authored trainers' bags** (gym leaders, Elite Four, Masters) for the
    challenges (B4).
12. **Turn timer / fallback AI** must never spend the player's items.
13. **Tests:** `bag-effects` spec, engine specs (item costs the turn, order,
    validation, consumption), NPC spec, config sanitizer spec, protocol spec,
    one E2E flow.

## 12. Open questions

- Default for new Custom Battles: player bag "Standard" or none?
- Should the opponent's remaining item count be visible (the games hide it)?
- Coop runs: one shared wallet or one per player?
- Are items allowed in PvP by default (competitive play usually forbids them)?
- Should a revived Pokémon in doubles really fill an empty position at the end
  of the round, or stay on the bench (simpler, as in the games)?
