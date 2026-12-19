# Battle logic check

The project promises **real battles**: Gen 8 battle rules (like PokeMMO) on the Gen 6 dex, with correct damage, correct turn order, items that do what they do in the games, and a doubles format that holds up when a player brings a real competitive strategy. The engine in `core/battle/engine/` is custom: `@pkmn/sim` only supplies data. Nothing outside our own tests stops a rule from being wrong. A battle simulator whose rules fail as soon as someone plays seriously has missed its goal, however good its animations are.

This document says how the battle logic is checked thoroughly:

1. **Why**: what is at stake.
2. **Ground truth**: which rules count as correct, and a generation map (which rule follows Gen 8, which still Gen 5–7).
3. **Test levels**: unit tests, scenario tests, automated test battles, a reference comparison, and multiplayer replay.
4. **Tactics catalogue**: researched, especially complex battle tactics from competitive singles and doubles play. Each one lists the mechanics involved, its current state in the engine, and the tests that verify it.
5. **Gaps and decisions**: what the engine survey turned up.
6. **Order of work and definition of done.**

Engine state as surveyed on 2026-12-05 (resolver, `item-effects`, `damage-calc`, `status`, existing specs).

---

## 1. Why the battle logic needs thorough testing

- **Custom engine, no safety net.** Showdown's engine has millions of battles behind it; ours has a few dozen specs. Every mechanic is written by hand, so every mechanic can be wrong without anyone noticing.
- **Complex tactics are where errors show.** A simple Tackle exchange works almost always. Errors appear where several mechanics overlap: Baton Pass passes a Substitute and +6 Attack into a Focus Sash holder while the partner uses Follow Me. These are exactly the situations ambitious players set up on purpose.
- **Multiplayer turns errors into desyncs.** The host runs the engine and the guest replays events. A nondeterministic rule (a `Math.random` call, iteration order over a `Map`, a time dependency) breaks PvP, coop and tournaments, not just one battle.
- **The NPC AI relies on the rules.** `npc-ai` predicts damage and effects. If the rules are wrong, the AI plays badly, and Elite Four, gym and cup runs lose their challenge.
- **Regressions are cheap to cause.** The resolver is split across inheritance layers (`resolver-base` → `special-moves` → `support-moves` → `move-resolver`). A change in the base layer affects every move. Only a broad test net makes refactoring safe.

## 2. Ground truth

| Topic | Rule |
| --- | --- |
| Battle rules | **Gen 8** mechanics and values (since commit `a235983` "move to Gen 8 combat logic like PokeMMO"), unless this document records a deliberate deviation |
| Data | **Gen 6 dex**: species 1–721, types incl. Fairy, moves (`MOVE_LIBRARY`), Gen 6+ item values. Moves that Gen 8 removed (Pursuit, Hidden Power, Return …) still exist and follow their last known rules |
| Level | Always 100; stats from base stats + nature (`docs/pokemon-nature.md`) |
| Abilities | **Modelled** (Gen 8 rules): 174 of the 186 abilities a Gen 1–6 species can run work in battle, the rest are left out on purpose with a reason (`docs/abilities.md`, guarded by `abilities/ability-coverage.spec.ts`). The older scenario tests (S1–S16) give their Pokémon an explicit, non-interfering ability where the slot-1 default would change the outcome |
| Reference implementation | `@pkmn/sim` in Gen 8 mode (already a dependency), with every Pokémon set to the ability `No Ability` (the ability damage cases in `abilities/ability-damage.reference.spec.ts` use real abilities); check whether Gen 6 moves that Gen 8 removed are allowed in a custom format (`+Past`), otherwise compare those moves against the Gen 7 mod |
| Written references | Bulbapedia (damage, move and item pages, "Generation VIII" sections), Smogon research threads on mechanics |

Rule: **if Bulbapedia and `@pkmn/sim` disagree, write down the case and decide it explicitly.** Never set a test's expected value by looking at what our engine currently does.

### 2.1 Generation map: which rule follows which generation

Engine survey 2026-12-05. Most rules are the same from Gen 6 to Gen 8, so they are Gen 8-conform without anyone having to choose. The tables below separate what really differs.

**A. Gen 8 (rules Gen 7 / 8 changed, the engine follows the new value)**

| Mechanic | Engine | Older value | Where |
| --- | --- | --- | --- |
| Paralysis Speed | ×0.5 | ×0.25 up to Gen 6 | `damage-calc.service.ts` `effectiveSpeed` |
| Burn damage | 1/16 max HP | 1/8 up to Gen 6 | `status.service.ts` |
| Confusion self-hit chance | 33 % | 50 % up to Gen 6 | `status.service.ts` `resolvePreMove` |
| King's Shield on contact | −1 Attack | −2 up to Gen 7 | `resolver-base.ts` `blockedByProtection` |

