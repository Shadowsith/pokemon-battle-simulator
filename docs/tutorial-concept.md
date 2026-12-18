# Technical concept: Voiced menu tour with Leaf ("Tutorial")

**Status:** plan only, nothing implemented yet. The texts (German + English) are final drafts for the TTS recording; the voice files are delivered separately (section 5).

## Context
New players land on the start page and see up to 16 buttons at once. A short, skippable tour explains every menu entry: the trainer **Leaf** appears with a speech box, the entry she talks about is highlighted on the page (spotlight), and each line is read out by a voice clip. The tour runs on the start page only; it never opens another page, never starts a battle and changes no data except its own "seen" flag.

Leaf is already a selectable avatar (`leaf-gen3` in `TRAINER_AVATARS`, artwork `public/assets/trainers/artwork/leaf-gen3.webp`), so no new art is needed.

## Assumptions (to confirm)
1. **Scope phase 1 = the start page hub:** trainer badge, active team, every main menu button and every button of the "Herausforderungen" submenu. Deeper tours inside single pages (team builder, settings, battle screen) are later phases (section 8).
2. **Offered once, never forced:** after the intro (or on the first cold start when the intro is off) Leaf asks whether the player wants the tour. "Später" asks again on the next cold start, "Nein danke" never again. The tour can be restarted at any time from the settings.
3. **Voice is optional:** if a clip is missing or sound is muted, the text alone carries the tour. Nothing waits on audio.
4. **Leaf speaks in "du" (German) / informal English**, short lines of 1–3 sentences (about 5–12 seconds spoken).

---

## 1. Flow

1. **Offer** (`tut_offer`): a small Leaf dialog over the start page with three buttons "Ja, zeig's mir!" / "Später" / "Nein danke" (`Show me!` / `Later` / `No thanks`).
2. **Tour:** the steps of section 4 in order. Each step:
   - switches the hub to the right menu if needed (`main` / `challenges`, the `menu` signal of `StartPage`),
   - scrolls the anchor into view and draws the spotlight around it,
   - shows Leaf's line with a typewriter effect, timed to the clip's duration (fixed speed without a clip),
   - plays the voice clip of the line in the current UI language.
3. **Outro** (`tut_outro`), then the tour sets `tutorialSeen` and closes. The hub returns to the main menu.

**Controls** (touch, keyboard, gamepad via `FocusNavService` / `PadHandler`):

| Action | Touch | Keyboard | Gamepad |
|---|---|---|---|
| Next step | "Weiter" button or tap the speech box | Enter / Space / → | A / → |
| Previous step | "Zurück" button | ← / Backspace | B / ← |
| Replay line | speaker button | R | Y |
| Voice on / off | speaker long-press / toggle in the box | M | – |
| End tour | "Überspringen" | Esc | Start |

The tour does **not** auto-advance by default (the player reads at their own speed). A setting "Automatisch weiter" may come later.

While the tour runs, the highlighted button itself is **not clickable** (the overlay catches all pointer input), so a stray tap never leaves the page mid-tour.

## 2. Highlighting

- **Anchors:** every element the tour points at gets an attribute `data-tutorial="<anchor>"` in the template (e.g. `data-tutorial="main.cups"`). The tour finds elements only through these attributes, never through CSS classes or texts, so restyling the hub does not break it.
- **Spotlight:** a full-screen overlay dims the page (about 60 % black) with a rounded cut-out around the anchor's bounding box (+8 px padding), done with an SVG mask so the cut-out can animate from one anchor to the next (≈ 250 ms ease). A soft pulsing ring (colour = the "Farbe der Bedienelemente" setting) marks the cut-out.
- **Placement:** the speech box sits at the bottom of the screen; if the anchor is in the lower half, it moves to the top. Leaf's portrait sits on the side of the box away from the anchor. On wide screens the box stays max. 560 px wide.
- **Resize / scroll:** the cut-out follows the anchor on `resize`, on `ion-content` scroll and when the hub re-renders (a `ResizeObserver` on the anchor).
- **Disabled buttons** (no ready team) are highlighted like any other; the line explains what they do. One extra step (`tut_hint_no_team`) explains why they are grey.
- **Hidden buttons:** "Mehrspieler" and "Online" only exist when `SessionService.localAvailable()` / `onlineAvailable()` are true. Their steps carry a condition and are skipped when the button is not on the page. Generally: a step whose anchor is not found after the menu switch is skipped silently (logged in dev builds).
- **Reduced motion:** with `prefers-reduced-motion` the cut-out jumps instead of animating and the ring does not pulse.
- **Sprite rule:** Leaf's portrait never mirrors or rotates; it may fade, slide in (translate) and bob slightly while she speaks.

