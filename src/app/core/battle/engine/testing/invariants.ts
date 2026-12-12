import { Dex } from '@pkmn/sim';
import { Move, MOVE_LIBRARY } from '../../../models/move.model';
import {
  BattlePokemon,
  StatKey,
  freshBoosts,
  freshStatus,
} from '../../../models/pokemon.model';
import { randomNature } from '../../../models/nature.model';
import { defaultAbilityByDex } from '../../../models/ability.model';
import { germanSpeciesName } from '../../../models/species-names.de';
import { DamageCalcService } from '../../../services/damage-calc.service';
import { StatChangeService } from '../../../services/stat-change.service';
import { StatusService } from '../../../services/status.service';
import { BattleFormat, Side, Slot, positions, slotKey } from '../../battle-format';
import type { LogLine } from '../../log-line';
import { MOVE_DEX } from '../../move-dex';
import { pickNpcItem } from '../../npc-items';
import { BattleEngine } from '../battle-engine';
import { BattleState } from '../battle-state';
import { NpcController } from '../npc-controller';
import { BattlePresenter, HeadlessPresenter } from '../presenter';
import { seededRng } from '../rng';

/**
 * The L3 fuzz harness (`docs/battle-logic-check.md` §3): AI vs AI over random
 * NPC teams (both sides driven by {@link NpcController}), with the doc's
 * battle invariants checked after **every presenter event**, plus the
 * determinism invariant (the same seed replays the same log, line by line).
 *
 * Karma runs a small sample per format (`engine/fuzz.spec.ts`); the Node
 * runner `scripts/battle-fuzz.mjs` bundles this module for large runs
 * (10 000+ seeds) and prints every failing seed.
 */

/** Turn limit per L3: a battle must reach a result within this many rounds. */
export const FUZZ_TURN_LIMIT = 300;
/** Default party size per side (both formats; doubles needs at least 2). */
export const FUZZ_TEAM_SIZE = 3;
/** Seeds per format in the Karma sample (`fuzz.spec.ts`). */
export const FUZZ_SEEDS_PER_FORMAT = 50;

const BOOST_KEYS: StatKey[] = ['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion'];

// --- state invariants ------------------------------------------------------

/**
 * The doc's per-state invariants, checked after every event: HP bounds,
 * boost bounds, PP floor, sane active slots. Returns one message per
 * violation (empty = clean).
 */
export function checkStateInvariants(s: BattleState): string[] {
  const out: string[] = [];
  for (const side of ['player', 'opponent'] as const) {
    const team = s.teamOf(side);
    team.forEach((mon, idx) => {
      if (!Number.isInteger(mon.maxHp) || mon.maxHp <= 0) {
        out.push(`${side}[${idx}] max HP invalid: ${mon.maxHp}`);
      }
      if (!Number.isInteger(mon.currentHp) || mon.currentHp < 0 || mon.currentHp > mon.maxHp) {
        out.push(`${side}[${idx}] HP out of bounds: ${mon.currentHp}/${mon.maxHp}`);
      }
      for (const key of BOOST_KEYS) {
        const stage = mon.boosts[key];
        if (!Number.isInteger(stage) || stage < -6 || stage > 6) {
          out.push(`${side}[${idx}] boost ${key} out of -6..+6: ${stage}`);
        }
      }
    });
    const active = s.activeOf(side);
    if (active.length > positions(s.format()).length) {
      out.push(`${side} has ${active.length} active slots, format allows fewer`);
    }
    const seen = new Set<number>();
    for (const partyIdx of active) {
      if (partyIdx < 0) continue; // empty position
      if (partyIdx >= team.length) out.push(`${side} active index ${partyIdx} outside the party`);
      else if (seen.has(partyIdx)) out.push(`${side} party member ${partyIdx} active twice`);
      seen.add(partyIdx);
    }
  }
  // PP: only sides that track PP have entries, and they never go below 0.
  for (const [key, pp] of Object.entries(s.movePp())) {
    if (!Number.isInteger(pp) || pp < 0) out.push(`PP of ${key} below 0: ${pp}`);
  }
  return out;
}

// --- presenter wrapper ------------------------------------------------------

/**
 * Wraps a {@link BattlePresenter} and runs {@link checkStateInvariants} after
 * every call - the engine awaits presenter calls in order, so this checks
 * the doc's "after every event" points. `playMove` also asserts the acting
 * Pokémon is alive and the targeted one not fainted (a fainted Pokémon
 * never acts and is never targeted).
 */
