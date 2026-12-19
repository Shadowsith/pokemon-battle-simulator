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
const freshSides = (): Record<Side, { mist: number; safeguard: number; luckychant: number }> => ({
  player: { mist: 0, safeguard: 0, luckychant: 0 },
  opponent: { mist: 0, safeguard: 0, luckychant: 0 },
});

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

  /** Mist, Safeguard, Lucky Chant: turns left per side (5, counting the turn of use). */
  side: Record<Side, { mist: number; safeguard: number; luckychant: number }> = freshSides();
  /** Gravity, Wonder Room, Magic Room: turns left on the field (5, counting the turn of use). */
  field = { gravity: 0, wonderRoom: 0, magicRoom: 0 };
  /** Aqua Ring: 1/16 heal at the end of every turn. */
  aquaRing = new Set<string>();
  /** Ingrain: 1/16 heal per turn, the Pokémon can't switch out or be forced out and is grounded. */
  ingrained = new Set<string>();
  /** Magnet Rise (5 turns) / Telekinesis (3 turns): the Pokémon floats; turns left. */
  magnetRise: Record<string, number> = {};
  telekinesis: Record<string, number> = {};
  /** Heal Block (5 turns): no healing moves, no healing from drain moves; turns left. */
  healBlock: Record<string, number> = {};
  /** Embargo (5 turns): the held item does nothing; turns left. */
  embargo: Record<string, number> = {};
  /** Smack Down / Thousand Arrows: the Pokémon is grounded until it leaves the field. */
  grounded = new Set<string>();
  /** Rage: the user's Attack rises whenever it is hit, until it uses another move. */
  raging = new Set<string>();
  /** Minimize: Stomp & co. hit for double damage and never miss. Defense Curl: Rollout / Ice Ball ×2. */
  minimized = new Set<string>();
  curled = new Set<string>();
  /** Charge: the user's Electric moves deal double damage until the end of this round (the stored turn). */
  charged: Record<string, number> = {};
  /** Roost: the types the Pokémon had before it landed. */
  roostTypes: Record<string, string[]> = {};
  /** Trick-or-Treat / Forest's Curse: the type added on top. */
  addedType: Record<string, string> = {};
  /** Every move the Pokémon used since it entered (Last Resort). */
  usedMoves: Record<string, Set<string>> = {};
  /** Party members ("<side>:<party index>") that ate a berry this battle (Belch). */
  ateBerry = new Set<string>();
  /** The item each party member used up last (Recycle), keyed "<side>:<party index>". */
  lastConsumed: Record<string, string> = {};
  /** Echoed Voice: the last round it was used and the chain length so far. */
  echo = { turn: -1, count: 0 };
  /** The move used last this round (Fusion Flare / Fusion Bolt). */
  lastInTurn = { turn: -1, id: '' };
  /** Sky Drop: the carried Pokémon's slot key → the carrier's slot key. */
  skyDropped: Record<string, string> = {};
  /** A Magic Coat reflection is being played (a bounced move is not bounced again). */
  bouncing = false;

  // --- per-turn (cleared at the start of each round) ---
  /** Magic Coat: status moves aimed at the Pokémon bounce back this turn. */
  magicCoat = new Set<string>();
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
    this.side = freshSides();
    this.field = { gravity: 0, wonderRoom: 0, magicRoom: 0 };
    this.aquaRing = new Set();
    this.ingrained = new Set();
    this.magnetRise = {};
    this.telekinesis = {};
    this.healBlock = {};
    this.embargo = {};
    this.grounded = new Set();
    this.raging = new Set();
    this.minimized = new Set();
    this.curled = new Set();
    this.charged = {};
    this.roostTypes = {};
    this.addedType = {};
    this.usedMoves = {};
    this.ateBerry = new Set();
    this.lastConsumed = {};
    this.echo = { turn: -1, count: 0 };
    this.lastInTurn = { turn: -1, id: '' };
    this.skyDropped = {};
    this.bouncing = false;
    this.clearTurn();
    this.roosted = new Set();
  }

  /** Start of a round: the one-turn volatiles end (Roost is restored at the end of the round). */
  clearTurn(): void {
    this.enduring = new Set();
    this.hurtThisTurn = new Set();
    this.magicCoat = new Set();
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
    this.aquaRing.delete(key);
    this.ingrained.delete(key);
    delete this.magnetRise[key];
    delete this.telekinesis[key];
    delete this.healBlock[key];
    delete this.embargo[key];
    this.grounded.delete(key);
    this.raging.delete(key);
    this.minimized.delete(key);
    this.curled.delete(key);
    delete this.charged[key];
    delete this.roostTypes[key];
    delete this.addedType[key];
    delete this.usedMoves[key];
    this.magicCoat.delete(key);
    delete this.skyDropped[key];
    for (const [carried, carrier] of Object.entries(this.skyDropped)) {
      if (carrier === key) delete this.skyDropped[carried];
    }
  }

  /** A party member leaves the field: every Pokémon infatuated with it is free again. */
  releaseAttractionsTo(side: Side, partyIdx: number): void {
    for (const [key, by] of Object.entries(this.attractedBy)) {
      if (by.side === side && by.partyIdx === partyIdx) delete this.attractedBy[key];
    }
  }
}