## 3. Architecture

Following the project's split (pure logic in `core/`, UI in `shared/` / `pages/`):

- `core/tutorial/` (Angular-free)
  - `tutorial-step.ts`: `TutorialStep { id: string; anchor?: string; menu?: 'main' | 'challenges'; when?: TutorialCondition }`. `id` is the line id (section 5) and the i18n key.
  - `tutorial-script.ts`: `class TutorialScript` holds the ordered steps of one tour and filters them by conditions (`localMultiplayer`, `online`, `teamNotReady`). The start page tour is one constant `HUB_TOUR`; later tours (section 8) are further constants.
  - `tutorial-runner.ts`: `class TutorialRunner` = state machine (`offer → running(step) → done | skipped`), `next()`, `back()`, `skip()`; emits the current step. Unit-tested without a DOM.
- `core/services/tutorial.service.ts`: persists `pbs.tutorial.seen` (`'done' | 'skipped' | 'later'` + script version), decides whether to offer the tour, starts / restarts it. A **script version** number lets a later release re-offer the tour once when new menu entries were added ("Neu seit deinem letzten Besuch").
- `shared/tutorial/tutorial-overlay.component.*`: spotlight, speech box, Leaf portrait (`appTrainerImage` with id `leaf-gen3`, so the "Trainer-Darstellung" setting picks sprite or artwork), controls. Pushes a `PadHandler` while open.
- `pages/start/`: `data-tutorial` anchors in `start.page.html`, the overlay in the template, and a small `TutorialHost` interface (`setMenu(menu)`) that `StartPage` implements so the runner can switch menus.
- **Audio:** `AudioService.playVoice(lineId): HTMLAudioElement | null` and `stopVoice()`. Resolves the file by the current UI language (section 5), no-op when the file is missing (same pattern as the move sounds). While a voice clip plays, running music is ducked to 30 % of its volume.
- **Settings:** a new section "Tutorial" in the settings page with a button "Tour mit Leaf starten" (navigates to `/start` and starts the tour) and a slider "Sprachausgabe" (`voiceVolume`, 0–100 %, default 100 %, separate from effects and music).
- **i18n:** the texts of section 6 go into `de.json` / `en.json` under `tutorial.lines.<id>` (without the `tut_` prefix), the button labels under `tutorial.ui.*`.
- **Intro:** the offer appears only after the intro overlay has closed (`app.ts` already knows when it ends).

## 4. Steps of the start page tour

Order = playback order. "Anchor" is the `data-tutorial` value to add to the template.

| # | Line id | Anchor | Menu | Condition |
|---|---|---|---|---|
| 0 | `tut_offer` | – (dialog) | main | first start / restart |
| 1 | `tut_welcome` | – (centre) | main | |
| 2 | `tut_controls` | – (speech box) | main | |
| 3 | `tut_trainer_badge` | `header.trainer` | main | |
| 4 | `tut_active_team` | `header.team` | main | |
| 5 | `tut_main_random_battle` | `main.randomBattle` | main | |
| 6 | `tut_main_custom_battle` | `main.customBattle` | main | |
| 7 | `tut_main_challenges` | `main.challenges` | main | |
| 8 | `tut_ch_cups` | `challenges.cups` | challenges | |
| 9 | `tut_ch_tournament` | `challenges.tournament` | challenges | |
| 10 | `tut_ch_gyms` | `challenges.gyms` | challenges | |
| 11 | `tut_ch_elite_four` | `challenges.eliteFour` | challenges | |
| 12 | `tut_ch_masters_eight` | `challenges.mastersEight` | challenges | |
| 13 | `tut_ch_back` | `challenges.back` | challenges | |
| 14 | `tut_main_simulator` | `main.simulator` | main | |
| 15 | `tut_main_minigames` | `main.minigames` | main | |
| 16 | `tut_main_multiplayer` | `main.multiplayer` | main | `localAvailable()` |
| 17 | `tut_main_online` | `main.online` | main | `onlineAvailable()` |
| 18 | `tut_main_team_builder` | `main.teamBuilder` | main | |
| 19 | `tut_main_stats` | `main.stats` | main | |
| 20 | `tut_main_debug_battle` | `main.debugBattle` | main | |
| 21 | `tut_main_settings` | `main.settings` | main | |
| 22 | `tut_hint_no_team` | `header.team` | main | active team not ready |
| 23 | `tut_outro` | – (centre) | main | |

