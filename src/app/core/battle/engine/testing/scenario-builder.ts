import { Dex } from '@pkmn/sim';
import { Move, MOVE_LIBRARY } from '../../../models/move.model';
import { AbilityId, defaultAbilityByDex } from '../../../models/ability.model';
import type { NatureId } from '../../../models/nature.model';
import { germanSpeciesName } from '../../../models/species-names.de';
import {
  BattlePokemon,
  Boosts,
  StatusState,
  freshBoosts,
  freshStatus,
} from '../../../models/pokemon.model';
import { DamageCalcService } from '../../../services/damage-calc.service';
import { StatChangeService } from '../../../services/stat-change.service';
import { StatusService } from '../../../services/status.service';
import { BattleFormat, Side, Slot } from '../../battle-format';
import { LogLine } from '../../log-line';
import { BattleEngine } from '../battle-engine';
import { BattleState } from '../battle-state';
import { Command, CommandRequest, STRUGGLE_MOVE, SideController, usableMoves } from '../controller';
import { HeadlessPresenter } from '../presenter';
import { ScriptedRng } from './scripted-rng';

/**
 * Scenario test helpers (L2 in `docs/battle-logic-check.md` §3): a builder that
 * assembles a scripted headless battle - exact species, movesets, items,
 * natures, HP, boosts and status per side, singles or doubles, a command
 * script per turn and either a fixed seed or a fully scripted rng - and hands
 * back a ready {@link BattleEngine} + {@link BattleState}.
 */

/** One Pokémon of a scenario party, turned into a {@link BattlePokemon}. */
export interface MonSpec {
  /** National dex number; stats and types come from the Gen 6 dex data. */
  dexId: number;
  /** Display name; defaults to the canonical German species name. */
  name?: string;
  /** Types; default from the dex data. Lowercase, like the engine expects. */
  types?: string[];
  /** Showdown move ids (the `MOVE_LIBRARY` `showdownId`); at least one. */
  moves: string[];
  /** Held item id; null / omitted = none. */
  item?: string | null;
  /** Ability id; default the species' slot-1 ability. */
  ability?: AbilityId;
  /** Nature id; omitted = neutral. */
  nature?: NatureId;
  /** Max HP override; default the species' real level-100 HP. */
  maxHp?: number;
  /** Starting HP; default full. */
  currentHp?: number;
  /** Stat stages on top of the fresh 0 line. */
  boosts?: Partial<Boosts>;
  /** Status on top of the fresh (healthy) state, e.g. `{ major: 'brn' }`. */
  status?: Partial<StatusState>;
}

/**
 * One side's party and its command script: one entry per turn, each answering
 * the request of every position that asks. A turn without a script entry
 * plays the position's first usable move (the `ScriptedPlayer` pattern of the
 * engine specs); an empty `moves` option list never happens (requests only
 * cover living, unlocked positions).
 */
export interface SideSpec {
  mons: MonSpec[];
  /** One command answer per turn; missing turns fall back to the first usable move. */
  script?: ((req: CommandRequest) => Command)[];
  /** Which reserve a switch-out picks (replacement or Baton Pass); default the first. */
  pick?: (options: number[]) => number;
}

/** A scripted command for one turn of a {@link SideSpec} script. */
export type ScriptedCommand = (req: CommandRequest) => Command;

/** A ready-to-run scripted battle with everything the assertions need. */
export interface Scenario {
  readonly engine: BattleEngine;
  readonly state: BattleState;
  readonly presenter: HeadlessPresenter;
  /** Both scripted sides, keyed by side; their `requests` / `picks` records the flow. */
  readonly sides: Record<Side, ScriptedSide>;
  /** The scripted rng, or null when the scenario runs on a seed. */
  readonly rng: ScriptedRng | null;
  /** i18n keys of every log line written during {@link Scenario.run}, in order. */
  readonly logKeys: string[];
  /** Set the phase to `fight` and play the battle out; the outcome, or null while undecided. */
  run(): Promise<'win' | 'loss' | null>;
  /** {@link ScriptedRng.assertExhausted} on the scenario's rng; a no-op when seeded. */
  assertRngExhausted(): void;
}

/**
 * A side that plays a {@link SideSpec} script, records every command request
 * and answers replacement / Baton Pass picks with the spec's `pick`. The
 * engine specs' `ScriptedPlayer`, lifted into the shared test helpers.
 */
export class ScriptedSide implements SideController {
  readonly requests: CommandRequest[][] = [];
  readonly picks: { kind: 'replace' | 'baton' | 'pivot'; slot: Slot; options: number[] }[] = [];

