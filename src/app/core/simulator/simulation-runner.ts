import { toBattlePokemon } from '../models/battle-pokemon';
import { MOVE_LIBRARY, type Move } from '../models/move.model';
import { freshStatus, type BattlePokemon } from '../models/pokemon.model';
import { speciesAbilitiesByDex } from '../models/ability.model';
import type { RunMon } from '../models/trainer-run.model';
import type { RunRecoveryRules } from '../models/run-recovery-rules.model';
import { positions, type Side, type Slot } from '../battle/battle-format';
import { Bag } from '../battle/bag';
import { BattleEngine } from '../battle/engine/battle-engine';
import { BattleState } from '../battle/engine/battle-state';
import { NpcController } from '../battle/engine/npc-controller';
import type { BattlePresenter } from '../battle/engine/presenter';
import { DamageCalcService } from '../services/damage-calc.service';
import { StatChangeService } from '../services/stat-change.service';
import { StatusService } from '../services/status.service';
import type { RunCarry } from '../services/run-progress.service';
import type { FightRecord, SimulationStatsCollector } from './simulation-stats';
import type { SimOpponent, SimPlan, SimRunOutcome, SimVariant } from './simulation.model';

const MOVE_BY_ID = new Map(MOVE_LIBRARY.map((m) => [m.showdownId, m] as const));
const NO_WAIT = async (): Promise<void> => {};

/** Moves of a stored party slot, resolved against MOVE_LIBRARY (unknown ids dropped). */
function movesOf(ids: readonly string[]): Move[] {
  return ids.map((id) => MOVE_BY_ID.get(id)).filter((m): m is Move => m !== undefined);
}

/**
 * A headless presenter that also keeps the books for the report: which of
 * the player's Pokémon used which move and who landed the last hit on each
 * Pokémon (credited with the K.O. when it faints). It enforces the turn
 * limit, like the fuzz harness: reaching it ends the battle as a draw.
 */
class RecordingPresenter implements BattlePresenter {
  /** Uses per player party index → move id → count. */
  readonly moveUses: Record<string, number>[] = [];
  /** K.O.s per player party index. */
  readonly kos: number[] = [];
  timedOut = false;

  private actor: Slot | null = null;
  /** Last attacker's party index per victim, keyed "<side>:<party index>". */
  private readonly lastHitBy = new Map<string, number>();

  constructor(
    private readonly state: BattleState,
    private readonly turnLimit: number,
    private readonly onLimit: () => void,
  ) {}

  async wait(): Promise<void> {
    const s = this.state;
    if (!this.timedOut && s.turnCount >= this.turnLimit && s.phase() === 'fight') {
      this.timedOut = true;
      this.onLimit();
    }
  }

  async playMove(move: Move, user: Slot, target: Slot, phase?: 'charge' | 'release'): Promise<void> {
    this.actor = user;
    if (user.side === 'player' && phase !== 'charge') {
      const idx = this.state.partyIdxAt(user);
      if (idx >= 0) {
        const uses = (this.moveUses[idx] ??= {});
        uses[move.showdownId] = (uses[move.showdownId] ?? 0) + 1;
      }
    }
    this.markHit(target);
  }

  async hitFlash(slot: Slot, _move: Move): Promise<void> {
    this.markHit(slot);
  }

  async faint(slot: Slot): Promise<void> {
    if (slot.side !== 'opponent') return;
    const victim = this.state.partyIdxAt(slot);
    const by = this.lastHitBy.get(`opponent:${victim}`);
    if (by !== undefined && by >= 0) this.kos[by] = (this.kos[by] ?? 0) + 1;
  }

  moveSound(): void {}
  hitSound(): void {}
  cry(): void {}
  stopMusic(): void {}
  async dodge(): Promise<void> {}
  async blownAway(): Promise<void> {}
  async protect(): Promise<void> {}
  async guard(): Promise<void> {}
  async blocked(): Promise<void> {}
  async useItem(): Promise<void> {}
  async substitute(_slot: Slot, swap: () => void): Promise<void> {
    swap();
  }
  async substituteFade(_slot: Slot, swap: () => void): Promise<void> {
    swap();
  }
  hide(): void {}
  async prepareSendOut(): Promise<void> {}
  async sendOut(): Promise<void> {}
  async recall(): Promise<void> {}

  /** The current actor hit `slot` (only foes count: the player's hits on the opponent and vice versa). */
  private markHit(slot: Slot): void {
    const actor = this.actor;
    if (!actor || actor.side === slot.side) return;
    const victim = this.state.partyIdxAt(slot);
    if (victim < 0) return;
    this.lastHitBy.set(`${slot.side}:${victim}`, this.state.partyIdxAt(actor));
  }
}

/** One played fight: the record for the statistics plus the party state for the next fight. */
interface PlayedFight {
  record: FightRecord;
  team: BattlePokemon[];
  pp: Record<string, number>;
}

/**
 * Plays the runs of a {@link SimPlan}: every fight AI against AI (the
 * player's side driven by the same {@link NpcController} as the trainers),
 * HP / status / PP carried between fights as the plan's recovery rules say,
 * and the first lost fight ends the run. Pure and Angular-free, so the web
 * worker and the unit tests run exactly the same code.
 */
export class SimulationRunner {
  private readonly calc = new DamageCalcService();
  private readonly status = new StatusService();
  private readonly statChange = new StatChangeService();

  constructor(private readonly plan: SimPlan) {}