The menu entries were taken from `src/app/pages/start/start.page.html` (state of this plan). **Rule for later:** a new button on the start page needs a new step, line id, both texts and both voice clips, and a bump of the script version.

## 5. Voice files (delivered by Philip)

**Location:**

```
public/assets/sounds/voice/tutorial/de/<lineId>.mp3
public/assets/sounds/voice/tutorial/en/<lineId>.mp3
```

e.g. `public/assets/sounds/voice/tutorial/de/tut_ch_cups.mp3`.

- **File name = line id** from the tables (lower case, `tut_` prefix, `snake_case`, no numbers). The playback order lives in the script (section 4), not in the file name, so adding or moving a step never renames files.
- **One file per line and language.** A text change that changes the meaning gets a new id suffix `_v2` (`tut_main_online_v2`), so an old clip never plays under a new text; the old file is deleted with that change.
- **Format:** MP3, mono, 44.1 kHz, 96–128 kbit/s CBR; loudness normalized to about −16 LUFS (true peak ≤ −1 dBTP); silence at start and end trimmed to ≤ 150 ms. The clip must contain exactly the on-screen text of section 6.
- **Same voice for all lines** of a language (one consistent Leaf voice; young, friendly, lively, not childish).
- **Missing files** are fine: the line shows text only. A language without its own folder plays nothing (no fallback to the other language, so a German clip never plays under English text).
- **Check:** a small script `scripts/check-tutorial-voice.mjs` (part of the implementation) lists missing and orphaned clips per language against `HUB_TOUR` and the i18n keys.

**Pronunciation notes for TTS** (if the TTS tool needs phonetic hints; the on-screen text stays as written):

| Text | Spoken (DE) | Spoken (EN) |
|---|---|---|
| Pkmn-Clash | „Pokémon Clash“ | "Pokémon Clash" |
| Pokémon | „Pokemon“ (é as e) | "Poh-keh-mon" |
| Cups | „Kaps“ | "Cups" |
| Top-Vier | „Top Vier“ | – |
| Masters 8 | „Masters Acht“ | "Masters Eight" |
| KO | „K.O.“ (Ka-O) | "K.O." |
| NPC | „N-P-C“ (englisch gesprochen) | "N-P-C" |
| Leaf | „Lief“ | "Leaf" |

## 6. Texts

Each block: line id, then German and English. In the app the text comes from i18n (`tutorial.lines.*`); these drafts are the source for both i18n and the recording. Button labels inside quotes must match the current labels in `de.json` / `en.json` (`teamSelect.*`).

### Offer and welcome

**`tut_offer`**
- DE: Hey, bist du neu hier? Ich bin Leaf. Soll ich dir kurz zeigen, was du hier alles machen kannst?
- EN: Hey, are you new here? I'm Leaf. Want me to show you around real quick?

**`tut_welcome`**
- DE: Super! Willkommen bei Pkmn-Clash! Hier kämpfst du mit deinem eigenen Team gegen Trainer aus allen Regionen – allein, mit Freunden oder online.
- EN: Great! Welcome to Pkmn-Clash! Here you battle trainers from every region with your own team – on your own, with friends or online.

**`tut_controls`**
- DE: Mit „Weiter“ geht's zum nächsten Punkt, mit „Zurück“ noch mal einen zurück. Und wenn du genug hast, tippst du einfach auf „Überspringen“.
- EN: Tap "Next" to move on, or "Back" to go back one step. And if you've seen enough, just tap "Skip".

### Header

**`tut_trainer_badge`**
- DE: Das bist du! Tippe auf dein Trainer-Bild, wenn du einen anderen Avatar möchtest. Das geht in den Einstellungen.
- EN: That's you! Tap your trainer picture whenever you want a different avatar. You can change it in the settings.

**`tut_active_team`**
- DE: Hier siehst du dein aktives Team. Mit diesen Pokémon trittst du in Kämpfen und Herausforderungen an. Zum Start hast du schon ein Zufallsteam bekommen.
- EN: This is your active team. These are the Pokémon you take into battles and challenges. To get you started, you already got a random team.

### Main menu (part 1)

**`tut_main_random_battle`**
- DE: „Zufälligen Kampf starten“ schickt dich sofort in einen Kampf gegen einen Trainer mit zufälligem Team. Perfekt für eine schnelle Runde zwischendurch!
- EN: "Start random battle" throws you straight into a battle against a trainer with a random team. Perfect for a quick round!

**`tut_main_custom_battle`**
- DE: Beim „Benutzerdefinierten Kampf“ legst du alles selbst fest: Gegner-Team, Einzel- oder Doppelkampf und Hintergrund. Deine Einstellungen kannst du speichern und später wieder spielen.
- EN: In a "Custom battle" you decide everything yourself: the opposing team, singles or doubles, and the background. You can save your setup and play it again later.