export class InvariantPresenter implements BattlePresenter {
  constructor(
    private readonly inner: BattlePresenter,
    private readonly state: BattleState,
    private readonly violations: string[],
    /** Called after every event, e.g. to enforce a turn limit. */
    private readonly onEvent?: () => void,
  ) {}

  private after(event: string): void {
    for (const v of checkStateInvariants(this.state)) this.violations.push(`after ${event}: ${v}`);
    this.onEvent?.();
  }

  async wait(ms: number): Promise<void> {
    await this.inner.wait(ms);
    this.after(`wait(${ms})`);
  }

  moveSound(move: Move): void {
    this.inner.moveSound(move);
    this.after(`moveSound(${move.showdownId})`);
  }

  hitSound(effectiveness: number): void {
    this.inner.hitSound(effectiveness);
    this.after(`hitSound(${effectiveness})`);
  }

  cry(dexId: number, faint?: boolean): void {
    this.inner.cry(dexId, faint);
    this.after(`cry(${dexId})`);
  }

  stopMusic(): void {
    this.inner.stopMusic();
    this.after('stopMusic()');
  }

  async playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void> {
    const actor = this.state.monAt(user);
    if (!actor || actor.currentHp <= 0) {
      this.violations.push(`fainted ${slotKey(user)} used ${move.showdownId}`);
    }
    const victim = this.state.monAt(target);
    if (victim && victim.currentHp <= 0) {
      this.violations.push(`fainted ${slotKey(target)} targeted by ${move.showdownId}`);
    }
    await this.inner.playMove(move, user, target, phase);
    this.after(`playMove(${move.showdownId})`);
  }

  async hitFlash(slot: Slot, move: Move): Promise<void> {
    await this.inner.hitFlash(slot, move);
    this.after(`hitFlash(${slotKey(slot)})`);
  }

  async dodge(slot: Slot): Promise<void> {
    await this.inner.dodge(slot);
    this.after(`dodge(${slotKey(slot)})`);
  }

  async blownAway(slot: Slot): Promise<void> {
    await this.inner.blownAway(slot);
    this.after(`blownAway(${slotKey(slot)})`);
  }

  async protect(move: Move, user: Slot, foe: Slot): Promise<void> {
    await this.inner.protect(move, user, foe);
    this.after(`protect(${move.showdownId})`);
  }

  async guard(move: Move, slots: Slot[]): Promise<void> {
    await this.inner.guard(move, slots);
    this.after(`guard(${move.showdownId})`);
  }

  async blocked(slot: Slot): Promise<void> {
    await this.inner.blocked(slot);
    this.after(`blocked(${slotKey(slot)})`);
  }

  async useItem(itemId: string, slot: Slot | null): Promise<void> {
    await this.inner.useItem(itemId, slot);
    this.after(`useItem(${itemId})`);
  }

  async substitute(slot: Slot, swap: () => void): Promise<void> {
    await this.inner.substitute(slot, swap);
    this.after(`substitute(${slotKey(slot)})`);
  }

  async substituteFade(slot: Slot, swap: () => void): Promise<void> {
    await this.inner.substituteFade(slot, swap);
    this.after(`substituteFade(${slotKey(slot)})`);
  }

  hide(slots: Slot[]): void {
    this.inner.hide(slots);
    this.after('hide()');
  }

  async prepareSendOut(slot: Slot): Promise<void> {
    await this.inner.prepareSendOut(slot);
    this.after(`prepareSendOut(${slotKey(slot)})`);
  }

  async sendOut(slot: Slot): Promise<void> {
    await this.inner.sendOut(slot);
    this.after(`sendOut(${slotKey(slot)})`);
  }

  async recall(slot: Slot): Promise<void> {
    await this.inner.recall(slot);
    this.after(`recall(${slotKey(slot)})`);
  }

  async faint(slot: Slot): Promise<void> {
    await this.inner.faint(slot);
    this.after(`faint(${slotKey(slot)})`);
  }
}

// --- action ledger ----------------------------------------------------------

/**
 * The engine records every slot that acted this turn in `BattleState.moved`
 * (re-created at the start of each turn). This ledger installs a counting
 * set in its place: a slot added twice acted twice in one turn, and a slot
 * whose Pokémon was already settled as fainted (`faintDone`) acted while
 * fainted - both L3 violations.
 */