**B. Gen 5–7 or older (rules Gen 7 / 8 changed, the engine still follows the old value)**

| Mechanic | Engine (generation) | Gen 8 | Where |
| --- | --- | --- | --- |
| Turn order | sorted once at the start of the turn (Gen 5–7) | re-sorted by current Speed after every action | `battle-engine.ts` `executeTurn` → `orderActions` |
| Destiny Bond twice in a row | works (up to Gen 6) | fails if used in the previous turn (Gen 7+) | `special-moves.ts` `performDestinyBond` |
| X items (bag) | +1 stage (up to Gen 6) | +2 stages (Gen 7+) | `bag-item.model.ts` |
| Move values (power, accuracy, priority, PP) | mixed: `damage-calc`, `encore`, `substitute`, `future-sight` read the default `Dex` (newest generation); `status`, `battle-format`, `item-effects` read `Dex.forGen(6)` | one source with Gen 8 values | see section 5.2 |

**C. The same from Gen 6 to Gen 8 (Gen 8-conform, data from the Gen 6 dex)**

| Mechanic | Rule | Since |
| --- | --- | --- |
| Type chart | Fairy type, Steel no longer resists Ghost / Dark | Gen 6 |
| Status immunities | Electric can't be paralysed, Fire can't be burned, Ice can't be frozen, Poison / Steel can't be poisoned | Gen 6 (Electric) |
| Sleep | 1–3 turns, counter kept on switching out; Rest 2 turns | Gen 5 |
| Confusion length | 1–4 turns | all |
| Full paralysis | 25 % | all |
| Freeze | 20 % thaw per turn | Gen 2 |
| Toxic | n/16, counter resets on switching out | Gen 3 |
| Protect chain | success 1/3ⁿ after n successes in a row | Gen 6 |
| Substitute | costs ¼, sound moves go through | Gen 6 (sound) |
| Spread moves | ×0.75 | Gen 5 |
| Follow Me / Rage Powder | +2 priority; Rage Powder doesn't affect Grass types | Gen 6 |
| Encore | 3 turns | Gen 5 |
| Future Sight / Doom Desire | damage computed when it lands | Gen 5 |
| Crash damage (Jump Kick & co.) | ½ of the user's max HP | Gen 5 |
| Struggle | recoil ¼ of max HP | Gen 4 |
| Gems | ×1.3 | Gen 6 |
| Items in general | Life Orb, Choice items, Leftovers, Focus Sash, Assault Vest, Eviolite, Air Balloon, Rocky Helmet, berries … with Gen 6+ values | Gen 6 |

**D. Not modelled (no generation applies yet)**

- **Important for a real battle feel (decided 2026-12-05):** weather, terrains, entry hazards, screens, Trick Room, Tailwind, flinch / Fake Out, Taunt, pivoting (U-turn, Volt Switch). These come next, in the order of section 6. **Critical hits are implemented (Gen 8: ×1.5, ratio 1/24 · 1/8 · ½ · always, Focus Energy +2 stages, Scope Lens / Razor Claw +1, high-crit moves ratio 2, always-crit moves, crits ignore the attacker's negative and the defender's positive stages; burn still applies).**
- **Much later:** Mega Evolution.
- **Out of scope:** Z-Moves and Dynamax (Gen 7 / 8 gimmicks). Abilities are covered separately (`docs/abilities.md`).

When one of these gets built, it follows Gen 8 unless this map records a deviation.

## 3. Test levels

### L1 – Rule unit tests (pure functions)

Deterministic, fast, exact numbers. Targets: `DamageCalcService`, `StatusService`, `StatChangeService`, `item-effects`, `battle-format` (targeting, turn order), `substitute`.

- Damage: for each case, check **all 16 damage rolls** (85–100 %) against the reference, not just one value.
- Modifier order and rounding: Gen 5+ rounds in several places (`pokeRound` on base power, attack, defence and final damage). A product of the right factors in the wrong order is off by 1 HP, and 1 HP decides KOs.
- Edge values: 1 HP left, exactly ½ or ¼ max HP (Belly Drum, Substitute, Sitrus, Focus Sash), stages at ±6, 0 PP.

### L2 – Scenario tests (scripted battles)

A real `BattleEngine` with a `HeadlessPresenter` and scripted sides (`ScriptedPlayer` in `battle-engine.spec.ts` is the start). New test helpers needed:

