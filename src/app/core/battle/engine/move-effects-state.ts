import type { Move } from '../../models/move.model';
import type { AbilityId } from '../../models/ability.model';
import type { Side } from '../battle-format';

/**
 * Per-slot volatiles of the less common moves (Gen 8 rules, `docs/exotic-moves.md`):
 * Yawn, Disable, Attract, Torment, Nightmare, Endure, Focus Punch, Roost,
 * Wish, Healing Wish / Lunar Dance and Transform. Plain bookkeeping owned by
 * {@link BattleState} (`state.fx`); the rules that read and write it live in
 * the resolver (`resolver/volatile-moves.ts`, `resolver/exotic-moves.ts`)
 * and the end-of-turn pass (`move-effects.ts`). Keys are slot keys
 * ("p0", "o1" …) unless a field says otherwise. Engine-only state: nothing
 * here goes over the wire, the guest sees the log lines and view patches.
 */
export class MoveEffects {
  /** Yawn: end-of-turn ticks until the drowsy Pokémon falls asleep (2 = just yawned at). */
  yawn: Record<string, number> = {};
  /** Disable: the disabled move and the turns left (Gen 5+: 4, counting the turn it landed). */
  disabled: Record<string, { move: string; turns: number }> = {};
  /** Attract: the party member the infatuated Pokémon fell for; it ends when that one leaves the field. */
  attractedBy: Record<string, { side: Side; partyIdx: number }> = {};
  /** Torment: the Pokémon cannot use the same move twice in a row. */
  tormented = new Set<string>();
  /** Nightmare: a sleeping Pokémon loses ¼ of its max HP each turn until it wakes up. */
  nightmare = new Set<string>();
  /**
   * Wish (Gen 5+): the position heals at the end of the next turn by half of
   * the wisher's max HP, whoever stands there then.
   */
  wishes: Record<string, { turns: number; heal: number }> = {};
  /** Healing Wish / Lunar Dance: the next Pokémon sent into the position is fully restored. */
  healingWishes: Record<string, 'healingwish' | 'lunardance'> = {};
  /**
   * Transform: what each transformed party member had before (moves, ability,
   * the PP entries the copied moves overwrote) and the types it copied,
   * keyed "<side>:<party index>".
   */
  transformed: Record<
    string,
    { moves: Move[]; ability?: AbilityId; types: string[]; pp: Record<string, number | undefined> }
  > = {};

  // --- per-turn (cleared at the start of each round) ---
  /** Endure: the Pokémon survives every hit this turn with at least 1 HP. */
  enduring = new Set<string>();
  /** Pokémon that lost HP to a foe's attack this turn (Focus Punch loses its focus). */
  hurtThisTurn = new Set<string>();
  /** Roost: the Pokémon has grounded itself this turn (its Flying type returns at the end of the turn). */
  roosted = new Set<string>();

  /** Forget everything (a new battle). */
  reset(): void {
    this.yawn = {};
    this.disabled = {};
    this.attractedBy = {};
    this.tormented = new Set();
    this.nightmare = new Set();
    this.wishes = {};
    this.healingWishes = {};
    this.transformed = {};
    this.clearTurn();
    this.roosted = new Set();
  }

  /** Start of a round: the one-turn volatiles end (Roost is restored at the end of the round). */
  clearTurn(): void {
    this.enduring = new Set();
    this.hurtThisTurn = new Set();
  }

  /**
   * The Pokémon in `key` leaves the field (switch, drag, faint): its own
   * volatiles end. Position-bound effects (Wish, Healing Wish) stay. The
   * caller restores types / moves of Roost and Transform first.
   */
  clearSlot(key: string): void {
    delete this.yawn[key];
    delete this.disabled[key];
    delete this.attractedBy[key];
    this.tormented.delete(key);
    this.nightmare.delete(key);
    this.enduring.delete(key);
    this.hurtThisTurn.delete(key);
    this.roosted.delete(key);
  }

  /** A party member leaves the field: every Pokémon infatuated with it is free again. */
  releaseAttractionsTo(side: Side, partyIdx: number): void {
    for (const [key, by] of Object.entries(this.attractedBy)) {
      if (by.side === side && by.partyIdx === partyIdx) delete this.attractedBy[key];
    }
  }
}