class ActionLedger extends Set<string> {
  constructor(
    private readonly state: BattleState,
    private readonly violations: string[],
  ) {
    super();
  }

  override add(key: string): this {
    if (this.has(key)) {
      this.violations.push(`${key} acted twice in turn ${this.state.turnCount}`);
    } else if (this.state.faintDone[key]) {
      this.violations.push(`${key} acted while fainted in turn ${this.state.turnCount}`);
    }
    return super.add(key);
  }
}

/** Watches `state.moved` for double actions and fainted actors (see {@link ActionLedger}). */
export function watchTurnActions(state: BattleState, violations: string[]): void {
  let current: ActionLedger | null = null;
  const install = (): ActionLedger => {
    current = new ActionLedger(state, violations);
    return current;
  };
  install();
  Object.defineProperty(state, 'moved', {
    configurable: true,
    get: () => current ?? install(),
    set: () => install(),
  });
}

// --- seeded random NPC teams ------------------------------------------------

/** Fields of @pkmn/sim's species data the typings don't expose (they exist at runtime). */
interface RawSpeciesExtra {
  nfe?: boolean;
  tags?: string[];
}

/** The last Gen 6 dex number (Volcanion): the app's species scope (CLAUDE.md). */
const MAX_GEN6_DEX = 721;

/** One rolled team member's moveset plus the battle-ready Pokémon. */
interface RolledMon {
  mon: BattlePokemon;
  moves: Move[];
}

/**
 * Mirrors the NPC team roll of `NpcTeamService` (fully evolved species, no
 * legendaries, strong attacks of at least 70 BP spread over types, at most
 * two curated status moves, a fitting held item, random nature) but drawn
 * from a seeded rng, so the same seed always rolls the same team.
 */
const FUZZ_AVOID = new Set([
  'hyperbeam', 'gigaimpact', 'blastburn', 'hydrocannon', 'frenzyplant', 'roaroftime',
  'razorwind', 'skullbash', 'skyattack', 'freezeshock', 'iceburn',
  'fly', 'dig', 'dive', 'bounce', 'solarbeam', 'shadowforce',
  'selfdestruct', 'explosion', 'focuspunch', 'lastresort',
]);
const FUZZ_STATUS_PICKS = [
  'shellsmash', 'quiverdance', 'dragondance', 'swordsdance', 'nastyplot', 'calmmind',
  'bulkup', 'coil', 'workup', 'growth', 'agility', 'rockpolish', 'honeclaws',
  'irondefense', 'amnesia', 'cosmicpower', 'meditate', 'sharpen',
  'roost', 'recover', 'softboiled', 'milkdrink', 'slackoff', 'healorder',
  'moonlight', 'morningsun', 'synthesis', 'rest',
  'spore', 'sleeppowder', 'lovelykiss', 'hypnosis', 'sing',
  'willowisp', 'thunderwave', 'toxic', 'glare', 'stunspore', 'poisonpowder', 'confuseray',
];
const MOVES_PER_MON = 5;
const MIN_DAMAGING = 3;

const MOVE_BY_ID = new Map(MOVE_LIBRARY.map((m) => [m.showdownId, m] as const));

interface PoolSpecies {
  num: number;
  id: string;
  types: string[];
}

let speciesCache: PoolSpecies[] | null = null;

/** Fully evolved, non-legendary base-forme species of the Gen 6 dex (deterministic order). */
function speciesPool(): PoolSpecies[] {
  if (speciesCache) return speciesCache;
  speciesCache = [];
  for (const sp of Dex.forGen(6).species.all()) {
    // Gen 1-6 base formes only: `species.all()` also serves later generations.
    if (sp.num < 1 || sp.num > MAX_GEN6_DEX || sp.forme) continue;
    const extra = sp as unknown as RawSpeciesExtra;
    if (extra.nfe) continue; // can still evolve
    if ((extra.tags ?? []).some((t) => /Legendary|Mythical/.test(t))) continue;
    speciesCache.push({ num: sp.num, id: sp.id, types: sp.types.map((t) => t.toLowerCase()) });
  }
  return speciesCache;
}

const learnsetCache = new Map<string, string[]>();

