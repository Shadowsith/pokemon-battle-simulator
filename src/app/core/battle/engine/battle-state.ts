import { computed, signal } from '@angular/core';
import { Move } from '../../models/move.model';
import { BattlePokemon } from '../../models/pokemon.model';
import { DEFAULT_TRAINER_AVATAR, trainerLabel } from '../../models/trainer.model';
import { DamageCalcService } from '../../services/damage-calc.service';
import {
  BattleFormat,
  FieldView,
  Redirector,
  Side,
  Slot,
  SlotPos,
  otherSide,
  positions,
  slotKey,
} from '../battle-format';
import { FutureAttack } from '../future-sight';
import { WEATHER_DURATION, WeatherKind } from '../weather';
import {
  TAILWIND_TURNS,
  TERRAIN_TURNS,
  TRICK_ROOM_TURNS,
  TerrainKind,
} from '../field-effects';
import {
  HazardKind,
  SCREEN_TURNS,
  ScreenKind,
  SideConditions,
  addHazardLayer,
  defogClear as defogConditions,
  clearHazards as clearSideHazards,
  freshSideConditions,
  moveSetsHazard,
  moveSetsScreen,
  startScreen,
  tickScreens as tickSideScreens,
} from '../side-conditions';
import { blocksStatusMoves, isChoiceItem } from '../item-effects';
import { PERISH_TURNS } from '../volatiles';
import { Bag } from '../bag';
import { LogLine } from '../log-line';
import { BattleLogBook } from './battle-log-book';
import { MoveEffects } from './move-effects-state';
import { GRAVITY_BANNED, isHealingMove } from './field-move-effects';
import { Rng, randomSeed, seededRng } from './rng';
import { BattlePhase, ChargeState } from './types';

type SideGuards = Record<Side, { wide: boolean; quick: boolean }>;

const freshGuards = (): SideGuards => ({
  player: { wide: false, quick: false },
  opponent: { wide: false, quick: false },
});

/**
 * Everything the battle rules read and write for one battle: parties,
 * active slots, movesets, PP, volatiles, the log line, phase and the seeded
 * rng, plus the slot helpers on top. Plain class (no DI); the values are
 * Angular signals so the battle page can bind to them directly.
 *
 * The battle page extends it with its menu state ({@link BattleStateService}).
 */
export class BattleState {
  constructor(protected readonly calc: DamageCalcService) {}

  /**
   * Debug-Kampf: Pokémon can't faint (a knock-out restores full HP instead).
   * Set by the battle page from its route.
   */
  readonly debug: boolean = false;

  /** Every line written to {@link log} this battle, for the event log dialog. */
  readonly logBook = new BattleLogBook();
  /**
   * The current battle log line; rendered in the viewer's language by the page.
   * Every line written here is also recorded in {@link logBook}.
   */
  readonly log = this.logBook.attach(signal<LogLine | null>(null), () => this.turnCount);
  /** True while the battle plays out; false while it waits for a decision. */
  readonly isAnimating = signal(false);

  readonly phase = signal<BattlePhase>('intro');
  readonly outcome = signal<'win' | 'loss' | null>(null);

  /** Singles (1 vs 1) or doubles (2 vs 2); decided at the start of each battle. */
  readonly format = signal<BattleFormat>('singles');
  readonly isDoubles = computed(() => this.format() === 'doubles');

  readonly playerTeam = signal<BattlePokemon[]>([]);
  /** Party index standing in each player position (−1 = empty). */
  readonly activePlayer = signal<number[]>([0]);
  /** The player's per-slot movesets, parallel to {@link playerTeam}. */
  readonly playerMovesets = signal<Move[][]>([]);

  /** The opponent's party: 1-6 Pokémon. */
  readonly opponentTeam = signal<BattlePokemon[]>([]);
  /** Party index standing in each opponent position (−1 = empty). */
  readonly activeOpponent = signal<number[]>([0]);
  /** The opponent's per-slot movesets, parallel to {@link opponentTeam}. */
  readonly opponentMovesets = signal<Move[][]>([]);

  /** The opponent's first active Pokémon (singles: the only one). */
  readonly opponent = computed<BattlePokemon>(
    () => this.opponentTeam()[this.activeOpponent()[0]] ?? this.opponentTeam()[0],
  );

  /** Trainer avatar id of the opponent, shown on the intro and result screens. */
  readonly npcAvatarId = signal<string>(DEFAULT_TRAINER_AVATAR);
  /** An authored opponent's name (Top 4, tournament); overrides the sprite-derived label. */
  readonly npcNameOverride = signal<string | null>(null);
  readonly npcName = computed(() => this.npcNameOverride() ?? trainerLabel(this.npcAvatarId()));

  /**
   * Remaining PP per move, keyed by {@link ppKey}. Reset each battle. Only
   * sides in {@link ppSides} spend PP (the NPC's moves never run out).
   */
  readonly movePp = signal<Record<string, number>>({});
  /** Sides whose PP are counted: the player, and in multiplayer the other human too. */
  ppSides: Record<Side, boolean> = { player: true, opponent: false };