- **`ScenarioBuilder`**: teams with exact species, moves, item, nature, current HP, boosts and status; singles or doubles; who acts in which slot.
- **`ScriptedRng`**: an `Rng` that hands out preset values in order (accuracy roll, damage roll, secondary effect, speed tie, sleep length, confusion self-hit, critical hit once that exists). It fails the test loudly if the engine asks for more or fewer values than scripted. That also catches a forgotten or extra RNG call, which would desync multiplayer.
- **Assertions on state and log**: HP, boosts, status, item consumed, choice lock, substitute HP, turn order (from the log lines, which are i18n keys + params and easy to compare).

Each tactic in section 4 becomes at least one L2 scenario.

### L3 – Automated test battles (fuzzing with invariants)

AI vs AI over many seeds (`NpcController` on both sides, random NPC teams from `npc-team`, singles and doubles). Karma covers a small number per CI run (e.g. 50 seeds); a Node runner in `scripts/` covers large numbers (10 000+ seeds) and prints the seed of every failure, so the battle can be replayed exactly.

Invariants checked after **every event**:

- No exception, no hanging promise; a battle ends within a turn limit (e.g. 300) or with a defined result.
- `0 ≤ currentHp ≤ maxHp`; fainted Pokémon never act, are never targeted and never come back.
- Boosts are always within −6…+6; PP never below 0 (on sides that track PP).
- Each living active Pokémon acts at most once per turn (exceptions such as charge turns or recharge are explicit).
- A side never has more active Pokémon than slots; in coop, only the owner's Pokémon enter a position (`BattleState.owners`).
- Substitute HP > 0 only while the doll is up; choice locks only on Choice item holders; an Encore only on a Pokémon that has a last move.
- **Determinism**: the same seed gives the same log line by line (already started in `battle-engine.spec.ts`; extend to doubles and random teams).
- **Statistical checks** over many battles: speed ties about 50/50, accuracy rates within a tolerance band (e.g. a 70 % move hits 70 % ± 2 % over 10 000 tries), secondary effect rates, Protect chains.

### L4 – Comparison against the reference (`@pkmn/sim` Gen 8)

The strongest check: the same scenario runs in both engines.

- Setup: a custom Gen 8 format in `@pkmn/sim` with Team Preview turned off, level 100, the same natures, EVs and IVs set so that the reference's stats equal ours (check the stat lines first), ability `No Ability` for everyone.
- Exact comparison is impossible because the RNGs differ. So compare **sets of outcomes**: our damage must be in the set of damages the reference can produce for that hit; turn order must match whenever it doesn't depend on a speed tie; residual damage, healing, item use, stage changes and status must match exactly.
- Start with damage (L1 against `@pkmn/sim`'s damage over all rolls), then whole scripted turns (L2 scenarios replayed in the reference).
- Every difference is either a bug, a known gap (section 5) or a documented deviation; nothing else.

### L5 – Multiplayer replay

For a sample of L3 battles: the host battle through `BroadcastPresenter`, the guest through `EventPlayer`, mirrored by `perspective`. Assertion: the guest's final view is identical to the host's (mirrored), and so is the log. Covers singles, doubles, coop (`SplitController`) and forced disconnects (AI takes over).

---

## 4. Tactics catalogue

Status legend: ✅ the engine supports the mechanics (tests still to be extended), 🟡 partly supported, ❌ missing in the engine (implement first, then test).

Each tactic lists **mechanics involved** and **test cases**. Test cases describe the expected Gen 8 behaviour. Where a detail is marked "reference", the expected value is taken from `@pkmn/sim` Gen 8 (L4), not from memory. Where the engine currently behaves differently, the case says so and points to section 5.

### Singles

#### S1 – Setup sweeper: boost, then sweep (Swords Dance / Dragon Dance / Nasty Plot + Life Orb) ✅🟡

The classic plan: use a free turn to boost and then KO the whole team. It relies on stage multipliers, Life Orb, priority and correct KO handling.

- Stage multipliers: +1 … +6 = 3/2 … 8/2, −1 … −6 = 2/3 … 2/8, applied to the stat before rounding as in the reference; Dragon Dance raises Attack **and** Speed at once.
- At +6 a further boost fails with a message; at +5, Swords Dance (+2) only raises by one.
- Life Orb: ×1.3 damage (reference: exact factor 5324/4096) and 1/10 max HP recoil **only** after a damaging hit, not after a status move, not after a miss, not when the target is immune.
- A Life Orb holder that KOs the last foe and dies to recoil itself: the result must be defined (reference).
- Speed after Dragon Dance: in Gen 8 it already counts for Pokémon that haven't moved yet **this** turn (dynamic turn order, see D7; the engine doesn't do this yet, section 5).
- White Herb resets lowered stages after Shell Smash and is consumed (✅ White Herb exists).

