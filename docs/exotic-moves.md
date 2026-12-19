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

## Deliberate deviations

- **Gender is not modelled.** Attract fails only against a genderless target, or when both species have the same fixed gender; otherwise it works.
- **Transform keeps the user's sprite.** The animation plays, the picture does not change.
- **Binding on a Mean Look target.** A Pokémon already trapped by Mean Look / Block can't also be bound (no binding damage).

## Next

The `planned` entries in `UNMODELLED_MOVES`, roughly by value: Safeguard, Mist, Lucky Chant, Ingrain, Aqua Ring, Magic Coat, Gravity, Smack Down / Thousand Arrows, Pluck / Bug Bite / Incinerate, Belch, Fell Stinger, Brine, Triple Kick, Echoed Voice, the stat swaps (Psych Up, Heart Swap, Power / Guard Swap and Split, Power Trick, Topsy-Turvy), the type changes (Soak, Trick-or-Treat, Forest's Curse, Reflect Type), False Swipe / Hold Back, Feint, Last Resort, Charge, Refresh.