  /**
   * Multi battles (coop): the position whose trainer owns each party member,
   * per side, parallel to the party. null = one trainer runs the whole side.
   * Replacements only come from the owner's own party. Set with the teams.
   */
  owners: Record<Side, SlotPos[] | null> = { player: null, opponent: null };

  /**
   * Consumable bag items per owner position: index 0 when one trainer runs
   * the side, 0/1 in coop. Set by the battle setup like the teams; the item
   * action spends from the acting position's bag.
   */
  bags: Record<Side, Bag[]> = { player: [], opponent: [] };

  /** Max items one trainer may use in one battle (0 = unlimited); set by the battle setup. */
  maxItemUses = 0;
  /** Items each side has used so far this battle ({ turn, itemId }), for the NPC's anti-stall rules. */
  itemUses: Record<Side, { turn: number; itemId: string }[]> = { player: [], opponent: [] };
  /** The current round number (1-based once the first round runs). */
  turnCount = 0;

  /** The {@link movePp} key of a party member's move ("<party slot>:<showdownId>" for the player, as run carry stores it). */
  ppKey(side: Side, partyIdx: number, moveId: string): string {
    return side === 'player' ? `${partyIdx}:${moveId}` : `opponent:${partyIdx}:${moveId}`;
  }

  /** Two-turn / recharge locks, keyed by slot ("p0", "o1" …). */
  readonly charge = signal<Record<string, ChargeState | null>>({});

  /** HP left on each slot's Substitute doll, keyed by slot ("p0", "o1" …); missing = none. */
  readonly substitutes = signal<Record<string, number>>({});

  /**
   * The weather on the field and its remaining turns (the turn it was set
   * counts, Gen 8: 5). Null under clear sky. A new weather replaces the old.
   */
  readonly weather = signal<{ kind: WeatherKind; turns: number } | null>(null);

  /**
   * Per-side field conditions (Gen 8): entry hazards (Spikes, Toxic Spikes,
   * Stealth Rock) and the screens (Reflect, Light Screen) with their
   * remaining turns. Reset each battle; mirrored to guests via the view.
   */
  readonly sideConditions = signal<Record<Side, SideConditions>>({
    player: freshSideConditions(),
    opponent: freshSideConditions(),
  });

  /**
   * The terrain on the field and its remaining turns (Gen 8: Electric, Grassy
   * or Misty Terrain, 5 turns counting the turn it was set). Null without
   * one; a new terrain replaces the old one. Mirrored to guests via the view.
   */
  readonly terrain = signal<{ kind: TerrainKind; turns: number } | null>(null);

  /**
   * Trick Room and its remaining turns (Gen 8: 5 counting the turn it was
   * set). While it stands it reverses the Speed order within each priority
   * bracket; using the move again ends it. Null when inactive.
   */
  readonly trickRoom = signal<{ turns: number } | null>(null);

  /**
   * Tailwind turns left per side (Gen 8: 4 counting the turn it was used,
   * doubling that side's Speed). 0 = none. Mirrored to guests via the view.
   */
  readonly tailwind = signal<Record<Side, number>>({ player: 0, opponent: 0 });

  /**
   * Taunted slots with the turns left, keyed "p0", "o1" … (Gen 8: 3 turns
   * counting the turn it landed, 4 against a target that had already acted
   * that turn). While it stands, the Pokémon cannot use status moves.
   * Cleared when the Pokémon leaves the field; not passed by Baton Pass.
   */
  readonly taunts = signal<Record<string, { turns: number }>>({});

  /**
   * Slots seeded by Leech Seed → the seeder's slot key. The end-of-turn drain
   * heals whatever Pokémon stands at the seeder's position (not the seeder
   * itself). Cleared when the seeded Pokémon leaves the field; passed on by
   * Baton Pass (the taker inherits the slot); Rapid Spin shakes it off.
   */
  readonly leechSeededBy = signal<Record<string, string>>({});

  /**
   * Slots counting down to a Perish Song faint (3 … 0), keyed by slot. The
   * counter ticks at the end of every turn; at 0 the Pokémon faints.
   * Switching out clears it; Baton Pass passes it on.
   */
  readonly perishCounters = signal<Record<string, number>>({});

  /**
   * Trapped slots (Mean Look, Block) → the party member that trapped them.
   * The trap holds while the trapper stands on the field and ends as soon as
   * it leaves; the trapped Pokémon can still use Baton Pass or a pivot.
   * Not passed by Baton Pass; Ghost types are immune (Gen 6+).
   */
  readonly trappers = signal<Record<string, { side: Side; partyIdx: number }>>({});

  /**
   * The round a slot's Pokémon entered the field (for Taunt's "+1 turn when
   * the target had already acted" rule). Engine bookkeeping, not a view field.
   */
  fieldSince: Record<string, number> = {};


  /** The seed this battle runs on (kept for the replay header; debug only). */
  seed: string = randomSeed();

  /**
   * The battle's only random source for rule decisions (damage rolls,
   * accuracy, status chances, NPC choices …). Seeded per battle by
   * {@link reseed}, so a seed plus the same commands replays the battle.
   * Animations keep `Math.random`; they never affect the outcome.
   */
  rng: Rng = seededRng(this.seed);