#### S2 – Belly Drum + Sitrus Berry ✅

Belly Drum costs half the HP and raises Attack to +6. The Sitrus Berry triggers right away and brings the user back to 75 %.

- Costs `floor(maxHp / 2)`; fails if HP ≤ half or Attack is already +6 (✅ spec exists).
- At an odd max HP the remaining HP must match the reference exactly (rounding).
- Sitrus (¼ max HP) triggers **immediately** after Belly Drum, not at the end of the turn.
- From exactly +5 Attack: Belly Drum still sets +6 and costs HP.

#### S3 – Baton Pass chain (Substitute → boost → Baton Pass) ✅🟡

A banned tactic in competitive play because it is so strong: one Pokémon sets up a Substitute and boosts and passes both to a teammate.

- Passed: all stages, Substitute with its **remaining** HP (✅ spec exists), confusion, Focus Energy, Leech Seed, Ingrain, Aqua Ring, Curse, Perish Song counter (as far as these exist, reference).
- Not passed: major status, choice lock, Encore, Taunt, type changes.
- The receiver keeps the Substitute: a status move against it fails, sound moves go through (Gen 6+).
- Whirlwind / Roar / Dragon Tail against the receiver: stages and Substitute are gone (✅ for Whirlwind; extend to Roar and Dragon Tail).
- A chain over three Pokémon (A → B → C): stages accumulate correctly, capped at ±6.
- Baton Pass without a reserve fails (✅ spec exists).

#### S4 – Substitute walls: Substitute + status / Substitute + draining ✅🟡

- Costs `floor(maxHp / 4)`, needs more HP than that (✅).
- The doll absorbs damage up to its HP; overflow is lost, not passed through (✅).
- Status moves, stat drops and secondary effects of attacks do not reach the Pokémon behind the doll.
- Sound moves go through (✅ spec exists).
- Draining moves, Life Orb recoil, Rocky Helmet and berries when only the doll is hit: reference for each one.
- Multi-hit moves: when the doll breaks, the remaining hits hit the Pokémon (reference; check whether multi-hit moves are implemented at all, see section 5).

#### S5 – Choice item lock and predicting the switch ✅

Choice Band / Specs / Scarf give ×1.5 but lock the holder into its first move.

- The lock begins with the first move used, ends when the holder switches out (✅ spec exists); a Baton Pass receiver is never locked.
- Locked into a move with 0 PP: only Struggle is left (recoil ¼ max HP, typeless; reference).
- Encore on a choice-locked Pokémon: both restrictions point at the same move; with different moves (via Baton Pass setup), reference.
- Choice Scarf ×1.5 Speed changes turn order (✅); combined with paralysis (Gen 8: ×0.5), check the rounding.
- The NPC AI must not "choose" a move it cannot use because of the lock (L3 invariant).

#### S6 – Encore traps ✅

Encore forces the foe to repeat its last move for 3 turns (Gen 5+), best against a Pokémon that just used a setup or status move.

- Needs a last move that can be encored (✅); fails on a Pokémon already under Encore (✅).
- Duration 3 turns; ends early when the move runs out of PP.
- An encored Pokémon that is faster than the Encore user: in the turn of the Encore it has already moved; the forced repetition starts the next turn.
- Switching out ends the Encore.
- A command for another move under Encore is corrected (validated commands, `controller`).

#### S7 – Destiny Bond, Pain Split, Curse: "trading" ✅

- Destiny Bond: if the user faints from a foe's direct attack before its next move, the attacker faints too (✅). In Gen 7+ Destiny Bond **fails** when the user used it in its previous turn; the engine still allows it every turn (Gen 6 behaviour, section 5).
- Fainting from residual damage, recoil or confusion does not trigger Destiny Bond.
- When both sides would faint at once: the result (win/loss/draw) must match the reference.
- Pain Split: sum shared evenly, rounded down, capped at each side's max HP (✅).
- Curse: Ghost type pays ½ and puts ¼ residual damage per turn on the target; others get +1 Atk/+1 Def/−1 Spe (✅).

#### S8 – Focus Sash and its counters ✅🟡

- Survives a hit that would KO only from **full** HP, with 1 HP left, and is consumed (✅).
- Multi-hit moves: the Sash saves only the first hit; the second hit KOs (reference; depends on multi-hit support).
- After the Sash, residual damage (burn, poison, Curse, Leftovers of the foe … ) can KO the holder normally.
- Breaking the Sash with a prior chip: Life Orb recoil, Rocky Helmet, Stealth Rock (once it exists).

