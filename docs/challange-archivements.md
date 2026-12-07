# Technical concept: Challenge achievements ("Herausforderungs-Trophäen")

**Status:** concept (not implemented).

## Idea

Every challenge mode awards a **bronze, silver and gold trophy**. The three tiers are
cumulative: whoever earns gold automatically counts as having bronze and silver too.
Each tier's requirement is written down here so it is clear what a player has to do to
earn it — the requirement must be checkable by the code from data recorded during the run.

The achievements are **per challenge**, not per Pokémon team or per save slot: they are
bound to the device (localStorage), like the team list. A later multiplayer sync is out
of scope.

## 1. Which challenges participate

| Challenge | Route | Counted for achievements |
|---|---|---|
| -Top-Vier (Kalos Elite Four) | `/elite-four` | single-player run victory |
| -Arenaleiter-Herausforderung | `/gym-challenge` | single-player run victory |
| -Cups (each ruleset separately) | `/cups` | single-player victory per ruleset |
| -Turnier | `/tournamentPlaceholder` | single-player tournament victory |
| -Masters 8 | masters route | single-player run victory |

Not counted: debug battles, custom battles, multiplayer/coop runs (any mode where an
opponent is another human device), minigames. Reason: achievements must measure the
player alone against the authored or rolled challenge; coop results cannot be attributed
to one player.

## 2. General tier pattern

For linear run modes (TopWM Vier, Arenaleiter, Cips, Masters 8) the three tiers follow one
escalating pattern so the system stays explainable:

| Tier | Requirement | Meaning |
|---|---|---|
| **Bromze** | Win the run. | "You can beat it at all." |
| **Silber** | Win the run **without using any bag item** in any fight. | Forces planning teams/moves instead of leaning on heals. |
| **Gold** | Win the run **without a single Pokémon fainting** in any fight. | The flawless run; bag items are allowed again (in a flawless run there is nothing to heal). |

Escalation is monotonic: gold implies the run was won; the skill ceiling rises
win → resource discipline → perfection.

## 3. Concrete requirements per challenge

### 3.1 Top-Vier (`/elite-four`, challenge `elite-four`)

| Tier | Requirement |
|---|---|
| Bronze | Beat all four Top-Vier members and the champion **in one run** (only defeating the champion counts; a run that ends earlier awards nothing). |
| Silver | Bronze condition **+ no bag item used** in any of the five fights. |
| Gold | 💧Bronze condition **+ no Pokémon of the player's team faints** in any of the five fights. |

### ✅✅✅3.2 Arena-leiter-Herausforderung (`/gym-challenge`, challenge `gym`)

| Tier | Requirement |
|---|---|
| Bronze | Beat every arena trainer of the run in one continuous run (beat the last trainer). |
| Silver | Bronze condition **+ no  bag item used** in   any fight. |
| Gold | 🎯Bronze 
|
 condition]