  /** Start a fresh random sequence for a new battle. */
  reseed(seed: string = randomSeed()): void {
    this.seed = seed;
    this.rng = seededRng(seed);
  }

  /** Successful protection moves in a row, keyed "<side>:<party index>". */
  protectStreak: Record<string, number> = {};

  /** Choice Band / Specs / Scarf: the move each holder is locked into, keyed "<side>:<party index>". */
  readonly choiceLocks = signal<Record<string, string>>({});

  /** The move each active Pokémon used last (Encore repeats it), keyed by slot "p0", "o1" … */
  lastMoves: Record<string, string> = {};

  /**
   * Moves revealed per party member, keyed "<side>:<party index>" — a move
   * becomes revealed when its holder uses it (the only way the wire names a
   * move). Reset with the battle; per-viewer filtering (reveal-filter.ts)
   * keeps unrevealed moves off the wire to the other side.
   */
  revealedMoves: Record<string, Set<string>> = {};

  /** Mark `moveId` of the Pokémon in `slot` as revealed (it just used it). */
  revealMove(slot: Slot, moveId: string): void {
    const idx = this.partyIdxAt(slot);
    if (idx < 0) return;
    const key = `${slot.side}:${idx}`;
    const set = this.revealedMoves[key] ?? new Set<string>();
    set.add(moveId);
    this.revealedMoves[key] = set;
  }

  /** Whether party member `partyIdx` of `side` has revealed `moveId`. */
  isMoveRevealed(side: Side, partyIdx: number, moveId: string): boolean {
    return this.revealedMoves[`${side}:${partyIdx}`]?.has(moveId) ?? false;
  }
  /** Encored slots: the move they're locked into and the turns left, keyed by slot. */
  encores: Record<string, { move: string; turns: number }> = {};

  /** Slots whose Pokémon is under Destiny Bond until its next move, keyed "p0", "o1" … */
  destinyBonds = new Set<string>();

  /**
   * Slots whose Pokémon used Focus Energy (+2 crit stages, Gen 6+), keyed
   * "p0", "o1" … Cleared when the Pokémon leaves the field, passed on by Baton Pass.
   */
  readonly focusEnergy = new Set<string>();

  /** Slots whose Pokémon is cursed by a Ghost's Curse (loses ¼ max HP each turn), keyed "p0", "o1" … */
  cursed = new Set<string>();

  /** Volatiles of the less common moves (Yawn, Disable, Wish, Transform …), see move-effects-state.ts. */
  readonly fx = new MoveEffects();

  /** Future Sight / Doom Desire on their way, keyed by the targeted slot "p0", "o1" … */
  futureAttacks: Record<string, FutureAttack> = {};

  /** The last damaging hit each Pokémon took this turn from a foe (Counter / Mirror Coat / Metal Burst), by slot key. */
  lastHitTaken: Record<string, { category: 'Physical' | 'Special'; amount: number; from: Slot }> = {};

  /** Consecutive hits of Rollout / Ice Ball / Fury Cutter per slot key; `locked` forces the move next turn. */
  chain: Record<string, { move: Move; hits: number; locked: boolean; limit?: number }> = {};

  /** The turn number in which a Pokémon of each side last fainted (Retaliate). */
  faintTurn: Partial<Record<Side, number>> = {};

  /** Bide: turns left, damage stored and the last foe that hurt the user, per slot key. */
  bide: Record<string, { turns: number; stored: number; from: Slot | null }> = {};

  /** The turn in which an Uproar was last used (nobody falls asleep during it). */
  uproarTurn = -1;

  /** Is an Uproar going on right now (used this turn or locking its user in)? */
  uproarActive(): boolean {
    return this.uproarTurn === this.turnCount || Object.values(this.chain).some((c) => c.move.showdownId === 'uproar');
  }

  /** Stockpile layers per slot key, with the Defense / Sp. Def stages they actually gave. */
  stockpile: Record<string, { layers: number; def: number; spd: number }> = {};

  /** The move each slot committed to this turn (Me First), by slot key. */
  chosenMoves: Record<string, Move> = {};

  /** The last move any Pokémon used in this battle (Copycat). */
  lastAnyMove: Move | null = null;

  /** Mimic: the move each copying party member replaced, keyed "<side>:<party index>". */
  mimics: Record<string, { index: number; original: Move }> = {};

  /** Remaining damaging ticks of a partial trap (Fire Spin, Wrap …) per trapped slot key. */
  bindTurns: Record<string, number> = {};

  /** Slots whose Pokémon was just blown / dragged out (Whirlwind …); the flow sends a random reserve in. */
  dragOuts: Slot[] = [];
  /** Slots whose Pokémon just used Baton Pass; the flow switches it for a chosen reserve. */
  batonPasses: Slot[] = [];
  /** Slots whose Pokémon just used a pivot (U-turn, Volt Switch); the flow switches it for a chosen reserve. */
  pivotOuts: Slot[] = [];