#### S9 – Two-turn and semi-invulnerable moves (Phantom Force, Shadow Force, Dive, Bounce, Sky Drop, Hyper Beam) ✅🟡

- Charge turn: in the semi-invulnerable phase almost every move misses (exceptions per move, reference: e.g. Surf hits Dive with double power).
- Phantom / Shadow Force go through Protect and lift it for the rest of the turn (reference).
- Hyper Beam & co.: the recharge turn follows even after a miss (✅ comment in the resolver), not after the user faints.
- Sky Drop in doubles: the target is carried away and can't act; if the user faints, the target is released.

#### S10 – Future Sight / Doom Desire ✅

- Lands at the end of the turn two turns later, on the **position**, not on the Pokémon: a replacement takes the hit.
- Damage is computed when it lands (Gen 5+), with the user's stats if it is still around (reference for a user that has switched out).
- A second Future Sight on the same position while one is pending fails.
- Ignores Protect / Substitute: reference.

#### S11 – Status as a resource (Toxic stall, paralysis, burn on physical attackers) ✅

Gen 8 values (as `status.service` documents them):

- Poison 1/8 per turn; Toxic n/16 with a rising counter that **resets on switching out**.
- Burn 1/16 per turn (Gen 7+, ✅ spec exists) and halves physical damage (✅); not special damage.
- Paralysis ×0.5 Speed (Gen 7+, ✅ spec exists) and a 25 % chance to be fully paralysed.
- Sleep 1–3 turns; the counter does **not** reset on switching out (Gen 6+); Rest: always 2 turns, full HP, cures status.
- Freeze: 20 % chance to thaw per turn; Fire moves used on the target thaw it.
- Confusion 1–4 turns, self-hit chance 33 % (Gen 7+; it was 50 % up to Gen 6).
- Type immunities: Poison / Steel can't be poisoned, Fire can't be burned, Electric can't be paralysed (Gen 6+), Ice can't be frozen. Check each through status moves **and** secondary effects.
- Heal Bell cures the whole party but not confusion (✅).

#### S12 – Item interplay ✅

Existing item specs cover single effects. Missing: combinations.

