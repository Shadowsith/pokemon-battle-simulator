# Abilities in battle

Abilities follow **Gen 8 rules** (`@pkmn/sim` Gen 8 as the reference, Bulbapedia for the rest), on the Gen 6 species data. The app's pool is every ability a Gen 1–6 species can run in its base forme (slot 1, slot 2, hidden): **186 abilities, 174 modelled, 12 left out on purpose.**

## Where the code lives

- `core/battle/abilities/` – pure rules, Angular-free:
  - `ability-core` – the holder's ability, move facts, Mold Breaker's "breakable" test (`abilityTargetView`).
  - `damage-abilities` – damage multipliers (`abilityOffenseMods`, `abilityDefenseMods`) as exact 4096 fractions, type immunities and absorbs, the type changers (`abilityMoveType`: Pixilate, Refrigerate, Normalize).
  - `turn-abilities` – entry effects, Speed and priority, accuracy and critical hits, the end-of-turn HP changes, stat-stage rules (Contrary, Simple, Clear Body …, Defiant, hit reactions).
  - `status-abilities` – status immunities (Insomnia, Limber, Own Tempo, Leaf Guard, Sweet Veil, Flower Veil …), Aroma Veil / Oblivious move lists, contact statuses.
  - `ability-coverage` – `MODELLED_ABILITIES` and `UNMODELLED_ABILITIES` (with a reason). **`ability-coverage.spec.ts` fails when a reachable ability is in neither list**, is in both, or a listed one is not reachable.
- `core/battle/ability-effects.ts` – the entry point that re-exports the rules.
- Engine: `engine/resolver/ability-moves.ts` (`AbilityMoveResolver`, between `attack-moves` and `move-resolver`: gates, immunities, accuracy, crits, damage modifiers, secondaries, contact and hit reactions, Protean, stat guards, Klutz / Unnerve / Cheek Pouch), `engine/ability-field.ts` (entry and exit effects, trapping, Pressure's PP, Air Lock's `effectiveWeather`), `engine/ability-residuals.ts` (Shed Skin, Hydration, Healer; Speed Boost, Moody, Harvest, Bad Dreams, Slow Start). Small hooks sit in `StatusService` (status immunities, Early Bird, secondary rules), `StatChangeService` (Contrary / Simple, secondary rules), `DamageCalcService` (STAB, Unaware, Scrappy, accuracy mods, Heavy / Light Metal), `item-effects` (Gluttony) and `item-disruption` (Sticky Hold).
- Per-stay state (Flash Fire, Slow Start, Truant, Unburden, Trace / Mummy's original ability) is `BattlePokemon.abilityState`, set on entry and cleared when the Pokémon leaves the field; the battle end restores the own ability.

## Tests

- `abilities/ability-damage.reference.spec.ts` – 26 damage cases, all 16 rolls each, computed live against `@pkmn/sim` with real abilities (Adaptability, Sheer Force, Reckless, Sand Force, Solar Power, Hustle, Pixilate, Refrigerate, Normalize, Toxic / Flare Boost, Defeatist, Sniper, Scrappy, the auras and Aura Break, Unaware both ways, Heatproof, Dry Skin, Grass Pelt, Marvel Scale, Wonder Guard, Iron Fist).
- `engine/scenarios/s17-abilities.spec.ts` – the abilities played through the engine: Intimidate and its Gen 8 blockers, Rattled, Defiant, Contrary, Clear Body, Download, Trace, Frisk, Pressure, Air Lock, Levitate, Lightning Rod, Volt Absorb, Sturdy, Rough Skin, Moxie, Static, Soundproof, Wonder Guard, Synchronize, Limber, Magic Bounce, Damp, Skill Link, Prankster (also vs Dark), Speed Boost, Truant, Magic Guard, Poison Heal, Regenerator, Natural Cure, Shadow Tag, Arena Trap, Unburden, Gluttony, Sticky Hold, Heavy / Light Metal.
- `ability-effects.spec.ts` – the pure rules and the older engine cases.

## Left out on purpose

| Ability | Reason |
| --- | --- |
| Run Away, Honey Gather, Illuminate | No effect in a trainer battle (wild encounters / overworld only). |
| Rivalry, Cute Charm | Depend on gender, which the app does not model. |
| Forecast, Multitype, Stance Change, Zen Mode | Change the holder's forme (stats, types, sprite); formes are not modelled. |
| Illusion | Disguises the holder as another party member - needs a fake identity through the whole view and log. |
| Symbiosis | Doubles-only item hand-over to the partner. |
| Pickup | Picks up an item a foe used this turn; rarely relevant. |

## Simplifications and known deviations

- Quick Guard counts only move priority, not the +1 Prankster or Gale Wings adds. Stall moves last within its priority bracket.
- Protean triggers on moves that reach the exotic-move dispatch; Protect, Substitute, Baton Pass, Bide, the calling moves, Belly Drum and Curse don't change the type.
- Mold Breaker & co. ignore the target's breakable ability for immunities, damage, status, stat guards, Sturdy and the move-blocking abilities; Battle Armor / Shell Armor still stop crits under Mold Breaker.
- At battle start the opponent's leads fire their entry abilities before the player's leads are sent out (the engine's existing send-out order), not in Speed order.
- Leaf Guard, Flower Veil and Sweet Veil are not reached by Yawn's delayed sleep, Rest is not stopped by Insomnia / Vital Spirit, and Safeguard does not block a status from a contact ability.
- The moves that work on abilities (Skill Swap, Role Play, Worry Seed, Simple Beam, Entrainment, Gastro Acid) are still unmodelled (`docs/exotic-moves.md`).