  /** Plays run `index` and adds its fights and outcome to `stats`. */
  async playRun(index: number, stats: SimulationStatsCollector): Promise<SimRunOutcome> {
    const plan = this.plan;
    const variant = plan.variants[index % plan.variants.length];
    let carry: RunCarry | null = null;
    let outcome: SimRunOutcome = 'w';
    for (let k = 0; k < variant.fights.length; k++) {
      const played = await this.playFight(variant, variant.fights[k], carry, `${plan.seed}:${index}:${k}`);
      played.record.stage = k;
      stats.recordFight(played.record);
      if (played.record.outcome !== 'win') {
        outcome = played.record.outcome === 'timeout' ? 't' : 'l';
        break;
      }
      carry = nextCarry(played.team, played.pp, plan.rules.recovery);
    }
    stats.recordRun(outcome);
    return outcome;
  }

  /** One fight of a run, from the carried party state (null = fresh party). */
  private async playFight(
    variant: SimVariant,
    opponent: SimOpponent,
    carry: RunCarry | null,
    seed: string,
  ): Promise<PlayedFight> {
    const plan = this.plan;
    const calc = this.calc;
    const state = new BattleState(calc);
    state.reseed(seed);
    state.format.set(plan.format);

    const hp = (d: number) => calc.hpStat(d);
    let player = variant.player.map((m) => toBattlePokemon(m, hp));
    if (carry) player = applyCarry(player, carry);
    // An NPC's missing ability is rolled with the battle rng, like the battle screen does.
    const foes = opponent.team.map((m) =>
      toBattlePokemon({ ...m, ability: m.ability ?? rollAbility(m.speciesNum, state.rng) }, hp),
    );
    state.playerTeam.set(player);
    state.playerMovesets.set(variant.player.map((m) => movesOf(m.moves)));
    state.opponentTeam.set(foes);
    state.opponentMovesets.set(opponent.team.map((m) => movesOf(m.moves)));
    state.activePlayer.set(leads(player, plan.format));
    state.activeOpponent.set(leads(foes, plan.format));
    state.movePp.set(carry ? { ...carry.pp } : {});
    state.ppSides = { player: true, opponent: false };
    state.maxItemUses = plan.rules.maxItemUses;
    if (plan.rules.playerBag) state.setBag('player', 0, Bag.from(plan.rules.playerBag));
    if (opponent.bag) state.setBag('opponent', 0, Bag.from(opponent.bag));
    state.npcNameOverride.set(opponent.name);

    let engine: BattleEngine | null = null;
    const presenter = new RecordingPresenter(state, plan.turnLimit, () => engine?.forfeit('player'));
    const controller = (side: Side, items: boolean) => new NpcController(state, calc, side, NO_WAIT, items);
    engine = new BattleEngine(
      state,
      presenter,
      {
        player: controller('player', !!plan.rules.playerBag),
        opponent: controller('opponent', !!opponent.bag),
      },
      calc,
      this.status,
      this.statChange,
    );

    state.phase.set('fight');
    await engine.run();

    const team = state.playerTeam();
    const outcome = presenter.timedOut ? 'timeout' : state.outcome() === 'win' ? 'win' : 'loss';
    return {
      record: {
        stage: 0,
        outcome,
        turns: state.turnCount,
        player: team.map((p, i) => ({
          dexId: p.dexId,
          hpFraction: p.maxHp > 0 ? Math.max(0, p.currentHp) / p.maxHp : 0,
          fainted: p.currentHp <= 0,
          kos: presenter.kos[i] ?? 0,
          moves: presenter.moveUses[i] ?? {},
        })),
        opponents: state.opponentTeam().map((p) => ({ dexId: p.dexId, fainted: p.currentHp <= 0 })),
      },
      team,
      pp: state.movePp(),
    };
  }
}

/** Leads per position: the first party members still standing (a carried party may have fainted ones). */
export function leads(team: readonly BattlePokemon[], format: SimPlan['format']): number[] {
  const alive = team.map((p, i) => (p.currentHp > 0 ? i : -1)).filter((i) => i >= 0);
  return positions(format).map((p) => alive[p] ?? -1);
}

/** One of the species' ability slots, drawn from the battle rng. */
function rollAbility(speciesNum: number, rng: () => number): RunMon['ability'] {
  const abilities = speciesAbilitiesByDex(speciesNum);
  return abilities.length ? abilities[Math.floor(rng() * abilities.length)] : undefined;
}

/**
 * What survives a won fight under the run's recovery rules (same rules as
 * `RunProgressService`): status, PP and HP each carried or restored; fainted
 * Pokémon revived to full or left fainted.
 */
export function nextCarry(
  team: readonly BattlePokemon[],
  pp: Record<string, number>,
  rules: RunRecoveryRules,
): RunCarry {
  const status = team.map((p) =>
    rules.status === 'carry' && p.currentHp > 0
      ? { major: p.status.major, toxicTurns: p.status.toxicTurns, sleepTurns: p.status.sleepTurns }
      : { major: null, toxicTurns: 0, sleepTurns: 0 },
  );
  const out: RunCarry = { status, pp: rules.pp === 'carry' ? { ...pp } : {} };
  if (rules.hp === 'carry') {
    out.hp = team.map((p) => {
      const hp = Math.max(0, p.currentHp);
      return hp <= 0 && rules.fainted === 'revive' ? null : hp;
    });
  }
  return out;
}

/** A fresh party with a carry applied (HP, major status). PP go into `movePp`. */
export function applyCarry(team: BattlePokemon[], carry: RunCarry): BattlePokemon[] {
  return team.map((p, i) => {
    const hp = carry.hp?.[i];
    const currentHp = hp === undefined || hp === null ? p.currentHp : Math.max(0, Math.min(p.maxHp, Math.floor(hp)));
    return { ...p, currentHp, status: { ...freshStatus(), ...(carry.status[i] ?? {}) } };
  });
}
