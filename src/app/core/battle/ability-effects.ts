/**
 * What an ability does at each point of a move / turn (Gen 8 values, see
 * `docs/abilities.md`). Pure functions over BattlePokemon + Move, mirroring
 * item-effects.ts: they return multipliers, immunities, HP deltas and entry
 * effects; the battle engine applies them and writes the log lines. The
 * rules live in `abilities/` (split by topic); this file is their entry
 * point. An ability not in {@link MODELLED_ABILITIES} is inert.
 */
export { abilityOf, abilityTargetView, isBreakable, MOLD_BREAKERS, moveData as abilityMoveData } from './abilities/ability-core';
export {
  abilityDefenseMods,
  abilityMoveType,
  abilityOffenseMods,
  type AbilityDamageContext,
  type AbilityDefenseMods,
  type AbilityOffenseMods,
} from './abilities/damage-abilities';
export * from './abilities/turn-abilities';
export * from './abilities/status-abilities';
export { MODELLED_ABILITIES, UNMODELLED_ABILITIES, type UnmodelledAbilityReason } from './abilities/ability-coverage';