**`tut_main_challenges`**
- DE: Unter „Herausforderungen“ warten die großen Aufgaben. Schauen wir mal rein!
- EN: The big tasks are waiting under "Challenges". Let's take a look inside!

### Challenges submenu

**`tut_ch_cups`**
- DE: In den Cups trittst du nacheinander gegen mehrere Trainer an, deren Teams nach festen Regeln gewürfelt werden – zum Beispiel nur ein Typ, nur Legendäre oder nur Pokémon aus einer Region.
- EN: In the Cups you face several trainers in a row, and their teams are rolled by fixed rules – for example a single type, legendaries only, or Pokémon from one region only.

**`tut_ch_tournament`**
- DE: Im Turnier kämpfst du dich im K.-o.-System durch einen Turnierbaum mit 4, 8 oder 16 Trainern. Nach jeder Runde wird dein Team voll geheilt.
- EN: In the Tournament you fight your way through a knockout bracket of 4, 8 or 16 trainers. Your team is fully healed after every round.

**`tut_ch_gyms`**
- DE: Bei der Arenaleiter-Herausforderung forderst du alle Arenaleiter einer Region nacheinander heraus. Aber Vorsicht: KP und Statusprobleme bleiben zwischen den Kämpfen erhalten!
- EN: In the Gym leader challenge you take on every gym leader of a region, one after another. But careful: HP and status conditions carry over between battles!

**`tut_ch_elite_four`**
- DE: Bei der Top-Vier-Herausforderung triffst du auf die vier stärksten Trainer einer Region, direkt hintereinander. Eine Niederlage, und der Lauf ist vorbei!
- EN: In the Elite Four challenge you face the four strongest trainers of a region, back to back. One defeat, and the run is over!

**`tut_ch_masters_eight`**
- DE: Und die Masters-8-Herausforderung ist das Härteste, was es hier gibt: die acht stärksten Trainer der Welt, einer nach dem anderen. Und ganz am Ende wartet Rot.
- EN: And the Masters 8 challenge is the toughest thing around: the eight strongest trainers in the world, one after another. And at the very end, Red is waiting.

**`tut_ch_back`**
- DE: Mit „Zurück“ kommst du wieder ins Hauptmenü. Weiter geht's!
- EN: "Back" takes you to the main menu again. Let's keep going!

### Main menu (part 2)

**`tut_main_simulator`**
- DE: Im Simulator lässt du dein Team bis zu zehntausend Mal automatisch kämpfen – gegen ein Team, einen Kampf oder eine ganze Herausforderung. Danach zeigt dir ein Bericht, wie gut es wirklich ist.
- EN: In the Simulator your team battles automatically up to ten thousand times – against a team, a custom battle or a whole challenge. A report then shows you how good it really is.

**`tut_main_minigames`**
- DE: Lust auf was anderes? In den Minispielen trittst du mit einem Pokémon gegen drei Gegner an, zum Beispiel beim Steinschlag oder im Dynamo. Dafür brauchst du nicht mal ein Team!
- EN: In the mood for something different? In the Minigames you compete with one Pokémon against three rivals, for example in Rockfall or Dynamo. You don't even need a team for that!

**`tut_main_multiplayer`**
- DE: Über „Mehrspieler“ spielst du mit Freunden im selben WLAN – ganz ohne Internet. Kämpft gegeneinander, zu zweit gegen zwei, gemeinsam gegen die Arenaleiter oder veranstaltet ein Turnier.
- EN: With "Multiplayer" you play with friends on the same Wi-Fi – no internet needed. Battle each other, two against two, team up against the gym leaders, or hold a tournament.

**`tut_main_online`**
- DE: Unter „Online“ findest du Gegner aus aller Welt. Erstelle einen Raum für deine Freunde oder lass dir einen zufälligen Gegner suchen. Mit einem Konto behältst du deinen Namen auch auf anderen Geräten.
- EN: Under "Online" you'll find opponents from all over the world. Open a room for your friends or let the game find you a random opponent. With an account, you keep your name on other devices, too.

**`tut_main_team_builder`**
- DE: Im Team-Builder stellst du deine Teams zusammen: Pokémon, Attacken, Items, Wesen und Fähigkeiten. Du kannst Teams auch als Datei exportieren und mit anderen teilen.
- EN: In the Team builder you put your teams together: Pokémon, moves, items, natures and abilities. You can also export teams as a file and share them with others.