/** The species' move ids of the Gen 6 learnset (cached; `Dex.learnsets` is async). */
async function legalMoves(speciesId: string): Promise<string[]> {
  const cached = learnsetCache.get(speciesId);
  if (cached) return cached;
  const data = await Dex.forGen(6).learnsets.get(speciesId);
  const ids = data?.learnset ? Object.keys(data.learnset) : [];
  learnsetCache.set(speciesId, ids);
  return ids;
}

/** Fisher-Yates shuffle drawn from `rng` (never `Math.random`; determinism). */
function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Picks `n` attacks strongest-first but one per type until slots must be filled (coverage, like the NPC roll). */
function spreadByType(ranked: { id: string; type: string }[], n: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of ranked) {
    if (out.length >= n) break;
    if (seen.has(m.type)) continue;
    out.push(m.id);
    seen.add(m.type);
  }
  for (const m of ranked) {
    if (out.length >= n) break;
    if (!out.includes(m.id)) out.push(m.id);
  }
  return out;
}

/**
 * One species' five-move set: damaging moves with real Gen 8 base power
 * (via {@link MOVE_DEX}) scored by power × STAB × accuracy, plus up to two
 * status picks. Null when the species can't back {@link MIN_DAMAGING}
 * strong attacks.
 */
function buildMoveset(sp: PoolSpecies, legal: string[], rng: () => number): Move[] | null {
  const known = legal.filter((id) => MOVE_BY_ID.has(id));
  const damaging = known
    .map((id) => {
      const data = MOVE_DEX.moves.get(id);
      const move = MOVE_BY_ID.get(id)!;
      if (!data || data.category === 'Status' || data.basePower < 70 || FUZZ_AVOID.has(id)) {
        return null;
      }
      const stab = sp.types.includes(data.type.toLowerCase()) ? 1.5 : 1;
      const acc = typeof data.accuracy === 'number' ? data.accuracy / 100 : 1;
      return { id, type: data.type.toLowerCase(), score: data.basePower * stab * acc, move };
    })
    .filter((e): e is { id: string; type: string; score: number; move: Move } => e !== null)
    .sort((a, b) => b.score - a.score);
  if (damaging.length < MIN_DAMAGING) return null;

  const status = FUZZ_STATUS_PICKS.filter((id) => known.includes(id));
  const want = [0, 1, 1, 2][Math.floor(rng() * 4)];
  const statusCount = Math.min(2, status.length, Math.max(MOVES_PER_MON - damaging.length, want));
  const attackIds = spreadByType(damaging, MOVES_PER_MON - statusCount);
  return [...attackIds, ...status.slice(0, statusCount)].map((id) => MOVE_BY_ID.get(id)!);
}

/** Rolls one random NPC team of `size` battle-ready Pokémon (deterministic for a seeded rng). */
export async function rollFuzzTeam(
  rng: () => number,
  size: number,
  calc: DamageCalcService,
): Promise<RolledMon[]> {
  const team: RolledMon[] = [];
  const taken = new Set<string>();
  for (const sp of shuffled(speciesPool(), rng)) {
    if (team.length >= size) break;
    const moves = buildMoveset(sp, await legalMoves(sp.id), rng);
    if (!moves) continue;
    const item = pickNpcItem(
      { types: sp.types, stats: calc.statLine(sp.num), moves, fullyEvolved: true, speciesId: sp.id },
      taken,
      rng,
    );
    if (item) taken.add(item);
    const maxHp = calc.hpStat(sp.num);
    team.push({
      mon: {
        dexId: sp.num,
        name: germanSpeciesName(sp.num),
        maxHp,
        currentHp: maxHp,
        types: sp.types,
        status: freshStatus(),
        item,
        itemRevealed: false,
        ability: defaultAbilityByDex(sp.num),
        abilityRevealed: false,
        nature: randomNature(rng),
        boosts: freshBoosts(),
      },
      moves,
    });
  }
  if (team.length < size) {
    throw new Error(`rollFuzzTeam: only ${team.length} of ${size} Pokémon could be rolled`);
  }
  return team.slice(0, size);
}

// --- the fuzz battle --------------------------------------------------------