- Expert Belt + super-effective hit through a resist berry: order of the factors, rounding (reference).
- Air Balloon pops on the first damaging hit, even from a non-Ground move; a Ground move afterwards hits (✅ partly).
- Assault Vest blocks status moves in the command validation too, not only in the resolver (✅ `blocksStatusMoves`).
- Eviolite on a species that can still evolve, combined with Belly Drum attackers and crits (once crits exist: crits ignore positive defence stages, **not** Eviolite).
- Gems: ×1.3 (Gen 6+, ✅); whether a gem is consumed when the hit is blocked or misses: reference.
- Black Sludge on a Poison type that is under Toxic: heal and damage in the right order (residual order, see section 5).
- Rocky Helmet (1/6 of the attacker's max HP) against a contact multi-hit move: once per hit.

### Doubles

#### D1 – Redirection: Follow Me / Rage Powder protect a setup partner ✅

- Pulls single-target attacks, not spread moves (✅); Rage Powder doesn't affect Grass types (✅); a fainted redirector or one on the attacker's own side is ignored (✅).
- Two redirectors on one side: the last one used this turn counts (reference).
- A move aimed at the redirector's own partner from its own side is not pulled.
- Redirection vs a semi-invulnerable redirector (after Bounce): reference.
- Combined with S1: the partner sets up undisturbed, the scenario checks the expected HP of both Pokémon after two turns.

#### D2 – Wide Guard / Quick Guard / Protect against spread and priority ✅

- Wide Guard blocks spread moves aimed at either Pokémon on the side; whether it also blocks the partner's own Earthquake: reference.
- Quick Guard blocks moves with positive move priority (a priority Prankster or Gale Wings adds is not counted - a documented deviation).
- Protect: success chance 1/3ⁿ after n successful protections in a row (✅); Wide / Quick Guard and the counter: reference.
- King's Shield lets status moves through and lowers the Attack of contact attackers by 1 (Gen 8; it was −2 in Gen 6; ✅ the engine uses −1).
- Spiky Shield (animation exists): 1/8 damage to contact attackers.

#### D3 – Earthquake / Surf next to an immune partner ✅

- Spread moves hit all valid targets with ×0.75; the modifier applies only if more than one target was hit at execution (✅ partly: check the case where one foe faints in the same turn, or is immune / protected, against the reference).
- Earthquake next to a Flying partner or an Air Balloon partner: the partner takes nothing (✅ AI knows this; the engine test is still needed).
- Surf hits the partner, Rock Slide only the foes (✅).

#### D4 – Helping Hand + spread move ✅

- Helping Hand has priority +5, raises power by ×1.5 (✅) for one move this turn.
- Helping Hand on a partner that faints or is dragged out before acting: no effect, no crash.
- The boost lasts only for this turn's move; it is gone the next turn.

#### D5 – Target choice and retargeting ✅

- A single-target move on a foe that has fainted earlier in the turn moves to the other foe (✅).
- A move on one's own partner (e.g. a heal or a deliberately harmful move) does **not** move to a foe if the partner has fainted (reference).
- Random-target moves (Outrage, Thrash): choose a living foe (✅).
- Self / field moves don't need a target (✅).

#### D6 – Switching, replacements and Baton Pass in doubles ✅

- Two positions switching to the same reserve: only the first switch counts (✅).
- Fainted positions are filled at the end of the turn, not mid-turn (✅).
- Baton Pass in doubles: the receiver enters the passer's position; the partner's position is untouched.
- Whirlwind in doubles: the target position gets a random reserve; with no reserve it fails (✅).
- Coop: the receiver of a Baton Pass or a replacement must belong to the position's owner (L3 invariant, ✅ owners).

#### D7 – Turn order in detail ✅🟡

The rule that most often decides a battle.

- Order: switches first, then priority brackets, then Speed within a bracket, ties 50/50 (✅ spec exists).
- **Gen 8: turn order is dynamic.** After every action the remaining actions are re-sorted by current Speed, so a Pokémon paralysed, sped up (Dragon Dance, Choice Scarf received through Trick) or slowed (Icy Wind) during the turn moves in its new position. Test in doubles: a fast Pokémon uses Icy Wind on both foes, the faster foe drops below its partner and now moves after it. ❌ The engine sorts once at the start of the turn (`BattleEngine.executeTurn` → `orderActions`), which is Gen 5–7 behaviour; see section 5.
- Helping Hand +5, Protect / Detect / King's Shield +4, Follow Me / Rage Powder +2 (Gen 6+), Quick Attack / Aqua Jet / Mach Punch / Vacuum Wave +1, Vital Throw −1, Counter / Mirror Coat −5, Whirlwind / Roar / Dragon Tail −6.
- Speed with a Choice Scarf, paralysis and boosts combined: values and rounding (reference).

### Missing tactics (❌ need engine features first)

These tactics define competitive play from Gen 6 on and are what makes a battle feel like a real Pokémon battle. They can't be tested yet because their mechanics are missing in the engine. Each needs an implementation, then the tests listed. Every row except Mega Evolution is a priority; Mega Evolution is deferred until much later.

| Tactic | Mechanics missing | Core tests once implemented |
| --- | --- | --- |
| **Trick Room teams** (slow, strong attackers) | Trick Room (5 turns, priority −7) | Speed order reversed within each priority bracket, priority still wins; using it again ends it; duration counts the turn of use |
| **Tailwind offense** | Tailwind (4 turns, ×2 Speed on the side) | Speed doubled for the side only; counts the turn of use; ends in the right turn |
| **Fake Out pressure** | Flinch, Fake Out (+3, only on the first turn on the field) | Fake Out fails after the first turn; a flinch only stops a target that hasn't moved yet; Substitute blocks the flinch |
| **Hazard stacking** (Stealth Rock, Spikes, Toxic Spikes) + **Rapid Spin / Defog** | Entry hazards | Stealth Rock 1/8 × Rock effectiveness (×4 = ½); Spikes 1/8, 1/6, ¼ by layer, only grounded Pokémon; Toxic Spikes 1 layer poison, 2 layers Toxic, a grounded Poison type absorbs them; Air Balloon makes a Pokémon ungrounded; Rapid Spin (animation exists) clears its own side and raises Speed by 1 (Gen 8, power 50); Defog clears both sides (Gen 6+) |
| **Screens** (Reflect, Light Screen) | Screens | ×0.5 in singles, ×2/3 in doubles (reference: 2732/4096); crits ignore screens; 5 turns |
| **Weather teams** (Rain Dance, Sunny Day, Sandstorm, Hail) | Weather (only a note exists in `damage-calc`) | ×1.5 / ×0.5 on Water / Fire; sandstorm and hail chip 1/16, not on immune types; Sandstorm ×1.5 SpD for Rock; Moonlight / Synthesis / Morning Sun ⅔ / ¼ (code already has the hook); Thunder / Hurricane always hit in rain; 5 turns |
| **Taunt vs setup / Trick Room** | Taunt (3 turns) | Blocks status moves; a Taunt user that is faster stops Trick Room; Assault Vest–like validation of commands |
| ~~**Pivoting** (U-turn, Volt Switch) and **Pursuit trapping**~~ ✅ implemented | — | U-turn: switch after damage, not after a miss or immunity (a hit on a Substitute still switches); Pursuit doubled against a switching target and hits **before** the switch; Pursuit + U-turn order — engine: `PIVOT_MOVES` / `isPivotMove` in `battle-format.ts`, `BattleState.pivotOuts` drained in `BattleEngine.switchOutsAfterMove` through `SideController.choosePivotTaker`, `BattleEngine.runPursuitChases` (double power via `HitContext.powerMult`); tests in `engine/scenarios/s11-pivoting.spec.ts` |
| **Sucker Punch mind games** | Conditional failure | Fails if the target uses a status move or switches, or has already moved; power 70 (Gen 7+) |
| **Knock Off / Trick (item disruption)** | Item removal / swap | Knock Off ×1.5 against a removable item (Gen 6+); Trick a Choice Scarf onto a setup Pokémon: it's locked |
| **Leech Seed + Protect stall** | Leech Seed | 1/8 per turn to the seeder's position; Grass types immune; Substitute blocks it; passed by Baton Pass |
| **Perish Song trapping** | Perish Song, trapping (Mean Look, Block) | Counter 3 → 0, switching resets it; trapping prevents switching except through Baton Pass |
| ~~**Critical hits**~~ ✅ implemented | — | ×1.5 (Gen 6+); Gen 7+ rates: stage 0 = 1/24, +1 = 1/8, +2 = ½, ≥+3 always; ignore the attacker's negative and the defender's positive stages and screens; burn still applies — engine: `DamageCalcService.rollCrit` / `crit` in `calculateDamage`, Focus Energy volatile, Scope Lens / Razor Claw, tests in `damage-calc.service.spec.ts` and `battle-engine.spec.ts` (screens still missing, so that part is untested) |
| **Multi-hit moves** (Bullet Seed, Rock Blast, Icicle Spear) | Multi-hit not found in the resolver (check) | 2–5 hits with Gen 5+ odds (35/35/15/15 %), each hit its own damage roll and crit; Focus Sash, Substitute, Rocky Helmet per hit |
| **Terrain teams** (Electric / Grassy / Misty Terrain) | Terrains (5 turns, affect only grounded Pokémon) | Gen 8: ×1.3 for Electric / Grass moves of a grounded user; Electric Terrain prevents sleep; Grassy Terrain heals 1/16 at the end of the turn and halves Earthquake / Bulldoze / Magnitude; Misty Terrain blocks major status and halves Dragon moves against grounded targets; a new terrain replaces the old one; Flying types and Air Balloon holders are unaffected |
| **Mega Evolution** (deferred until much later) | Mega Evolution (Gen 6–7 mechanic, not part of Gen 8 games; see `docs/masters-eight-concept.md`) | Happens before moves at the start of the turn; Gen 7+ rule: the Mega's new Speed already counts in that turn; one per trainer per battle |

---

## 5. Gaps and decisions from the engine survey

1. **The rule set is a mix; CLAUDE.md is out of date.** `CLAUDE.md` says "Gen 6 rules/dex", but commit `a235983` moved the battle rules to Gen 8 (like PokeMMO); only the data is Gen 6. Section 2.1 lists which rule follows which generation. **Decision needed before L4 runs:** for each row in table B (and for critical hits once they exist), either change the engine to Gen 8 or record the row as a deliberate deviation (L4 then skips it). Then update the "Game data" line in `CLAUDE.md` to "Gen 8 battle rules, Gen 6 dex".
2. **Mixed move data sources.** `status.service`, `battle-format` and `item-effects` read moves from `Dex.forGen(6)`. `damage-calc.service` reads base power, accuracy, priority and PP from the default `Dex` (the newest generation in `@pkmn/sim`), and so do `encore.ts`, `substitute.ts` and `future-sight.ts`. Moves whose values changed after Gen 6 (e.g. Sucker Punch 80 → 70 in Gen 7) therefore depend on which code path asks. Decide on one source (Gen 8 values for Gen 8 rules is consistent) and give every lookup the same dex. An L1 test can list every move whose values differ between the two dexes.
3. ~~**Critical hits are missing.**~~ **Resolved:** crit rolls live in `DamageCalcService.rollCrit` (Gen 8 rates) and are spent per damaging hit in the resolver (before the damage roll) and for Future Sight / Doom Desire; `calculateDamage` applies ×1.5 and the stage-ignoring on `mods.crit`. L4 can now compare crit-inclusive outcomes.
4. **Weather is only prepared.** `damage-calc` heals with the clear-sky fraction because weather doesn't exist yet.
5. **Multi-hit moves and flinch**: not found in the resolver; check how such moves currently behave (probably as a single hit). They need either an implementation or an explicit "not supported" mark in the move library, so that no move silently works wrong.
6. **Residual order.** End-of-turn effects (Future Sight, Leftovers / Black Sludge, poison / burn, Curse, Encore countdown, berries) have a fixed order (Gen 8 order from the reference). `BattleEngine.applyResiduals` / `finishRound` must follow it; L4 checks it once several residuals overlap.
7. **Rounding.** Gen 5+ uses 4096-based modifiers with special rounding. Simple factors such as 1.3 or 1.5 in floating point can be off by one; L1 against `@pkmn/sim` finds these.
8. **Unsupported moves in general.** Every move in the move library either has a tested effect or a defined fallback (e.g. "deals its damage, ignores its side effect"). **Done:** `core/battle/move-coverage.ts` lists every move with a special effect as modelled or unmodelled (with a reason), and `move-coverage.spec.ts` fails on any move in neither list; see `docs/exotic-moves.md`.

## 6. Order of work

1. **Test helpers**: `ScenarioBuilder`, `ScriptedRng` (L2).
2. **Decisions on sections 5.1 and 5.2** (Gen 8 or deliberate deviation per rule; one move data source), `CLAUDE.md` updated, and an explicit list of known gaps.
3. **L1 damage against `@pkmn/sim`**: all 16 rolls, items, natures, STAB, effectiveness, spread, Helping Hand, burn.
4. **L2 scenarios** for every ✅/🟡 tactic in section 4 (S1–S12, D1–D7).
5. **L3 test battle runner** with invariants and determinism; Karma sample in CI, large runs as a script.
6. **L4 turn comparison** against `@pkmn/sim` for the L2 scenarios.
7. **L5 multiplayer replay** for a sample of L3 battles.
8. Implement the missing mechanics (❌ table) one by one, ordered by importance: dynamic turn order (if decided in 5.1) → multi-hit / flinch / Fake Out → entry hazards → weather → screens → Trick Room / Tailwind → Taunt → terrains → pivoting / Pursuit / Sucker Punch → item disruption. (Critical hits are done.) Each feature only counts as done with its tests from section 4.
9. Much later, as its own concept: Mega Evolution.

## Definition of done

- Every tactic in section 4 marked ✅ has passing L2 scenarios; every 🟡 shows which part is missing.
- L1 damage tests agree with `@pkmn/sim` Gen 8 for every roll, or the deviation is documented.
- The L3 runner passes 10 000 seeds in singles and doubles with no invariant violation, and the same seed gives the same log.
- L5 shows no host/guest differences across the sample.
- Every new mechanic arrives with its tests; a bug found in the battle logic first gets a failing scenario test, then the fix.

## Sources

- Bulbapedia, [Damage](https://bulbapedia.bulbagarden.net/wiki/Damage) (formula and modifier groups) and [User:FIQ/Damage calculation](https://bulbapedia.bulbagarden.net/wiki/User:FIQ/Damage_calculation) (modifier order, rounding)
- Smogon, [The Complete Damage Formula for Black & White](https://www.smogon.com/bw/articles/bw_complete_damage_formula) (4096-based modifiers, from game code)
- Smogon, [Fifth Generation Double Battle Guide](https://www.smogon.com/bw/articles/double_battles) (Fake Out, Follow Me, Wide Guard, global effects)
- Smogon, [VGC innovative and underrated sets](https://www.smogon.com/smog/issue41/vgc-innovative-underrated-sets) (Trick Room counterplay, Wide Guard support)
- Smogon, [Baton Pass chains](https://wwwm.smogon.com/dp/articles/baton_pass_chains) and [Raising the Bar – stat raising strategies](https://www.smogon.com/forums/threads/raising-the-bar-an-ou-guide-to-stat-raising-moves-and-strategies.3458274) (Substitute / Belly Drum / Baton Pass, Destiny Bond as counterplay)
- `@pkmn/sim` (Gen 6 data, Gen 8 reference behaviour), already a project dependency
- Commit `a235983` "move to Gen 8 combat logic like PokeMMO" and the header comment of `core/services/status.service.ts` (the project's Gen 8 rule decision)
