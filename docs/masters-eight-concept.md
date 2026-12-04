# Concept: Masters 8 challenge ("Masters-8-Turnier")

**Status:** plan only, **not implemented** (2026-12-04). Open decisions are marked **[Entscheidung]**.

## 1. Context

The anime *Pokémon Reisen / Pokémon Journeys* ends its World Coronation Series with the **Masters Eight Tournament**: the eight best trainers in the world fight a knockout tournament, and Ash wins it. The app already has three challenge modes behind the "Herausforderungen" submenu (PR #1): **Turnier**, **Arenaleiter**, **Top-Vier**. This doc plans a fourth one that recreates the Masters 8 with authored teams.

The games have no Ash, so **Red takes Ash's place** with Ash's team. The player joins the bracket as a ninth trainer would, by taking one Master's seat (see 4.2).

## 2. Research: the anime tournament

Sources: [WikiDex: Torneo de los Ocho Maestros](https://www.wikidex.net/wiki/Torneo_de_los_Ocho_Maestros) and its episode pages EP1204–EP1221, [ashbattles.com](https://ashbattles.com/master), [win.gg overview](https://win.gg/news/guide-to-the-pokemon-world-coronation-series-masters-tournament/). Bulbapedia was not reachable from the research session; the move lists below come from episode summaries and should be spot-checked before authoring.

### 2.1 Rules

- Venue: Wyndon Stadium (German: Score City), Galar.
- Single elimination, singles only.
- **Quarterfinals: 3 vs 3. Semifinals and final: 6 vs 6.** A side loses when all its Pokémon are down.
- **One power-up per trainer and battle**: Mega Evolution, Z-Move *or* Dynamax/Gigantamax. The final was the exception: Leon asked that everyone could use everything.
- Full heal between rounds.

### 2.2 Participants (World Coronation Series rank)

| Rank | Anime | German | Title | Sprite in `assets/trainers/` |
|---|---|---|---|---|
| 1 | Leon | Delion | Champ von Galar, "Monarch" | `leon-masters.png` |
| 2 | Cynthia | Cynthia | Champ von Sinnoh | `cynthia-masters.png` |
| 3 | Steven | Troy | Ex-Champ von Hoenn | `steven-masters.png` |
| 4 | Lance | Siegfried | Champ von Kanto/Johto | `lance-masters.png` |
| 5 | Diantha | Diantha | Champ von Kalos | `diantha-masters.png` |
| 6 | Alain | Alain | Sieger der Kalos-Liga | `alain.png` |
| 7 | Iris | Lilia | Champ von Einall | `iris-masters.png` |
| 8 | Ash → **Red** | Rot | Sieger der Alola-Liga | `red-masters.png` |

All eight sprites are already in the repo (several in Masters outfits).

### 2.3 Bracket and results

```
Viertelfinale              Halbfinale             Finale
Leon     ─┐
          ├─ Leon      ─┐
Alain    ─┘             ├─ Leon      ─┐
Lance    ─┐             │              │
          ├─ Diantha   ─┘              │
Diantha  ─┘                            ├─ Ash (Weltmeister)
Cynthia  ─┐                            │
          ├─ Cynthia   ─┐              │
Iris     ─┘             ├─ Ash       ─┘
Steven   ─┐             │
          ├─ Ash       ─┘
Ash      ─┘
```

| Match | Episodes (WikiDex) | Result | Power-ups |
|---|---|---|---|
| QF Leon vs Alain | EP1204 | Leon | G-Max Rillaboom; Mega Charizard X (Alain) |
| QF Lance vs Diantha | EP1205 | Diantha | Dynamax Dragonite; Mega Gardevoir |
| QF Cynthia vs Iris | EP1206 | Cynthia | Mega Garchomp |
| QF Steven vs Ash | EP1207 | Ash | Mega Metagross; Z-Move Pikachu |
| SF Leon vs Diantha | EP1210–EP1211 | Leon | G-Max Charizard; Mega Gardevoir |
| SF Cynthia vs Ash | EP1212–EP1214 | Ash | Dynamax Togekiss; Mega Lucario |
| Final Ash vs Leon | EP1218–EP1221 | Ash | everything allowed (G-Max Gengar/Pikachu/Charizard/Cinderace, Mega Lucario, Z-Move Pikachu) |

### 2.4 Teams as seen in the anime

**bold** = used in the quarterfinal. Moves are what the episodes show.

| Trainer | Pokémon (moves seen) |
|---|---|
| Leon | **Rillaboom** (Drum Beating, High Horsepower, Acrobatics, Knock Off), **Charizard** (Flamethrower, Air Slash, Dragon Pulse, Ancient Power, Fire Blast), Dragapult (Dragon Darts, Dragon Tail, Flamethrower, Thunderbolt), Mr. Rime (Powder Snow, Triple Axel, Psychic Terrain, Expanding Force), Cinderace (High Jump Kick, Pyro Ball, Iron Head, Scorching Sands), Inteleon (Liquidation, Dark Pulse). In the QF Leon only needed 2 of his 3. |
| Cynthia | **Gastrodon** (Rain Dance, Muddy Water, Acid Armor, Earth Power, Stone Edge), **Milotic** (Captivate, Hydro Pump, Iron Head), **Garchomp** (Draco Meteor, Dragon Claw, Dragon Pulse, Stealth Rock), Spiritomb (Sucker Punch, Hypnosis, Dream Eater, Destiny Bond), Roserade (Leaf Storm, Seed Bomb, Poison Sting), Togekiss (Air Slash, Zen Headbutt, Aerial Ace) |
| Steven | **Metagross** (Meteor Mash, Psychic, Flash Cannon, Agility), **Aggron** (Heavy Slam, Rock Tomb, a horn move), **Cradily** (Power Whip, Ingrain, Rock Throw, Meteor Beam) |
| Lance | **Dragonite** (Hyper Beam, Hurricane, Body Press, Ice/Dragon moves as Max Moves), **red Gyarados** (Aqua Tail, Dragon Pulse, Ice Fang), **Hydreigon** (Dark Pulse, Tri Attack, Flash Cannon) |
| Diantha | **Aurorus** (Light Screen, Reflect, Blizzard, Avalanche), **Gourgeist** (Trick-or-Treat, Shadow Sneak, Phantom Force), **Gardevoir** (Shadow Ball, Psychic, Moonblast, Thunder), Hawlucha, Tyrantrum (Hyper Beam), Goodra (Flamethrower). Her six are exactly her X/Y team. |
| Alain | **Chesnaught** (Hammer Arm, Spiky Shield, Gyro Ball, Pin Missile), **Charizard** (Dragon Claw, Flare Blitz), **Malamar** (Psycho Cut, Jaw Lock) |
| Iris | **Excadrill** (Metal Claw, Focus Blast, Drill Run), **Dragonite** (Thunder Punch), **Haxorus** (Psycho Cut, Giga Impact, Outrage, Dragon Pulse) |
| Ash → Red | **Dracovish** (Water Gun, Fishious Rend, Dragon Rush, Ice Fang, Crunch), **Gengar** (Will-O-Wisp, Dazzling Gleam, Shadow Ball, Sludge Bomb), **Pikachu** (Thunderbolt, Iron Tail, Quick Attack, Electroweb), Dragonite (Draco Meteor, Dragon Claw, Hurricane, Dragon Dance), Lucario (Aura Sphere, Bullet Punch, Double Team, Reversal), Sirfetch'd (Swords Dance, Fury Cutter, Leaf Blade, Detect) |

Steven, Lance, Alain and Iris only fought the 3 vs 3 quarterfinal, so their 6-mon teams have to be filled up (see 3.3).

## 3. Fit with the app's rules

### 3.1 What clashes

| Anime | App today | Consequence |
|---|---|---|
| Gen 8 species: Rillaboom, Cinderace, Inteleon, Dragapult, Mr. Rime (Leon), Sirfetch'd, Dracovish (Red) | Dex scope Gen 1–6 (`build-team-data` filters num ≤ 721), Showdown sprites only up to #721, `MOVE_LIBRARY` = Gen 6 moves | 7 of 48 Pokémon don't exist in the app. |
| Gen 7–8 moves (Drum Beating, Dragon Darts, Pyro Ball, Fishious Rend, Triple Axel, Expanding Force, Meteor Beam, Body Press, Jaw Lock, High Horsepower, Psychic Terrain, Scorching Sands) | not in `MOVE_LIBRARY`, no animation, no sound | Need Gen 6 replacements. |
| Mega Evolution, Z-Moves, Dynamax | not modelled (the Kalos gym file already notes Mega isn't) | No power-ups in phase 1 (see 5). |
| Abilities (Libero, Serene Grace …) | not modelled | Ignore, as everywhere else. |
| Level | always 100 | Nothing to do. |

### 3.2 [Entscheidung] Gen 8 Pokémon

- **A (recommended): Gen 6 stand-ins.** Keep the Gen 1–6 scope from `CLAUDE.md`. Each Gen 8 Pokémon gets the closest Gen 1–6 match by role, type and the moves it used. The team sheet notes the stand-in ("im Anime: Rillaboom"). Cost: roster data only.
- **B: add the 7 Gen 8 species** (and ~12 moves). Needs: dex/learnset build beyond #721, `Dex.forGen(8)` lookups for those entries, sprites/cries for #810–#887 (check whether the Showdown set offers them in the app's style), German names, 12 move animations + sounds, damage-calc checks. Much larger, and it breaks the documented scope.
- **C: A now, B later** as an optional "Original-Teams" switch once the dex grows.

Stand-in table for A:

| Anime | Stand-in | Why |
|---|---|---|
| Rillaboom (Leon) | Gewaldro (Sceptile) | Grass physical attacker; learns Leaf Blade, Acrobatics, Earthquake like Rillaboom's set |
| Cinderace (Leon) | Lohgock (Blaziken) | Fire kicker; High Jump Kick + Flare Blitz |
| Inteleon (Leon) | Quajutsu (Greninja) | Water "sniper/agent"; Water + Dark Pulse |
| Dragapult (Leon) | Maxax (Haxorus) | Dragon from Leon's own Schwert/Schild team |
| Mr. Rime (Leon) | Pantimos (Mr. Mime) | same evolution family; Psychic + Ice moves |
| Sirfetch'd (Red) | Galagladi (Gallade) | Fighting "knight" with Leaf Blade, Swords Dance, Fury Cutter |
| Dracovish (Red) | Impergator (Feraligatr) | Water biter; Ice Fang, Crunch, Dragon Claw |

### 3.3 Roster (proposal, Gen 6 rules, option A)

Order = lead first. **QF** marks the 3 that fight a quarterfinal. Moves are `@pkmn/sim` ids. All 48 sets below were checked against `public/assets/data/learnsets-gen6.json` (2026-12-04); the roster spec must still pass the same learnset test as the gym rosters (`gym-leader.model.spec.ts` style). Items follow the existing roster style (one item each, no duplicates needed).

**Delion (Leon)** — QF: Gewaldro, Glurak, Maxax
- Glurak: flamethrower, airslash, dragonpulse, ancientpower
- Gewaldro *(Rillaboom)*: leafblade, acrobatics, earthquake, crunch (Knock Off → Crunch)
- Maxax *(Dragapult)*: dragonclaw, dragontail, earthquake, dragondance
- Pantimos *(Mr. Rime)*: psychic, icepunch, icywind, reflect
- Lohgock *(Cinderace)*: flareblitz, highjumpkick, thunderpunch, bravebird
- Quajutsu *(Inteleon)*: hydropump, darkpulse, icebeam, watershuriken

**Cynthia** — QF: Gastrodon, Milotic, Knakrack
- Knakrack: dracometeor, dragonclaw, dragonpulse, stealthrock
- Kryppuk: suckerpunch, hypnosis, dreameater, destinybond
- Roserade: leafstorm, seedbomb, sludgebomb, shadowball
- Togekiss: airslash, zenheadbutt, aerialace, aurasphere
- Gastrodon: muddywater, earthpower, stoneedge, raindance
- Milotic: hydropump, captivate, irontail, icebeam

**Troy (Steven)** — QF: Metagross, Stolloss, Wielie; filled with his OR/AS team
- Metagross: meteormash, psychic, flashcannon, agility
- Stolloss: heavyslam, rocktomb, earthquake, ironhead
- Wielie: powerwhip, ingrain, ancientpower, rockslide
- Panzaeron *(filled)*: steelwing, spikes, drillpeck, toxic
- Armaldo *(filled)*: xscissor, stoneedge, aquatail, swordsdance
- Lepumentas *(filled)*: earthquake, psychic, reflect, lightscreen

**Siegfried (Lance)** — QF: Dragoran, Garados (red), Trikephalo; filled with his HGSS team
- Dragoran: hyperbeam, hurricane, icebeam, dragonclaw
- Garados: aquatail, dragonpulse, icefang, dragondance
- Trikephalo: darkpulse, triattack, flashcannon, dragonpulse
- Aerodactyl *(filled)*: rockslide, wingattack, crunch, ancientpower
- Glurak *(filled)*: flamethrower, airslash, dragonclaw, earthquake
- Seedraking *(filled)*: hydropump, dragonpulse, icebeam, raindance

**Diantha** — QF: Amagarga, Pumpdjinn, Guardevoir; full team = her X/Y team
- Resladero: flyingpress, xscissor, swordsdance, skyattack (from her X/Y set)
- Monargoras: hyperbeam, dragonclaw, headsmash, crunch
- Amagarga: blizzard, avalanche, lightscreen, reflect
- Pumpdjinn: trickortreat, shadowsneak, phantomforce, seedbomb
- Viscogon: flamethrower, dragonpulse, thunderbolt, muddywater
- Guardevoir: moonblast, psychic, shadowball, thunderbolt (Gardevoir cannot learn Thunder)

**Alain** — QF: Brigaron, Glurak, Calamanero; filled with his anime team
- Brigaron: hammerarm, spikyshield, gyroball, pinmissile
- Glurak: dragonclaw, flareblitz, blastburn, dragonpulse (meant as his "Mega X")
- Calamanero: psychocut, nightslash, superpower, foulplay
- Metagross *(filled)*: meteormash, zenheadbutt, bulletpunch, hammerarm
- Despotar *(filled)*: stoneedge, crunch, earthquake, hyperbeam
- Snibunna *(filled)*: icepunch, nightslash, metalclaw, iceshard

**Lilia (Iris)** — QF: Stalobor, Dragoran, Maxax; filled with her S2/W2 champion team
- Stalobor: ironhead, focusblast, drillrun, earthquake
- Dragoran: thunderpunch, dragonclaw, extremespeed, hurricane
- Maxax: outrage, dragonclaw, gigaimpact, dragondance
- Shardrago *(filled)*: dragonclaw, firepunch, rockslide, revenge
- Aeropteryx *(filled)*: acrobatics, rockslide, dragonclaw, crunch
- Lapras *(filled)*: surf, icebeam, thunderbolt, sing

**Rot (Red, as Ash)** — QF: Impergator, Gengar, Pikachu
- Pikachu: thunderbolt, irontail, quickattack, electroweb (item: Kugelblitz, the anime "Pikachu power")
- Gengar: shadowball, willowisp, dazzlinggleam, sludgebomb
- Lucario: aurasphere, bulletpunch, doubleteam, reversal
- Dragoran: dracometeor, dragonclaw, hurricane, dragondance
- Galagladi *(Sirfetch'd)*: swordsdance, leafblade, furycutter, protect (Detect → Protect)
- Impergator *(Dracovish)*: icefang, crunch, dragonclaw, waterfall

## 4. Game design

### 4.1 Flow

1. **Herausforderungen → "Masters 8"** (button disabled unless `teamService.activeReady()`, like the others).
2. **Config view:** the eight Masters as cards (rank, sprite, title, team icons). The player picks the seat to take (4.2). Rules summary: "Viertelfinale 3 gegen 3, Halbfinale und Finale 6 gegen 6, Einzelkampf". Toggle "Kanonischer Verlauf" (4.4). "Turnier starten".
3. **Bracket view:** reuse `<app-tournament-bracket>` with the fixed anime pairings. Next-match card shows round, opponent and team (`tournament-opponent`, `tournament-team-sheet` reused).
4. **Quarterfinal only: "Wähle 3 Pokémon"** from the active team before the fight (order = lead first). The opponent uses their QF trio.
5. Semifinal and final: full active team vs the opponent's six. Full heal before each round, as in the anime and in the Turnier mode.
6. **End states:** won → "Du bist Weltmeister!" with a stored completion mark; lost → "Ausgeschieden gegen X", champion shown. "Neuer Versuch" / "Zum Menü".

### 4.2 [Entscheidung] The player's seat

The bracket has exactly 8 seats and Red is fixed. Proposal: **the player replaces one Master of their choice** and takes over that Master's bracket position; default seat **Lilia (rank 7)**, so Red vs Troy and the anime half of the bracket stay intact. Choosing Delion's seat gives "Leon's path", choosing Red is not allowed.

Alternative for later: **"Masters-Marathon"**, a gauntlet against all eight in reverse rank order (Rot … Delion) like the Top-Vier run (`TrainerRunService`, HP/status carry). Cheap to add once the roster exists, but it is not a tournament.

### 4.3 Seeding

Fixed anime bracket, not shuffled: `[Delion, Alain, Siegfried, Diantha, Cynthia, Lilia, Troy, Rot]`, the player's id replacing the chosen Master. `TournamentBracket.create()` shuffles today; it needs a `TournamentBracket.seeded(ids)` factory (pure, tested) that keeps the given order.

### 4.4 NPC vs NPC matches

- Default: instant result by team strength (`resolveRound`, as in Turnier).
- **"Kanonischer Verlauf" on:** a match whose two entrants met in the anime gets the anime result (Delion > Alain, Diantha > Siegfried, Cynthia > Lilia, Rot > Troy, Delion > Diantha, Rot > Cynthia, Rot > Delion). Other pairings fall back to strength. Implemented as an optional `decide(a, b)` override passed to the bracket's resolver.

### 4.5 Presentation

- Background: `arena-night` for the final, `arena-day` before (stadium scenes exist). A dedicated "stadium" scene for `build-backgrounds.mjs` is optional.
- Music: the opponent's home generation's `elite4_gen<N>` theme (Rot → gen1, Cynthia → gen4, Troy → gen3, Siegfried → gen2, Diantha/Alain → gen6, Lilia → gen5, Delion → no gen 8 track: gen6, or the free-music engine gets a "masters" theme later). Extend `runMusic()` for this source.
- Opponent intro line with rank and title ("Rang 1 · Delion, Monarch der Galar-Region").
- Trainer artwork: the existing "Trainer-Darstellung" setting already covers these ids if artwork exists.

## 5. Power-ups (later phase)

Phase 1 has none: the anime power-ups are represented by strong sets and items only. A later phase could add **Mega Evolution only** (stat/type swap from `@pkmn/sim` Mega formes in Gen 6, one per side and battle, NPC triggers it on its signature Pokémon: Glurak (Alain, X), Metagross, Guardevoir, Knakrack, Lucario (Rot)). That needs Mega sprites, an animation, an engine rule and a menu toggle, so it gets its own concept doc. Z-Moves and Dynamax stay out (Gen 7/8 mechanics).

## 6. Technical plan

Follows the existing structure; no file over 1000 lines.

### 6.1 Models — `core/models/masters-eight/`
- `masters-eight.model.ts`: `MasterEntrant extends RunMember` with `rank`, `region`, `gen` (music), `quarterTeam: RunMon[]` (3), `team: RunMon[]` (6), optional `animeNote` per mon ("im Anime: Rillaboom"). `MASTERS_EIGHT: MasterEntrant[]`, `MASTERS_BRACKET_ORDER`, `CANON_RESULTS`.
- One file per trainer or per half (`masters-eight-top.model.ts`, `masters-eight-bottom.model.ts`) to keep files small, re-exported from the entry file.
- `masters-eight.model.spec.ts`: 8 entrants, ranks 1–8 unique, every QF mon is in the team, every move/species/item resolves, learnset legality (same check as the gym spec).

### 6.2 Bracket core — `core/battle/tournament-bracket.ts`
- `TournamentBracket.seeded(ids)` (fixed order).
- `resolveRound(..., decide?)` / `resolveAll(..., decide?)`: optional fixed result per pairing before the strength roll.
- Specs for both.

### 6.3 Service — `core/services/masters-eight.service.ts`
- Option 1 (preferred): extract the bracket lifecycle of `TournamentService` (persist / load / sanitize, `nextMatch`, `recordOutcome`, `setPending` / `takePending`, `knockedOutBy`, `champion`) into an abstract `BracketRunService` and let `TournamentService` (rolled entrants) and `MastersEightService` (authored entrants) extend it, the same way `TrainerRunService` serves Gym and Top-Vier.
- State: `{ seat: string, canon: boolean, rounds, status, lostTo }`; entrants are rebuilt from the roster, not stored. Storage key `pbs.mastersEight`.
- `nextFight()` returns a `TournamentFight`-shaped object: opponent team for the round (QF trio or six), `format: 'singles'`, `partyLimit: 3 | 6`, `report`, `returnRoute: '/masters-eight'`.
- Completion mark `pbs.mastersEight.won` (date of first win) for the config view.

### 6.4 Battle screen
- `battle-setup.service.ts`: one more opponent source (or reuse the `tournament` source if the service hands over a `TournamentFight`). New: honour a **party limit / chosen slots** for the player (QF 3 of 6). The coop run already plays with 3 Pokémon per player; reuse its trimming path.
- `battle.page.ts`: `inRunBattle` / `continueRun()` already handle tournament fights via `report()`.
- `runMusic()` / `pickScene()` per 4.5.

### 6.5 Pages
- Route `masters-eight` in `app.routes.ts` (lazy).
- `pages/masters-eight/`: page with config / bracket / result views; child `masters-seat-picker` (8 cards); `party-pick` (choose 3, reusable later for other 3 vs 3 modes). Bracket, opponent card and team sheet reused from `pages/tournament/`.
- `team-select`: "Masters 8" button in the Herausforderungen submenu.
- i18n: `public/assets/i18n/de.json` / `en.json` keys under `mastersEight.*`.

### 6.6 Tests
- Unit: roster spec, bracket `seeded` / `decide`, service lifecycle (seat replace, QF limit, canon results, loss resolves to a champion, reload, broken data rejected).
- E2E (Playwright): start with a seat, see the bracket, open a QF, the pick-3 dialog limits to 3.

## 7. Phases

1. Roster data + spec (option A).
2. Bracket `seeded` + `decide`, `BracketRunService` refactor (Turnier behaviour unchanged, its specs stay green).
3. `MastersEightService` + page + submenu entry + party pick.
4. Battle hookup, music, backgrounds, i18n, E2E.
5. Optional: Masters-Marathon, Mega Evolution, Gen 8 species (option B/C), multiplayer (both players in the bracket via `TournamentRun`).

## 8. Open decisions

1. **Gen 8 Pokémon:** stand-ins (A, recommended), add them (B), or A now and B later (C).
2. **Player seat:** replace a Master of choice (recommended, default Lilia) or only the Marathon variant.
3. **Name in the menu:** "Masters 8", "Masters-Acht" or "Meister-Acht-Turnier".
4. **Movesets:** the sets in 3.3 are a proposal; a learnset check during authoring may swap single moves.