/** One fuzz battle to run; {@link runFuzzBattle} does the rest. */
export interface FuzzOptions {
  /** Names the battle's rng and team rolls (`seed`, `seed:player`, `seed:opponent`). */
  seed: string;
  format: BattleFormat;
  /** Default {@link FUZZ_TEAM_SIZE}. */
  teamSize?: number;
  /** Default {@link FUZZ_TURN_LIMIT}; reaching it forfeits the battle (recorded, not a violation). */
  turnLimit?: number;
  /** Replay the seed and compare the log (determinism invariant). */
  determinism?: boolean;
}

/** Everything a fuzz run found: the battle's log, result and every invariant violation. */
export interface FuzzResult {
  seed: string;
  format: BattleFormat;
  outcome: 'win' | 'loss' | null;
  turns: number;
  /** True when the turn limit ended the battle (a forfeit with a defined result). */
  timedOut: boolean;
  /** The whole battle log, one JSON line per entry (compare for determinism). */
  log: string[];
  /** Every invariant violation, with context; empty = clean. */
  violations: string[];
  /** Null when determinism wasn't checked; true when the replay diverged. */
  replayDiverged: boolean | null;
}

/** Captures every log line (serialized) the battle writes, in order. */
function captureLog(state: BattleState): string[] {
  const lines: string[] = [];
  const set = state.log.set.bind(state.log);
  Object.defineProperty(state.log, 'set', {
    configurable: true,
    value: (line: LogLine | null) => {
      lines.push(JSON.stringify(line));
      set(line);
    },
  });
  return lines;
}

/** Plays one battle: random teams from the seed, AI on both sides, invariants after every event. */
async function playOnce(opts: FuzzOptions): Promise<FuzzResult> {
  const calc = new DamageCalcService();
  const size = opts.teamSize ?? FUZZ_TEAM_SIZE;
  const limit = opts.turnLimit ?? FUZZ_TURN_LIMIT;
  const player = await rollFuzzTeam(seededRng(`${opts.seed}:player`), size, calc);
  const opponent = await rollFuzzTeam(seededRng(`${opts.seed}:opponent`), size, calc);

  const state = new BattleState(calc);
  const violations: string[] = [];
  const timedOut = { value: false };
  const presenter = new InvariantPresenter(new HeadlessPresenter(), state, violations, () => {
    // Turn limit: the battle ends with a defined result (a forfeit) instead of hanging forever.
    if (timedOut.value || state.turnCount < limit || state.phase() !== 'fight') return;
    timedOut.value = true;
    engine.forfeit('player');
  });

  const engine = new BattleEngine(
    state,
    presenter,
    {
      player: new NpcController(state, calc, 'player', async () => {}),
      opponent: new NpcController(state, calc, 'opponent', async () => {}),
    },
    calc,
    new StatusService(),
    new StatChangeService(),
  );

  watchTurnActions(state, violations);
  const log = captureLog(state);

  state.format.set(opts.format);
  state.playerTeam.set(player.map((m) => m.mon));
  state.opponentTeam.set(opponent.map((m) => m.mon));
  state.playerMovesets.set(player.map((m) => m.moves));
  state.opponentMovesets.set(opponent.map((m) => m.moves));
  state.activePlayer.set(state.initialActive(size));
  state.activeOpponent.set(state.initialActive(size));
  state.reseed(opts.seed);

  state.phase.set('fight');
  await engine.run();
  return {
    seed: opts.seed,
    format: opts.format,
    outcome: state.outcome(),
    turns: state.turnCount,
    timedOut: timedOut.value,
    log,
    violations,
    replayDiverged: null,
  };
}

/**
 * Runs one L3 fuzz battle (and, with `determinism`, a full replay of the
 * same seed). Failing seeds reproduce exactly: the same options always
 * rebuild the same teams and the same battle.
 */
export async function runFuzzBattle(opts: FuzzOptions): Promise<FuzzResult> {
  const first = await playOnce(opts);
  if (!opts.determinism) return first;
  const second = await playOnce(opts);
  const diverged =
    first.outcome !== second.outcome ||
    first.turns !== second.turns ||
    first.log.length !== second.log.length ||
    first.log.some((line, i) => line !== second.log[i]);
  if (diverged) {
    first.violations.push(
      `determinism: seed ${opts.seed} diverged on replay (outcome ${first.outcome}/${second.outcome}, turns ${first.turns}/${second.turns}, log lines ${first.log.length}/${second.log.length})`,
    );
  }
  return { ...first, replayDiverged: diverged };
}