**`tut_main_stats`**
- DE: In den Statistiken siehst du deine Bilanz: Siege und Niederlagen, deine fleißigsten Pokémon, die meisten Treffer und deine geschafften Herausforderungen.
- EN: The Statistics show your record: wins and losses, your hardest-working Pokémon, the most hits and the challenges you've beaten.

**`tut_main_debug_battle`**
- DE: Der Debug-Kampf ist eher was für Tüftler: Hier kannst du Kämpfe frei einstellen und einzelne Attacken und Effekte ausprobieren.
- EN: The Debug battle is more for tinkerers: here you can set up battles freely and try out single moves and effects.

**`tut_main_settings`**
- DE: In den Einstellungen passt du alles an: Sprache, Hell oder Dunkel, Farben, Lautstärke, Musik, deinen Avatar und deinen Online-Namen. Dort kannst du auch diese Tour noch mal starten.
- EN: In the Settings you can adjust everything: language, light or dark mode, colours, volume, music, your avatar and your online name. You can also start this tour again there.

### Conditional hint and outro

**`tut_hint_no_team`**
- DE: Ein paar Knöpfe sind gerade noch grau. Dafür braucht dein aktives Team Pokémon mit Attacken. Schau am besten zuerst im Team-Builder vorbei!
- EN: A few buttons are still grey right now. For those, your active team needs Pokémon with moves. Best stop by the Team builder first!

**`tut_outro`**
- DE: Das war's auch schon! Jetzt bist du dran. Viel Spaß – und möge dein Team stark sein!
- EN: That's it! Now it's your turn. Have fun – and may your team be strong!

### UI labels (not voiced)

| Key | DE | EN |
|---|---|---|
| `tutorial.ui.yes` | Ja, zeig's mir! | Show me! |
| `tutorial.ui.later` | Später | Later |
| `tutorial.ui.never` | Nein danke | No thanks |
| `tutorial.ui.next` | Weiter | Next |
| `tutorial.ui.back` | Zurück | Back |
| `tutorial.ui.skip` | Überspringen | Skip |
| `tutorial.ui.finish` | Los geht's! | Let's go! |
| `tutorial.ui.replay` | Noch mal anhören | Replay |
| `tutorial.ui.voice` | Sprachausgabe | Voice |
| `settings.tutorial` | Tutorial | Tutorial |
| `settings.tutorialStart` | Tour mit Leaf starten | Start tour with Leaf |
| `settings.voiceVolume` | Sprachausgabe | Voice volume |

**Open wording check:** the English names of the minigames ("Rockfall" for Steinschlag, "Dynamo") must match `minigames.*` in `en.json` when the texts move to i18n; if a name differs there, the English line and its clip use the i18n name.

## 7. Tests

- `TutorialRunner` / `TutorialScript` specs: order, back / next at the ends, skip, condition filtering (no multiplayer, no online, team ready / not ready).
- `TutorialService` spec: offer logic (`later` re-offers, `skipped` / `done` do not, script version bump re-offers once).
- Overlay component spec: anchor lookup, skipped step on missing anchor, pad handler pushed / popped.
- i18n check: every step id has a key in `de.json` and `en.json`.
- Playwright E2E (`e2e/`): fresh profile → offer appears after the intro → tour reaches the outro with only "Weiter" presses, the submenu opens and closes during the tour, and the tour does not come back after a reload.
- `scripts/check-tutorial-voice.mjs` report (section 5) in the PR that adds the clips.

## 8. Later phases (not part of phase 1)

- **Page tours:** the same overlay and runner for the team builder (slots, species search, moves, item, nature, ability, import / export), the settings sections, the battle screen (move menu, switch, bag, log badge) and the multiplayer lobby. Each page tour starts the first time the page is opened (own "seen" flag) and from a "?" button in the page header. Line ids get the page as prefix (`tut_teams_*`, `tut_battle_*`, …), voice files go to the same folders.
- **"Neu seit deinem letzten Besuch":** after a script version bump only the new steps are played.
- **Auto-advance** option and subtitles-only mode.

## 9. Implementation order

1. `core/tutorial/` (step, script, runner) + specs.
2. `TutorialService`, setting `voiceVolume`, `AudioService.playVoice` / `stopVoice` with music ducking.
3. `tutorial-overlay` component (spotlight, speech box, controls, pad handler).
4. Anchors in `start.page.html`, `TutorialHost` in `StartPage`, offer after the intro.
5. i18n texts (`tutorial.lines.*`, `tutorial.ui.*`, settings keys), settings section "Tutorial".
6. `scripts/check-tutorial-voice.mjs`, E2E test, then add the delivered clips.