  /**
   * The slots whose Pokémon fainted, in the order their HP actually hit 0
   * (the sim's faint queue): `applyHp` appends one entry per knock-out, no
   * matter which faint path dealt it - damage, recoil / Life Orb, Destiny
   * Bond, Perish Song, residual chip. When the last Pokémon on both sides
   * faint in the same exchange, the side of the LAST entry wins (Gen 5+,
   * @pkmn/sim's `checkWin` passes the last faint's side to `win`); there is
   * no tie. Engine bookkeeping, not a view field.
   */
  faintOrder: string[] = [];

  /** Which slot's active sprite has already played its faint animation. */
  faintDone: Record<string, boolean> = {};

  // --- per-turn volatiles (cleared at the start of each round) ---
  protectedSlots = new Map<string, string>();
  sideGuards: SideGuards = freshGuards();
  helpingHand = new Set<string>();
  redirector: Partial<Record<Side, Redirector>> = {};
  moved = new Set<string>();
  /**
   * The kind of action each slot chose this round (Sucker Punch's condition):
   * 'damaging' when it committed to a damaging move it has not used yet,
   * 'status' for a status move, 'other' for a switch or a bag item.
   */
  chosenActions: Record<string, 'damaging' | 'status' | 'other'> = {};
  /**
   * Slots whose Pokémon flinched this turn (volatile, Gen 8: cleared at end
   * of turn). A flinched Pokémon that hasn't moved yet can't act.
   */
  flinches = new Set<string>();

  /** Max HP of a species at the simulator's level. */
  hp(dexId: number): number {
    return this.calc.hpStat(dexId);
  }

  /** Mimic: the Pokémon at `slot` swaps its Mimic for `copied` (5 PP) until it leaves the field. */
  applyMimic(slot: Slot, copied: Move, pp: number): boolean {
    const idx = this.partyIdxAt(slot);
    const key = `${slot.side}:${idx}`;
    const moves = this.movesFor(slot.side, idx);
    const at = moves.findIndex((m) => m.showdownId === 'mimic');
    if (at < 0 || this.mimics[key]) return false;
    this.mimics[key] = { index: at, original: moves[at] };
    const next = moves.map((m, i) => (i === at ? copied : m));
    const set = (all: Move[][]) => all.map((ms, i) => (i === idx ? next : ms));
    if (slot.side === 'player') this.playerMovesets.update(set);
    else this.opponentMovesets.update(set);
    this.movePp.update((m) => ({ ...m, [this.ppKey(slot.side, idx, copied.showdownId)]: pp }));
    return true;
  }

  /** Undo {@link applyMimic} when the Pokémon leaves the field. */
  restoreMimic(slot: Slot): void {
    const idx = this.partyIdxAt(slot);
    const key = `${slot.side}:${idx}`;
    const saved = this.mimics[key];
    if (!saved) return;
    delete this.mimics[key];
    const set = (all: Move[][]) =>
      all.map((ms, i) => (i === idx ? ms.map((m, j) => (j === saved.index ? saved.original : m)) : ms));
    if (slot.side === 'player') this.playerMovesets.update(set);
    else this.opponentMovesets.update(set);
  }

  /** A party member's moves. */
  movesFor(side: Side, partyIdx: number): Move[] {
    if (partyIdx < 0) return [];
    const sets = side === 'player' ? this.playerMovesets() : this.opponentMovesets();
    return sets[partyIdx] ?? [];
  }

  /**
   * Why `move` is forbidden right now: an Encore locking the Pokémon into
   * another move, a Choice item locked into another move, or an Assault Vest
   * blocking status moves, as an i18n key. null when it's allowed.
   */
  moveLockReason(side: Side, partyIdx: number, mon: BattlePokemon, move: Move): string | null {
    const pos = this.activeOf(side).indexOf(partyIdx);
    if (pos >= 0 && this.tauntOf({ side, pos: pos as SlotPos }) > 0 && this.calc.isStatusMove(move)) {
      return 'battle.lock.taunt';
    }
    const key = pos >= 0 ? slotKey({ side, pos: pos as SlotPos }) : '';
    const encore = pos >= 0 ? this.encores[key] : undefined;
    if (encore && encore.move !== move.showdownId) return 'battle.lock.encore';
    if (pos >= 0 && this.fx.disabled[key]?.move === move.showdownId) return 'battle.lock.disable';
    if (pos >= 0 && this.fx.healBlock[key] && isHealingMove(move.showdownId)) return 'battle.lock.healBlock';
    if (this.fx.field.gravity > 0 && GRAVITY_BANNED.has(move.showdownId)) return 'battle.lock.gravity';
    if (pos >= 0 && this.fx.tormented.has(key) && this.lastMoves[key] === move.showdownId && move.showdownId !== 'struggle') {
      return 'battle.lock.torment';
    }
    const lock = this.choiceLocks()[`${side}:${partyIdx}`];
    if (lock && lock !== move.showdownId && isChoiceItem(mon)) return 'battle.lock.choiceItem';
    if (blocksStatusMoves(mon) && this.calc.isStatusMove(move)) return 'battle.lock.assaultVest';
    return null;
  }

