# Exotic moves: what the engine plays and what it leaves out

Most moves need nothing beyond the generic resolver: damage, secondary effects, stat stages, status, heal / drain / recoil, multi-hit, charge / recharge turns, weather and terrain all come straight from the `@pkmn/sim` data. This document covers the rest: moves whose data carries an effect of their own (a volatile, a side condition, a callback). Battle rules are Gen 8 on the Gen 6 dex, like everywhere else (`docs/battle-logic-check.md`).

## The coverage list

`core/battle/move-coverage.ts` lists every move of the move library that has such an effect:

- `MODELLED_MOVES`: the engine plays the effect.
- `UNMODELLED_MOVES`: the effect is left out, with a reason (`ability`, `doubles`, `planned`, `minor`). The move then deals its damage or reports "no effect".

`hasSpecialEffect(id)` decides which moves need an entry, from the dex fields the generic resolver does not read. `move-coverage.spec.ts` fails when a move with a special effect is in neither list, so a new gap can't slip in unnoticed. When you implement a move, move it from `UNMODELLED_MOVES` to `MODELLED_MOVES` and add a scenario test.

## Where the code lives

| Part | File |
| --- | --- |
| Per-slot state (Yawn, Disable, Attract, Torment, Nightmare, Endure, Focus Punch, Roost, Wish, Healing Wish, Transform) | `engine/move-effects-state.ts` (`BattleState.fx`) |
| Transform / Roost type and move changes, entry effects (Healing Wish, Sticky Web), end-of-turn passes (Wish 4, Nightmare 11, Disable 17, Yawn 23) | `engine/move-effects.ts` |
| Per-target fail checks and result lines of the volatile moves, user-side gates (Disable, Attract, Focus Punch, Snore) | `engine/resolver/volatile-moves.ts` |
| Endure, Wish, Healing Wish, Lunar Dance, Haze, Teleport, Clear Smog, Thief / Covet, Brick Break, Focus Punch's announcement | `engine/resolver/exotic-moves.ts` |
| Stat moves (Acupressure, Growth, Charge, Autotomize, Minimize, Defense Curl, Power Trick, Refresh, Psych Up, Heart / Power / Guard Swap, Power / Guard Split, Topsy-Turvy) and `playWholeMove`, the frame of a move played as a whole | `engine/resolver/stat-moves.ts` |
| Field, side and per-Pokémon timer moves (Mist, Safeguard, Lucky Chant, Gravity, Wonder / Magic Room, Aqua Ring, Ingrain, Magnet Rise, Magic Coat, Telekinesis, Heal Block, Embargo) and the checks they leave for other moves (Feint lifting protection) | `engine/resolver/field-moves.ts` |
| Their timers, end-of-turn heals (Aqua Ring 6, Ingrain 7) and countdowns, the item / grounding / Heal Block questions | `engine/field-move-effects.ts` |
| Type and item moves (Soak, Trick-or-Treat, Forest's Curse, Reflect Type, Bestow, Recycle, Pluck / Bug Bite, Incinerate, Spite) | `engine/resolver/item-type-moves.ts` |
| Attacks with their own rules (Brine, Triple Kick, Echoed Voice, Fusion Flare / Bolt, Belch, Last Resort, False Swipe / Hold Back, Tri Attack, Fell Stinger, Smack Down / Thousand Arrows, Rage, Sky Drop) | `engine/resolver/attack-moves.ts` |
| Battle-decided types and matchups (Hidden Power, Weather Ball, Judgment, Techno Blast, Freeze-Dry, Flying Press) | `core/battle/move-type-rules.ts` |
| Foul Play, Psyshock / Psystrike / Secret Sword, Sacred Sword / Chip Away (read from the dex fields) | `services/damage-calc.service.ts` |
| Sticky Web | `core/battle/side-conditions.ts` |

## Rules as implemented (Gen 8)

- **Foul Play** uses the target's Attack and Attack stage. **Psyshock, Psystrike, Secret Sword** hit Defense. **Sacred Sword, Chip Away** ignore the target's Defense and evasion stages.
- **Freeze-Dry** is super effective on Water. **Flying Press** adds Flying's matchup to Fighting's. **Weather Ball** takes the weather's type at power 100. **Judgment / Techno Blast** take the Plate's / Drive's type. **Hidden Power** is Dark (every IV is 31).
- **Haze** resets every stat stage on the field. **Clear Smog** resets the target's stages after a hit.
- **Endure** shares the protection chain (1/3ⁿ) and leaves the user at 1 HP against any hit that turn. **Focus Punch** is announced at the start of the round and fails when its user lost HP to a foe's attack first (a hit on a Substitute does not count). **Spiky Shield** costs a contact attacker 1/8 of its max HP.
- **Yawn**: the target falls asleep (1–3 turns) at the end of the next turn, unless it got a status meanwhile, an Uproar is going on or the terrain keeps it awake. Fails on a target with a status or one already drowsy.
- **Disable**: the target's last move is locked for 4 turns (command menu and at use time). **Torment**: no move twice in a row (Struggle excepted). **Attract**: 50 % chance to be immobilised each turn while the attracter stays on the field. **Nightmare**: ¼ max HP per turn while the target sleeps.
- **Wish** heals the position by half of the wisher's max HP at the end of the next turn. **Healing Wish / Lunar Dance**: the user faints; the next Pokémon sent into the position is fully healed and cured (Lunar Dance also restores its PP). It fails with no reserve, and it waits while the entrant has nothing to heal.
- **Sticky Web**: a grounded switch-in loses one Speed stage. Rapid Spin and Defog clear it.
- **Transform** copies the target's species stats and nature (not HP), types, stat stages, ability and moves (5 PP each) until the user leaves the field or the battle ends. Fails on a transformed user or target and behind a Substitute.
- **Thief / Covet** take the target's removable item when the user holds none. **Brick Break** shatters Reflect and Light Screen on the target's side before it hits. **Parting Shot** lowers Attack and Sp. Atk and switches the user out only when a stat dropped. **Teleport** switches the user out.
- **Roost** removes the Flying type until the end of the turn (a pure Flying type becomes Normal). **Snore** fails while the user is awake. **Scald / Steam Eruption** thaw a frozen target.
- **Binding moves**: a bound Ghost type may still switch out (Gen 6+); it keeps taking the damage while it stays.
- **Stat moves.** **Growth** raises Attack and Sp. Atk by 1, by 2 in the sun. **Acupressure** raises a random stat that can still rise by 2. **Charge** raises Sp. Def and doubles the user's next Electric move this turn or the next. **Autotomize** raises Speed by 2 and sheds 100 kg (only when the Speed rose; never below 0.1 kg). **Minimize** raises evasion by 2; Stomp, Steamroller, Body Slam, Dragon Rush, Flying Press, Heat Crash and Heavy Slam then hit it for double damage and never miss. **Defense Curl** doubles Rollout / Ice Ball. **Power Trick** swaps the user's raw Attack and Defense. **Refresh** cures burn, paralysis and poison. **Psych Up** copies the target's stages, **Heart / Power / Guard Swap** trade all / the attacking / the defending stages, **Power / Guard Split** average the raw stats of both, **Topsy-Turvy** inverts the target's stages (it fails without any).
- **Side timers (5 turns).** **Mist** blocks stat drops by foes, **Safeguard** blocks a foe's major status and confusion (Yawn included), **Lucky Chant** blocks critical hits. Each fails while it is up.
- **Field (5 turns).** **Gravity** raises accuracy by 5/3, grounds everybody (Ground moves hit Flying types and Levitate / Air Balloon holders), bans Fly, Bounce, Sky Drop, Jump Kick, High Jump Kick, Splash, Magnet Rise, Telekinesis and Flying Press (command menu and at use time) and pulls down Pokémon mid Fly / Bounce / Sky Drop or floating. **Wonder Room** swaps Defense and Sp. Def in the damage formula. **Magic Room** silences every held item. Using a room again ends it.
- **Per Pokémon.** **Aqua Ring** (end of turn 6) and **Ingrain** (7) heal 1/16 of the max HP; Ingrain also grounds the Pokémon and keeps it from switching or being blown away. **Magnet Rise** (5 turns) and **Telekinesis** (3 turns, every non-OHKO move hits) make Ground attacks miss. **Heal Block** (5 turns) locks healing moves and stops drain, Aqua Ring, Ingrain and Leftovers healing. **Embargo** (5 turns) silences the target's item. **Magic Coat** reflects reflectable status moves aimed at the user this turn (a reflected move is not reflected again). **Rage**: each foe's hit raises the user's Attack while it keeps using Rage.
- **Types.** **Soak** makes the target pure Water. **Trick-or-Treat / Forest's Curse** add Ghost / Grass (replacing a type one of them added before). **Reflect Type** copies the target's types. All of them last until the Pokémon leaves the field.
- **Items.** **Bestow** gives the user's item to a target that holds none. **Recycle** brings back the item the user used up last. **Pluck / Bug Bite** eat the target's berry, its effect going to the user whatever its HP. **Incinerate** burns a berry or a gem. **Belch** fails until the user ate a berry this battle. **Spite** takes 4 PP from the target's last move.
- **Attacks.** **Brine** doubles against a target at half HP or less. **Triple Kick** hits for 10, 20, 30. **Echoed Voice** gains 40 power for each consecutive round anyone used it (up to 200). **Fusion Flare / Bolt** have power 200 right after the other one this round. **Last Resort** fails until every other move of the user was used since it came in. **False Swipe / Hold Back** leave the target at 1 HP. **Tri Attack** has 20 % for paralysis, a burn or freezing. **Fell Stinger** raises Attack by 3 when it knocks out (Gen 7+). **Smack Down / Thousand Arrows** ground a Flying or floating target (Thousand Arrows also hits it). **Feint, Hyperspace Hole, Hyperspace Fury** lift Protect and Wide / Quick Guard. **Sky Drop** carries a target under 200 kg up for a turn: the target can't act and can't be hit, and a Flying type takes no damage from the drop.

## Deliberate deviations

- **Gender is not modelled.** Attract fails only against a genderless target, or when both species have the same fixed gender; otherwise it works.
- **Transform keeps the user's sprite.** The animation plays, the picture does not change.
- **Binding on a Mean Look target.** A Pokémon already trapped by Mean Look / Block can't also be bound (no binding damage).
- **Acupressure** always works on the user (no ally target in doubles).
- **Heal Block** does not stop Wish, Leech Seed's heal, berries or Grassy Terrain.
- **Magic Room / Embargo** silence items in hits (offense, defense, Focus Sash, Air Balloon, Rocky Helmet …), berries and Leftovers / Black Sludge. Choice locks, speed items and the bag are not affected.
- **Grounding** (Gravity, Smack Down, Ingrain) and **floating** (Magnet Rise, Telekinesis) only change how Ground attacks land; entry hazards and terrain still go by the Pokémon's own types and items.
- **Triple Kick** rolls its accuracy once for all three hits.
- **Sky Drop**: the carried Pokémon still picks a command; it just can't carry it out.
- **Baton Pass** does not pass Aqua Ring, Ingrain, Magnet Rise, Heal Block, Embargo or Power Trick.
- **Mist** filters stat drops from hits and status moves; Parting Shot's drop and Sticky Web still apply.

## Next

No `planned` entries are left. What remains in `UNMODELLED_MOVES` is left out on purpose: the `ability` moves (they copy, swap or suppress abilities - not built yet although abilities themselves are modelled, `docs/abilities.md`), the `doubles` interplay (turn order tricks, pledges, ally guards) and the `minor` moves.