  constructor(
    private readonly script: ScriptedCommand[] = [],
    private readonly pick: (options: number[]) => number = (o) => o[0],
  ) {}

  async chooseCommands(reqs: CommandRequest[]): Promise<(Command | null)[]> {
    this.requests.push(reqs);
    const turn = this.script.shift();
    const cmds: (Command | null)[] = [];
    for (const r of reqs) {
      // Default answer: the first usable move (Struggle when nothing is usable).
      cmds[r.slot.pos] = turn ? turn(r) : { kind: 'move', move: usableMoves(r)[0]?.move ?? STRUGGLE_MOVE, target: null };
    }
    return cmds;
  }

  async chooseReplacement(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ kind: 'replace', slot, options });
    return this.pick(options);
  }

  async chooseBatonTaker(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ kind: 'baton', slot, options });
    return this.pick(options);
  }

  async choosePivotTaker(slot: Slot, options: number[]): Promise<number> {
    this.picks.push({ kind: 'pivot', slot, options });
    return this.pick(options);
  }
}

/**
 * A scripted move command: `useMove('tackle')`. The target may be a fixed
 * `Slot`, null (the engine's default foe) or a function of the request - in
 * doubles, one script entry answers every position, so
 * `useMove('tackle', (req) => ({ side: 'opponent', pos: req.slot.pos }))`
 * lets each position aim at its opposite number.
 */
export function useMove(
  moveId: string,
  target: Slot | null | ((req: CommandRequest) => Slot | null) = null,
): ScriptedCommand {
  const move = libraryMove(moveId);
  return (req) => ({ kind: 'move', move, target: typeof target === 'function' ? target(req) : target });
}

/** A scripted switch command to party index `partyIdx` (must be on the request's bench). */
export function switchTo(partyIdx: number): ScriptedCommand {
  return () => ({ kind: 'switch', to: partyIdx });
}

/**
 * The i18n keys of a log line, flattening `join` lines (and nested params), so
 * scenarios assert on keys instead of localized text. Same helper the engine
 * specs define locally.
 */
export function logKeysOf(line: LogLine | null | undefined): string[] {
  if (!line) return [];
  if ('join' in line) return line.join.flatMap(logKeysOf);
  return [line.key];
}

/** Resolves a showdown move id from `MOVE_LIBRARY`; unknown ids fail the test loudly. */
function libraryMove(moveId: string): Move {
  const move = MOVE_LIBRARY.find((m) => m.showdownId === moveId);
  if (!move) throw new Error(`ScenarioBuilder: move "${moveId}" is not in MOVE_LIBRARY`);
  return move;
}

/** Species types by dex number, from the Gen 6 dex data (base formes preferred, like `DamageCalcService`). */
const TYPES_BY_DEX = new Map<number, string[]>();
for (const species of Dex.forGen(6).species.all()) {
  if (species.num < 1) continue;
  if (!species.forme || !TYPES_BY_DEX.has(species.num)) {
    TYPES_BY_DEX.set(species.num, species.types.map((t) => t.toLowerCase()));
  }
}

/**
 * Builds a {@link Scenario}: fluent config, then `build()` wires a
 * `BattleState` + `BattleEngine` with a `HeadlessPresenter` and both sides'
 * {@link ScriptedSide} controllers.
 *
 * ```ts
 * const scenario = new ScenarioBuilder()
 *   .singles()
 *   .rng(0.4, 0.6, 0.9, 0.9, 0.5)   // every roll the battle will draw
 *   .side('player', { mons: [{ dexId: 6, moves: ['tackle'] }], script: [useMove('tackle')] })
 *   .side('opponent', { mons: [{ dexId: 3, moves: ['vinewhip'] }] })
 *   .build();
 * await scenario.run();
 * scenario.assertRngExhausted();
 * ```
 */
export class ScenarioBuilder {
  private format: BattleFormat = 'singles';
  private seedValue: string | null = null;
  private rngValues: number[] | null = null;
  private calcService: DamageCalcService | null = null;
  private readonly sideSpecs: Partial<Record<Side, SideSpec>> = {};

  /** Singles (the default). */
  singles(): this {
    this.format = 'singles';
    return this;
  }

  /** Doubles: both parties need at least two Pokémon. */
  doubles(): this {
    this.format = 'doubles';
    return this;
  }

  /** Run on a deterministic seed instead of a scripted rng (mutually exclusive with {@link rng}). */
  seed(seed: string): this {
    this.seedValue = seed;
    this.rngValues = null;
    return this;
  }