  /** Clear everything left over from the previous battle (teams and PP are set by the caller). */
  resetVolatiles(): void {
    this.charge.set({});
    this.substitutes.set({});
    this.weather.set(null);
    this.terrain.set(null);
    this.trickRoom.set(null);
    this.tailwind.set({ player: 0, opponent: 0 });
    this.sideConditions.set({ player: freshSideConditions(), opponent: freshSideConditions() });
    this.taunts.set({});
    this.leechSeededBy.set({});
    this.perishCounters.set({});
    this.trappers.set({});
    this.bindTurns = {};
    this.mimics = {};
    this.stockpile = {};
    this.bide = {};
    this.uproarTurn = -1;
    this.lastAnyMove = null;
    this.faintTurn = {};
    this.chain = {};
    this.fieldSince = {};
    this.cursed = new Set();
    this.futureAttacks = {};
    this.destinyBonds = new Set();
    this.focusEnergy.clear();
    this.lastMoves = {};
    this.revealedMoves = {};
    this.encores = {};
    this.protectStreak = {};
    this.choiceLocks.set({});
    this.dragOuts = [];
    this.batonPasses = [];
    this.pivotOuts = [];
    this.itemUses = { player: [], opponent: [] };
    this.turnCount = 0;
    this.logBook.clear();
    this.flinches = new Set();
    this.fx.reset();
    this.clearTurnVolatiles();
    this.isAnimating.set(false);
    this.faintOrder = [];
    this.faintDone = {};
  }

  // --- slot helpers ------------------------------------------------------

  activeOf(side: Side): number[] {
    return side === 'player' ? this.activePlayer() : this.activeOpponent();
  }

  teamOf(side: Side): BattlePokemon[] {
    return side === 'player' ? this.playerTeam() : this.opponentTeam();
  }

  /** Party index standing in a slot, or −1. */
  partyIdxAt(slot: Slot): number {
    return this.activeOf(slot.side)[slot.pos] ?? -1;
  }

  monAt(slot: Slot): BattlePokemon | null {
    const idx = this.partyIdxAt(slot);
    return idx >= 0 ? (this.teamOf(slot.side)[idx] ?? null) : null;
  }

  alive(slot: Slot): boolean {
    return (this.monAt(slot)?.currentHp ?? 0) > 0;
  }

  field(): FieldView {
    return {
      format: this.format(),
      alive: (s) => this.alive(s),
      terrain: this.terrain()?.kind ?? null,
      trickRoom: !!this.trickRoom(),
      tailwind: {
        player: this.tailwind().player > 0,
        opponent: this.tailwind().opponent > 0,
      },
    };
  }

  setActive(side: Side, pos: SlotPos, partyIdx: number): void {
    const upd = (a: number[]) => a.map((v, i) => (i === pos ? partyIdx : v));
    if (side === 'player') this.activePlayer.update(upd);
    else this.activeOpponent.update(upd);
  }

  /**
   * Leads for a party of `n`: positions 0..(1) take party slots 0..(1). With
   * `owners` (a multi battle) each position leads with its owner's first Pokémon.
   */
  initialActive(n: number, owners: SlotPos[] | null = null): number[] {
    if (owners) return positions(this.format()).map((p) => owners.indexOf(p));
    return positions(this.format()).map((p) => (p < n ? p : -1));
  }

  /** Whether party member `partyIdx` of `side` may stand in position `pos` (multi battles: only its owner's). */
  ownedBy(side: Side, pos: SlotPos, partyIdx: number): boolean {
    const owners = this.owners[side];
    return !owners || owners[partyIdx] === pos;
  }

  /** Shallow-merge a patch onto the Pokémon in a slot. */
  patchSlot(slot: Slot, patch: Partial<BattlePokemon>): void {
    const idx = this.partyIdxAt(slot);
    if (idx < 0) return;
    this.patchParty(slot.side, idx, patch);
  }

  /** Shallow-merge a patch onto a party member (active or on the bench). */
  patchParty(side: Side, partyIdx: number, patch: Partial<BattlePokemon>): void {
    if (partyIdx < 0) return;
    const upd = (team: BattlePokemon[]) => team.map((p, i) => (i === partyIdx ? { ...p, ...patch } : p));
    if (side === 'player') this.playerTeam.update(upd);
    else this.opponentTeam.update(upd);
  }

  /** The bag of the trainer owning position `pos` of `side` (the side's only bag when not multi). */
  bagOf(side: Side, pos: SlotPos): Bag | null {
    return this.bags[side][pos] ?? this.bags[side][0] ?? null;
  }

  setBag(side: Side, pos: SlotPos, bag: Bag): void {
    this.bags[side][pos] = bag;
  }

  /** Replace all bags from a wire view ({ "p0": { itemId: count } }); missing keys clear the bag. */
  setBags(view: Record<string, Record<string, number>>): void {
    const next: Record<Side, Bag[]> = { player: [], opponent: [] };
    for (const [key, counts] of Object.entries(view)) {
      const slot = /^([po])([01])$/.exec(key);
      if (!slot) continue;
      const side: Side = slot[1] === 'p' ? 'player' : 'opponent';
      next[side][Number(slot[2]) as SlotPos] = Bag.from(counts);
    }
    this.bags = next;
  }

