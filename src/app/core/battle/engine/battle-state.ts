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
import { Bag } from '../bag';
import { LogLine } from '../log-line';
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

  /** The current battle log line; rendered in the viewer's language by the page. */
  readonly log = signal<LogLine | null>(null);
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
   * The battle's only random source for rule decisions (damage rolls,
   * accuracy, status chances, NPC choices …). Seeded per battle by
   * {@link reseed}, so a seed plus the same commands replays the battle.
   * Animations keep `Math.random`; they never affect the outcome.
   */
  rng: Rng = seededRng(randomSeed());

  /** Start a fresh random sequence for a new battle. */
  reseed(seed: string = randomSeed()): void {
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

  /** Future Sight / Doom Desire on their way, keyed by the targeted slot "p0", "o1" … */
  futureAttacks: Record<string, FutureAttack> = {};

  /** Slots whose Pokémon was just blown / dragged out (Whirlwind …); the flow sends a random reserve in. */
  dragOuts: Slot[] = [];
  /** Slots whose Pokémon just used Baton Pass; the flow switches it for a chosen reserve. */
  batonPasses: Slot[] = [];
  /** Slots whose Pokémon just used a pivot (U-turn, Volt Switch); the flow switches it for a chosen reserve. */
  pivotOuts: Slot[] = [];

  /** Which slot's active sprite has already played its faint animation. */
  faintDone: Record<string, boolean> = {};

  // --- per-turn volatiles (cleared at the start of each round) ---
  protectedSlots = new Map<string, string>();
  sideGuards: SideGuards = freshGuards();
  helpingHand = new Set<string>();
  redirector: Partial<Record<Side, Redirector>> = {};
  moved = new Set<string>();
  /**
   * Slots whose Pokémon flinched this turn (volatile, Gen 8: cleared at end
   * of turn). A flinched Pokémon that hasn't moved yet can't act.
   */
  flinches = new Set<string>();

  /** Max HP of a species at the simulator's level. */
  hp(dexId: number): number {
    return this.calc.hpStat(dexId);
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
    const encore = pos >= 0 ? this.encores[slotKey({ side, pos: pos as SlotPos })] : undefined;
    if (encore && encore.move !== move.showdownId) return 'battle.lock.encore';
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
    this.flinches = new Set();
    this.clearTurnVolatiles();
    this.isAnimating.set(false);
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
    // Debug-Kampf: nobody faints - a knock-out restores full HP instead.
    this.patchSlot(slot, { currentHp: this.debug && hp === 0 ? mon.maxHp : hp });
  }

  /** The Pokémon in `slot` uses up its item (berry eaten, gem spent …). */
  consumeItem(slot: Slot): void {
    this.patchSlot(slot, { item: null, itemRevealed: true });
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
  }
}