  /** Run on a {@link ScriptedRng} with these values, in draw order (mutually exclusive with {@link seed}). */
  rng(...values: number[]): this {
    this.rngValues = values;
    this.seedValue = null;
    return this;
  }

  /** Share a damage calc (its caches) across several scenarios; default a fresh one. */
  calc(calc: DamageCalcService): this {
    this.calcService = calc;
    return this;
  }

  /** One side's party and command script. */
  side(side: Side, spec: SideSpec): this {
    this.sideSpecs[side] = spec;
    return this;
  }

  /** Shortcut for `side('player', spec)`. */
  player(spec: SideSpec): this {
    return this.side('player', spec);
  }

  /** Shortcut for `side('opponent', spec)`. */
  opponent(spec: SideSpec): this {
    return this.side('opponent', spec);
  }

  build(): Scenario {
    const player = this.sideSpecs.player;
    const opponent = this.sideSpecs.opponent;
    if (!player?.mons.length || !opponent?.mons.length) {
      throw new Error('ScenarioBuilder: both sides need at least one Pokémon');
    }
    const slots = this.format === 'doubles' ? 2 : 1;
    for (const [side, spec] of [['player', player], ['opponent', opponent]] as const) {
      if (spec.mons.length < slots) {
        throw new Error(`ScenarioBuilder: ${side} needs ${slots} Pokémon for ${this.format}`);
      }
    }
    for (const spec of [player, opponent]) {
      for (const mon of spec.mons) {
        if (!mon.moves.length) throw new Error(`ScenarioBuilder: ${mon.dexId} needs at least one move`);
        mon.moves.forEach((id) => libraryMove(id));
      }
    }

    const calc = this.calcService ?? new DamageCalcService();
    const state = new BattleState(calc);
    const presenter = new HeadlessPresenter();
    const sides: Record<Side, ScriptedSide> = {
      player: new ScriptedSide(player.script ?? [], player.pick),
      opponent: new ScriptedSide(opponent.script ?? [], opponent.pick),
    };
    const engine = new BattleEngine(
      state,
      presenter,
      sides,
      calc,
      new StatusService(),
      new StatChangeService(),
    );

    state.format.set(this.format);
    state.playerTeam.set(player.mons.map((mon) => this.buildMon(mon, calc)));
    state.opponentTeam.set(opponent.mons.map((mon) => this.buildMon(mon, calc)));
    state.playerMovesets.set(player.mons.map((mon) => mon.moves.map(libraryMove)));
    state.opponentMovesets.set(opponent.mons.map((mon) => mon.moves.map(libraryMove)));
    state.activePlayer.set(state.initialActive(state.playerTeam().length));
    state.activeOpponent.set(state.initialActive(state.opponentTeam().length));

    const rng = this.rngValues ? new ScriptedRng(this.rngValues) : null;
    if (rng) state.rng = rng.rng;
    else state.reseed(this.seedValue ?? 'scenario');

    const logKeys: string[] = [];
    const set = state.log.set.bind(state.log);
    Object.defineProperty(state.log, 'set', {
      value: (line: LogLine | null) => {
        logKeys.push(...logKeysOf(line));
        set(line);
      },
    });

    return {
      engine,
      state,
      presenter,
      sides,
      rng,
      logKeys,
      async run(): Promise<'win' | 'loss' | null> {
        state.phase.set('fight');
        await engine.run();
        return state.outcome();
      },
      assertRngExhausted(): void {
        rng?.assertExhausted();
      },
    };
  }

  /** A {@link MonSpec} into a battle-ready Pokémon: real stats from the dex data, the rest from the spec. */
  private buildMon(spec: MonSpec, calc: DamageCalcService): BattlePokemon {
    const types = spec.types ?? TYPES_BY_DEX.get(spec.dexId);
    if (!types) throw new Error(`ScenarioBuilder: unknown dex id ${spec.dexId}`);
    const maxHp = spec.maxHp ?? calc.hpStat(spec.dexId);
    return {
      dexId: spec.dexId,
      name: spec.name ?? germanSpeciesName(spec.dexId),
      maxHp,
      currentHp: spec.currentHp ?? maxHp,
      types,
      status: { ...freshStatus(), ...spec.status },
      item: spec.item ?? null,
      itemRevealed: false,
      ability: spec.ability ?? defaultAbilityByDex(spec.dexId),
      abilityRevealed: false,
      ...(spec.nature ? { nature: spec.nature } : {}),
      boosts: { ...freshBoosts(), ...spec.boosts },
    };
  }
}
