# Concept: Masters 8 challenge ("Masters-8-Herausforderung")

**Status:** phases 1–3 **implemented** (2026-12-05): roster, run service, page kind, battle hookup, i18n, tests. Open decisions are marked **[Entscheidung]**; phase 4 is still open.

## 1. Context

The anime *Pokémon Reisen / Pokémon Journeys* ends its World Coronation Series with the **Masters Eight Tournament**: the eight best trainers in the world fight a knockout tournament, and Ash wins it. The app already has three challenge modes behind the "Herausforderungen" submenu (PR #1): **Turnier**, **Arenaleiter**, **Top-Vier**. This doc plans a fourth one with the eight Masters and their authored teams.

**It is a challenge run, not a tournament** (decided 2026-12-04): the player fights the eight Masters one after another, in the order they were knocked out in the anime. The games have no Ash, so **Red takes Ash's place** with Ash's team. Ash won the tournament, so Red is the last opponent, the final.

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

### 3.2 Gen 8 Pokémon (decided: Gen 6 stand-ins)

- **A (chosen 2026-12-04): Gen 6 stand-ins.** Keep the Gen 1–6 scope from `CLAUDE.md`. Each Gen 8 Pokémon gets the closest Gen 1–6 match by role, type and the moves it used. The team sheet notes the stand-in ("im Anime: Rillaboom"). Cost: roster data only.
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

Order = lead first. **QF** marks the 3 that fought the anime quarterfinal (kept in the data for an optional 3 vs 3 setting, see 4.3). Moves are `@pkmn/sim` ids. All 48 sets below were checked against `public/assets/data/learnsets-gen6.json` (2026-12-04); the roster spec must still pass the same learnset test as the gym rosters (`gym-leader.model.spec.ts` style). Items follow the existing roster style (one item each, no duplicates needed).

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

### 4.1 Order of opponents

Knocked out in this order (episode order, see 2.3), the winner last:

| Fight | Opponent | Out in | Music (gen) |
|---|---|---|---|
| 1 | Alain | Quarterfinal vs Leon (EP1204) | 6 |
| 2 | Siegfried (Lance) | Quarterfinal vs Diantha (EP1205) | 2 |
| 3 | Lilia (Iris) | Quarterfinal vs Cynthia (EP1206) | 5 |
| 4 | Troy (Steven) | Quarterfinal vs Ash (EP1207) | 3 |
| 5 | Diantha | Semifinal vs Leon (EP1211) | 6 |
| 6 | Cynthia | Semifinal vs Ash (EP1214) | 4 |
| 7 | Delion (Leon) | Final vs Ash (EP1221) | 6 (no gen 8 track yet) |
| 8 | **Rot (Red, as Ash)** | Champion: **final fight** | 1 |

The order is fixed. Nothing is random, so no NPC-vs-NPC results, no bracket and no seat choice are needed.

### 4.2 Flow

1. **Herausforderungen → "Masters 8"** (button disabled unless `teamService.activeReady()`, like the others).
2. **Start view:** a short intro text and the eight opponents in order with sprite, rank and title. Format choice singles/doubles as in Top-Vier, default singles (the anime fought singles). "Herausforderung starten".
3. **Run view:** the list of opponents with their state (geschlagen / nächster / offen), the next opponent's team, "Kampf starten".
4. One loss ends the run ("Ausgeschieden gegen X", "Neuer Versuch").
5. After the win against Rot: "Du hast die Masters 8 bezwungen!" plus a stored completion mark.

This is exactly the Top-Vier flow, so the mode is a third use of the run page (`pages/elite-four`) and of `TrainerRunService`.

### 4.3 Between fights and team size

- Same rules as Top-Vier: HP is restored for every fight, spent PP and lingering status carry over (`RunCarry`). This keeps the three challenge runs consistent. The anime had a full heal; if the Masters run should be easier, a "full heal" flag on the run service is a small addition.
- Every Master fights with **6 Pokémon**. [Entscheidung, later] An optional "Anime-Teamgröße" setting could let fights 1–4 use only the 3 quarterfinal Pokémon (the data keeps them as `quarterTeam`). The player still uses their whole team, so no pick-3 dialog is needed.

### 4.4 Presentation

- Background: the stadium scenes `arena-day` for fights 1–7, `arena-night` for the final against Rot. A dedicated stadium scene for `build-backgrounds.mjs` is optional.
- Music: `elite4_gen<N>` of the opponent's home generation (table above). This needs the generation per member, not per region, because the run mixes regions. For the final a special theme from the free-music engine can come later.
- VS intro shows rank and title ("Rang 1 · Delion, Monarch der Galar-Region"). Before the final a short extra line, for example "Der Champ der Masters 8 erwartet dich: Rot".
- Trainer artwork: the existing "Trainer-Darstellung" setting already covers these ids if artwork exists.

## 5. Power-ups (later phase)

Phase 1 has none: the anime power-ups are represented by strong sets and items only. A later phase could add **Mega Evolution only** (stat/type swap from `@pkmn/sim` Mega formes in Gen 6, one per side and battle, the NPC triggers it on its signature Pokémon: Glurak (Alain, X), Metagross, Guardevoir, Knakrack, Lucario (Rot)). That needs Mega sprites, an animation, an engine rule and a menu toggle, so it gets its own concept doc. Z-Moves and Dynamax stay out (Gen 7/8 mechanics).

## 6. Technical plan

Built on the run infrastructure of Top-Vier and Arenaleiter; no file over 1000 lines.

### 6.1 Models — `core/models/masters-eight/`
- `MasterMember extends RunMember` with `rank`, `gen` (music), optional `quarterTeam: RunMon[]` (3), optional per-mon `animeNote` ("im Anime: Rillaboom").
- `MASTERS_EIGHT: RunRegion<MasterMember>`: one region `masters` (`gen` unused for music, see 6.3), members in the order of 4.1. Split into small files (for example one per pair of trainers) and re-exported from `masters-eight.model.ts`.
- `masters-eight.model.spec.ts`: 8 members in the fixed order, Rot last, ranks 1–8 unique, every `quarterTeam` mon is in `team`, every species/move/item resolves, learnset legality (same check as the gym spec).

### 6.2 Service — `core/services/masters-eight-run.service.ts`
- `MastersEightRunService extends TrainerRunService<MasterMember>`, like `EliteFourRunService`: `route = '/masters-eight'`, `musicTheme = 'elite4'`, storage key `pbs.mastersEightRun`, `lookupRegion` returns the one region.
- Completion mark `pbs.mastersEight.won` (date of first win) for the start view. If other runs want the same, it moves into the base class.
- Spec as for the other run services: start, advance, loss, win after Rot, reload, broken data rejected.

### 6.3 Battle screen
- `battle-setup.service.ts`: add the service to `takeChallenge()` (next to Top-Vier and Arenaleiter). Opponent, sprite and name already come from `RunMember`.
- `runMusic()`: prefer a member's own `gen` over the region's (only Masters members have one).
- `pickBackground()`: stadium scene for this mode, night for the last member.
- `battle.page.ts`: `inRunBattle` / `continueRun()` already handle `TrainerRunService` runs.

### 6.4 Page
- Route `masters-eight` in `app.routes.ts` with `data: { challenge: 'masters' }`, using `EliteFourPage`.
- `EliteFourPage`: a third `ChallengeKind` `'masters'`: picks `MastersEightRunService`, has a single region, so the region picker is hidden; shows rank instead of the region label. The kind switch is growing (gyms / elite-four / masters), so move the per-kind differences (service, regions, texts, badge display) into a small `ChallengeKindConfig` object per kind instead of more ternaries.
- `team-select`: "Masters 8" button in the Herausforderungen submenu.
- i18n: `eliteFour.modes.masters.*` in `public/assets/i18n/de.json` / `en.json`.

### 6.5 Tests
- Unit: roster spec, run service spec, page kind config.
- E2E (Playwright): open Masters 8 from the submenu, start, see Alain as the first opponent and Rot as the last.

## 7. Phases

1. Roster data + spec (option A, Gen 6 stand-ins).
2. `MastersEightRunService` + route + page kind config + submenu button + i18n.
3. Battle hookup: music per member, stadium background, intro line, E2E.
4. Optional: anime team size (3 vs 3 for fights 1–4), full-heal flag, Mega Evolution, Gen 8 species (option B, only if the dex scope grows), a free-music final theme, coop run in multiplayer (the coop run already plays Top-Vier and Arenaleiter, so a third challenge kind there).

## 8. Open decisions

1. ~~Gen 8 Pokémon~~: decided, Gen 6 stand-ins (option A).
2. **Name in the menu:** "Masters 8", "Masters-Acht" or "Meister-Acht".
3. **Team size:** 6 vs 6 in every fight (recommended for phase 1) or the anime's 3 vs 3 for the first four.
4. **Movesets:** the sets in 3.3 are a proposal; a learnset check during authoring may swap single moves.