  /** The bags as a wire view ({ "p0": { itemId: count } }). */
  bagView(): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const side of ['player', 'opponent'] as const) {
      this.bags[side].forEach((bag, pos) => {
        out[`${side === 'player' ? 'p' : 'o'}${pos}`] = bag.toJSON();
      });
    }
    return out;
  }

  /** Replace a whole party (Heal Bell curing everyone, benched included). */
  setTeam(side: Side, team: BattlePokemon[]): void {
    if (side === 'player') this.playerTeam.set(team);
    else this.opponentTeam.set(team);
  }

  /** Add (heal) or subtract (damage) HP on the Pokémon in a slot, clamped. */
  applyHp(slot: Slot, delta: number): void {
    const mon = this.monAt(slot);
    if (!mon) return;
    const hp = Math.max(0, Math.min(mon.maxHp, mon.currentHp + delta));
    // The knock-out moment (the sim's faint queue pushes here): the first
    // time this Pokémon's HP drops to 0 decides its place in the faint order.
    if (!this.debug && mon.currentHp > 0 && hp <= 0) this.faintOrder.push(slotKey(slot));
    // Debug-Kampf: nobody faints - a knock-out restores full HP instead.
    this.patchSlot(slot, { currentHp: this.debug && hp === 0 ? mon.maxHp : hp });
  }

  /** The Pokémon in `slot` uses up its item (berry eaten, gem spent …). */
  consumeItem(slot: Slot): void {
    const item = this.monAt(slot)?.item;
    if (item) this.noteConsumed(slot, item);
    this.patchSlot(slot, { item: null, itemRevealed: true });
  }

  /** The Pokémon in `slot` used `item` up: Recycle can bring it back, an eaten berry enables Belch. */
  noteConsumed(slot: Slot, item: string): void {
    const key = this.streakKey(slot);
    this.fx.lastConsumed[key] = item;
    if (item.endsWith('berry')) this.fx.ateBerry.add(key);
  }

  chargeOf(slot: Slot): ChargeState | null {
    return this.charge()[slotKey(slot)] ?? null;
  }

  setCharge(slot: Slot, state: ChargeState | null): void {
    this.charge.update((c) => ({ ...c, [slotKey(slot)]: state }));
  }

  /** HP left on the Substitute in `slot` (0 = none). */
  substituteOf(slot: Slot): number {
    return this.substitutes()[slotKey(slot)] ?? 0;
  }

  /** Put up, wear down (hp > 0) or remove (hp 0) the Substitute in `slot`. */
  setSubstitute(slot: Slot, hp: number): void {
    const key = slotKey(slot);
    this.substitutes.update(({ [key]: _old, ...rest }) => (hp > 0 ? { ...rest, [key]: hp } : rest));
  }

  /** Start `kind` of weather (replacing any other) with its full duration. */
  setWeather(kind: WeatherKind): void {
    this.weather.set({ kind, turns: WEATHER_DURATION });
  }

  // --- field effects (terrain, Trick Room, Tailwind) ----------------------

  /** Set `kind` of terrain (replacing any other) for {@link TERRAIN_TURNS} turns. */
  setTerrain(kind: TerrainKind): void {
    this.terrain.set({ kind, turns: TERRAIN_TURNS });
  }

  /**
   * Count the terrain one round down at the end of the turn. Returns the kind
   * that just ended (null when none did).
   */
  tickTerrain(): TerrainKind | null {
    const t = this.terrain();
    if (!t) return null;
    if (t.turns > 1) {
      this.terrain.set({ ...t, turns: t.turns - 1 });
      return null;
    }
    this.terrain.set(null);
    return t.kind;
  }

  /** Start Trick Room for {@link TRICK_ROOM_TURNS} turns (5, counting this one). */
  setTrickRoom(): void {
    this.trickRoom.set({ turns: TRICK_ROOM_TURNS });
  }

  /** End Trick Room (using the move again, or its last turn). */
  clearTrickRoom(): void {
    this.trickRoom.set(null);
  }

  /**
   * Count Trick Room one round down at the end of the turn. True when it just
   * ended (for its log line).
   */
  tickTrickRoom(): boolean {
    const tr = this.trickRoom();
    if (!tr) return false;
    if (tr.turns > 1) {
      this.trickRoom.set({ ...tr, turns: tr.turns - 1 });
      return false;
    }
    this.trickRoom.set(null);
    return true;
  }

  /** Raise `side`'s Tailwind for {@link TAILWIND_TURNS} turns (4, counting this one). */
  setTailwind(side: Side): void {
    this.tailwind.update((t) => ({ ...t, [side]: TAILWIND_TURNS }));
  }

  /**
   * Count both sides' Tailwind one round down at the end of the turn.
   * Returns the sides whose Tailwind just ended (for their log lines).
   */
  tickTailwind(): Side[] {
    const before = this.tailwind();
    const after = { ...before };
    const ended: Side[] = [];
    for (const side of ['player', 'opponent'] as const) {
      if (after[side] > 0 && --after[side] === 0) ended.push(side);
    }
    if (after.player !== before.player || after.opponent !== before.opponent) {
      this.tailwind.set(after);
    }
    return ended;
  }

  // --- volatiles (Taunt, Leech Seed, Perish Song, trapping) -------------

  /** The turns of Taunt left on `slot` (0 = none). */
  tauntOf(slot: Slot): number {
    return this.taunts()[slotKey(slot)]?.turns ?? 0;
  }

  /** Start a Taunt on `slot` for `turns` turns (counting this one). */
  startTaunt(slot: Slot, turns: number): void {
    this.taunts.update((t) => ({ ...t, [slotKey(slot)]: { turns } }));
  }

  /** End the Taunt on `slot` (leaving the field, or its last turn over). */
  clearTaunt(slot: Slot): void {
    this.taunts.update(({ [slotKey(slot)]: _gone, ...rest }) => rest);
  }

  /**
   * Count every Taunt one round down at the end of the turn (residual order
   * 15). Returns the slots whose Taunt just ended (for their log lines).
   */
  tickTaunts(): Slot[] {
    const before = this.taunts();
    const after: Record<string, { turns: number }> = {};
    const ended: Slot[] = [];
    for (const [key, t] of Object.entries(before)) {
      if (t.turns > 1) after[key] = { turns: t.turns - 1 };
      else ended.push({ side: key.startsWith('p') ? 'player' : 'opponent', pos: Number(key.slice(1)) as SlotPos });
    }
    if (Object.keys(before).length) this.taunts.set(after);
    return ended;
  }

  /** The seeder's slot key a Leech Seed on `slot` points at (null = unseeded). */
  seededBy(slot: Slot): string | null {
    return this.leechSeededBy()[slotKey(slot)] ?? null;
  }

  /** Seed `slot`: the end-of-turn drain heals the Pokémon at the seeder's position. */
  leechSeed(slot: Slot, seeder: Slot): void {
    this.leechSeededBy.update((m) => ({ ...m, [slotKey(slot)]: slotKey(seeder) }));
  }

  /** End the Leech Seed on `slot` (leaving the field, Rapid Spin). */
  clearLeechSeed(slot: Slot): void {
    this.leechSeededBy.update(({ [slotKey(slot)]: _gone, ...rest }) => rest);
  }

  /** The Perish Song counter on `slot` (0 = none). */
  perishOf(slot: Slot): number {
    return this.perishCounters()[slotKey(slot)] ?? 0;
  }

  /** Start a Perish Song count on `slot` (3 → 0, fainting at 0). */
  startPerish(slot: Slot): void {
    this.perishCounters.update((c) => ({ ...c, [slotKey(slot)]: PERISH_TURNS }));
  }

  /** End the Perish Song count on `slot` (leaving the field, or the faint). */
  clearPerish(slot: Slot): void {
    this.perishCounters.update(({ [slotKey(slot)]: _gone, ...rest }) => rest);
  }

  /**
   * Count `slot`'s Perish Song one round down at the end of the turn
   * (residual order 24). Returns the count to log (3 … 1), `0` when the
   * count has just run out (the caller plays the faint), or null when the
   * Pokémon does not count at all.
   */
  tickPerish(slot: Slot): number | null {
    const key = slotKey(slot);
    if (!(key in this.perishCounters())) return null;
    const counter = this.perishOf(slot);
    if (counter > 0) {
      this.perishCounters.update((c) => ({ ...c, [key]: counter - 1 }));
      return counter;
    }
    this.clearPerish(slot);
    return 0;
  }

  /** Whether the Pokémon in `slot` may switch out (trapped by Mean Look / Block). */
  isTrapped(slot: Slot): boolean {
    const trapper = this.trappers()[slotKey(slot)];
    if (!trapper) return false;
    return this.activeOf(trapper.side).includes(trapper.partyIdx);
  }

  /**
   * Trap `slot`: the party member standing in `trapper` holds it until that
   * Pokémon leaves the field.
   */
  trap(slot: Slot, trapper: Slot): void {
    this.trappers.update((m) => ({
      ...m,
      [slotKey(slot)]: { side: trapper.side, partyIdx: this.partyIdxAt(trapper) },
    }));
  }

  /** Partial trap: `trapper` holds `slot` for `turns` end-of-turn ticks (or until it leaves). */
  bind(slot: Slot, trapper: Slot, turns: number): void {
    this.trap(slot, trapper);
    this.bindTurns[slotKey(slot)] = turns;
  }

  /** Free `slot` from a partial trap (Rapid Spin, the last tick); other traps are untouched. */
  releaseBind(slot: Slot): void {
    if (this.bindTurns[slotKey(slot)] === undefined) return;
    delete this.bindTurns[slotKey(slot)];
    this.clearTrap(slot);
  }

  /** End the trap on `slot` (the trapped Pokémon leaves the field). */
  clearTrap(slot: Slot): void {
    this.trappers.update(({ [slotKey(slot)]: _gone, ...rest }) => rest);
  }

  /**
   * End every trap the party member leaving `slot` had laid: a trapper that
   * leaves the field (switch, pivot, drag or faint) releases its target.
   */
  clearTrapsOf(slot: Slot): void {
    const side = slot.side;
    const partyIdx = this.partyIdxAt(slot);
    this.trappers.update((m) =>
      Object.fromEntries(Object.entries(m).filter(([, t]) => !(t.side === side && t.partyIdx === partyIdx))),
    );
  }


  // --- per-side field conditions (hazards, screens) ----------------------

  /** The conditions of one side (a fresh record when the state was reset). */
  conditionsOf(side: Side): SideConditions {
    return this.sideConditions()[side];
  }

  /** Replace one side's conditions wholesale (the battle view applying a patch). */
  setSideConditions(side: Side, conditions: SideConditions): void {
    this.sideConditions.update((c) => ({ ...c, [side]: conditions }));
  }

  /**
   * Lay one layer of `hazard` on `side` (the foe's side of the user). False
   * when the hazard is already at its cap - the move fails then.
   */
  addHazard(side: Side, hazard: HazardKind): boolean {
    const next = addHazardLayer(this.conditionsOf(side), hazard);
    if (!next) return false;
    this.setSideConditions(side, next);
    return true;
  }

  /**
   * Set up `screen` on `side` for {@link SCREEN_TURNS} turns (counting this
   * one). False when the same screen is already up. Light Clay is not a
   * modelled item, so screens always last 5 turns.
   */
  setScreen(side: Side, screen: ScreenKind): boolean {
    const next = startScreen(this.conditionsOf(side), screen);
    if (!next) return false;
    this.setSideConditions(side, next);
    return true;
  }

  /** Rapid Spin: every hazard on `side` vanishes. True when something was cleared. */
  clearHazards(side: Side): boolean {
    const cleared = clearSideHazards(this.conditionsOf(side));
    if (cleared === this.conditionsOf(side)) return false;
    this.setSideConditions(side, cleared);
    return true;
  }

  /** Absorbed Toxic Spikes: their layers on `side` vanish. */
  clearToxicSpikes(side: Side): void {
    const conds = this.conditionsOf(side);
    if (conds.toxicSpikes) this.setSideConditions(side, { ...conds, toxicSpikes: 0 });
  }

  /**
   * Defog (Gen 8): the hazards on both sides and the `targetSide`'s screens
   * vanish. True when anything was cleared.
   */
  defogField(targetSide: Side): boolean {
    const userSide = otherSide(targetSide);
    const next = defogConditions(this.conditionsOf(userSide), this.conditionsOf(targetSide));
    let cleared = false;
    if (next.user !== this.conditionsOf(userSide)) {
      this.setSideConditions(userSide, next.user);
      cleared = true;
    }
    if (next.target !== this.conditionsOf(targetSide)) {
      this.setSideConditions(targetSide, next.target);
      cleared = true;
    }
    return cleared;
  }

  /**
   * Count both sides' screens one round down at the end of the turn.
   * Returns the screens that just ended (for their log lines).
   */
  tickScreens(): { side: Side; screen: ScreenKind }[] {
    const { player, opponent, ended } = tickSideScreens(
      this.conditionsOf('player'),
      this.conditionsOf('opponent'),
    );
    this.sideConditions.set({ player, opponent });
    return ended;
  }

  /**
   * Count one round down at the end of the turn. Returns the weather kind
   * that just ended (null when none did); the remaining weather keeps its
   * last turn active until then.
   */
  tickWeather(): WeatherKind | null {
    const w = this.weather();
    if (!w) return null;
    if (w.turns > 1) {
      this.weather.set({ ...w, turns: w.turns - 1 });
      return null;
    }
    this.weather.set(null);
    return w.kind;
  }

  /** Key for per-Pokémon counters ("<side>:<party index>"). */
  streakKey(slot: Slot): string {
    return `${slot.side}:${this.partyIdxAt(slot)}`;
  }

  clearChoiceLock(slot: Slot): void {
    const key = this.streakKey(slot);
    this.choiceLocks.update(({ [key]: _gone, ...rest }) => rest);
  }

  /**
   * Party indices of healthy Pokémon on the bench of `side`; with `pos`, only
   * those that may come into that position (a multi battle: its owner's).
   */
  bench(side: Side, pos?: SlotPos): number[] {
    const active = this.activeOf(side);
    return this.teamOf(side)
      .map((p, i) =>
        p.currentHp > 0 && !active.includes(i) && (pos === undefined || this.ownedBy(side, pos, i)) ? i : -1,
      )
      .filter((i) => i >= 0);
  }

  battleDecided(): boolean {
    return (
      this.opponentTeam().every((p) => p.currentHp <= 0) ||
      this.playerTeam().every((p) => p.currentHp <= 0)
    );
  }

  clearTurnVolatiles(): void {
    this.protectedSlots = new Map();
    this.sideGuards = freshGuards();
    this.helpingHand = new Set();
    this.redirector = {};
    this.moved = new Set();
    this.flinches = new Set();
    this.chosenActions = {};
    this.chosenMoves = {};
    this.lastHitTaken = {};
    this.fx.clearTurn();
  }
}
