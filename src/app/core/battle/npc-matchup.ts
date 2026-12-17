import type { Move } from '../models/move.model';
import type { BattlePokemon } from '../models/pokemon.model';
import type { FieldView, Side } from './battle-format';
import type { WeatherKind } from './weather';
import { defenseMods, hasPowerHerb, offenseMods } from './item-effects';
import { abilityDefenseMods, abilityOffenseMods } from './ability-effects';
import { orderSpeed, terrainPowerMult } from './field-effects';
import { isKnockOffMove, knockOffPowerMult } from './item-disruption';
import type { AiCalc } from './npc-ai';

/** The slice of DamageCalcService the matchup estimate needs (DamageCalcService fits it). */
export interface MatchupCalc extends AiCalc {
  hitChance(move: Move, attacker: BattlePokemon, defender: BattlePokemon, weather?: WeatherKind | null): number;
  calculateDamage(
    attacker: BattlePokemon,
    defender: BattlePokemon,
    move: Move,
    mods?: object,
    randomFactor?: number,
  ): number;
  effectiveSpeed(mon: BattlePokemon, weather?: WeatherKind | null): number;
  movePriority(move: Move): number;
  multihit(move: Move): number | [number, number] | undefined;
  isChargeMove(move: Move): boolean;
  needsRecharge(move: Move): boolean;
}

/** The field state the estimate reads: format / terrain / Trick Room / Tailwind plus the weather. */
export interface MatchupField {
  field: FieldView;
  weather: WeatherKind | null;
}

/** One Pokémon as the estimate sees it: the mon, its side and its moves. */
export interface MatchupMon {
  mon: BattlePokemon;
  side: Side;
  moves: Move[];
}

/** What one move is expected to do to one defender. */
export interface HitEstimate {
  move: Move;
  /** Damage with the lowest roll (0.85), all hits, if it connects. */
  min: number;
  /** Damage with the highest roll, all hits, if it connects. */
  max: number;
  /** Expected damage per turn: mean roll × hit chance (halved for charge / recharge moves). */
  expected: number;
  /** Chance that the move connects. */
  chance: number;
  priority: number;
  /** A two-turn move (Solar Beam, Fly …): it cannot land this turn. */
  charges: boolean;
}

/** One side of a duel between a Pokémon and the foes in front of it. */
export interface DuelEstimate {
  /** Turns the Pokémon needs to KO its easiest target (capped at {@link DUEL_TURN_CAP}). */
  turnsToWin: number;
  /** Turns the foes need to KO the Pokémon (capped at {@link DUEL_TURN_CAP}). */
  turnsToLose: number;
  /** The Pokémon acts before that target (Speed order, priority of the best moves). */
  movesFirst: boolean;
  /**
   * The duel's balance: turns to lose minus turns to win, ±0.5 for acting
   * first / second. Positive = the Pokémon is expected to win the exchange.
   */
  advantage: number;
  /** Chance (0-1) to KO some foe with its best move this very turn. */
  koChance: number;
  /** Chance (0-1) that the foes' best moves KO it this turn. */
  koRisk: number;
}

/** Longer duels than this count as "never": a wall and a non-damaging set look alike. */
export const DUEL_TURN_CAP = 6;

/** Fixed damage at level 100 (Seismic Toss, Night Shade deal the user's level). */
const LEVEL_DAMAGE = new Set(['seismictoss', 'nightshade']);
/** Mean hit count of a 2-5 hit move (Gen 5+: 35/35/15/15 %). */
const MEAN_2_TO_5_HITS = 3.1;
const MIN_ROLL = 0.85;

/**
 * Rough, deterministic matchup maths for the NPC: how much a move is
 * expected to deal (the real damage formula with item, ability, terrain and
 * weather modifiers, the hit chance and multi-hit counts), who acts first,
 * and how a duel between a Pokémon and the foes in front of it plays out in
 * turns. No rng: the same battle state always gives the same estimate.
 */
export class MatchupEstimator {
  constructor(
    private readonly calc: MatchupCalc,
    private readonly env: MatchupField,
  ) {}

  /** What `move` is expected to do from `attacker` onto `defender` (zeros for status moves and immunities). */
  hit(attacker: BattlePokemon, defender: BattlePokemon, move: Move): HitEstimate {
    const calc = this.calc;
    const priority = calc.movePriority(move);
    // Power Herb fires a two-turn move at once.
    const charges = calc.isChargeMove(move) && !hasPowerHerb(attacker);
    const none: HitEstimate = { move, min: 0, max: 0, expected: 0, chance: 0, priority, charges };
    if (calc.isStatusMove(move)) return none;
    const eff = calc.effectiveness(move, defender);
    if (eff === 0) return none;
    if (defenseMods(defender, move, eff).immune || abilityDefenseMods(defender, move, eff).immune) return none;

    let roll: (factor: number) => number;
    if (LEVEL_DAMAGE.has(move.showdownId)) {
      roll = () => 100;
    } else {
      if (calc.basePower(move) <= 0) return none;
      const om = offenseMods(attacker, move, eff);
      const am = abilityOffenseMods(attacker, move, eff);
      const dm = defenseMods(defender, move, eff);
      const adm = abilityDefenseMods(defender, move, eff);
      const terrain = terrainPowerMult(this.env.field.terrain ?? null, move, attacker, defender);
      const knockOff = isKnockOffMove(move) ? knockOffPowerMult(defender) : 1;
      const mods = {
        powerMult: om.powerMult * am.powerMult * terrain * knockOff,
        atkStatMult: om.atkStatMult * am.atkStatMult * adm.atkStatMult,
        defStatMult: dm.defStatMult * adm.defStatMult,
        finalMult: om.finalMult * dm.finalMult * adm.finalMult,
        weather: this.env.weather,
      };
      roll = (factor) => calc.calculateDamage(attacker, defender, move, mods, factor);
    }
    const hits = this.hitCount(move);
    const min = roll(MIN_ROLL) * hits;
    const max = roll(1) * hits;
    const chance = calc.hitChance(move, attacker, defender, this.env.weather);
    const slow = charges || calc.needsRecharge(move) ? 0.5 : 1;
    return { move, min, max, expected: ((min + max) / 2) * chance * slow, chance, priority, charges };
  }

  /** The move of `attacker` with the highest expected damage on `defender`, or null when none deals any. */
  bestHit(attacker: MatchupMon, defender: BattlePokemon): HitEstimate | null {
    let best: HitEstimate | null = null;
    for (const move of attacker.moves) {
      const h = this.hit(attacker.mon, defender, move);
      if (h.expected > 0 && (!best || h.expected > best.expected)) best = h;
    }
    return best;
  }

  /** The value that orders actions: effective Speed, Tailwind, Trick Room. */
  speed(m: Pick<MatchupMon, 'mon' | 'side'>): number {
    const f = this.env.field;
    return orderSpeed(this.calc.effectiveSpeed(m.mon, this.env.weather), !!f.tailwind?.[m.side], !!f.trickRoom);
  }

  /**
   * How `me` fares against `foes` from here, with `hp` left (defaults to its
   * current HP). Every foe is assumed to aim its best move at `me` (the
   * strongest fully, the others at half weight, since in doubles they may
   * spread their attacks); `me` aims at the foe it KOs fastest.
   */
  duel(me: MatchupMon, foes: readonly MatchupMon[], hp = me.mon.currentHp): DuelEstimate {
    let target: { foe: MatchupMon; out: HitEstimate | null; turns: number } | null = null;
    for (const foe of foes) {
      const out = this.bestHit(me, foe.mon);
      const turns = out ? Math.min(DUEL_TURN_CAP, Math.ceil(foe.mon.currentHp / out.expected)) : DUEL_TURN_CAP;
      if (!target || turns < target.turns) target = { foe, out, turns };
    }
    const turnsToWin = target?.turns ?? DUEL_TURN_CAP;

    const incoming = foes
      .map((foe) => ({ foe, hit: this.bestHit(foe, me.mon) }))
      .filter((x): x is { foe: MatchupMon; hit: HitEstimate } => !!x.hit)
      .sort((a, b) => b.hit.expected - a.hit.expected);
    const pressure = incoming.reduce((sum, x, i) => sum + x.hit.expected * (i === 0 ? 1 : 0.5), 0);
    const turnsToLose = pressure > 0 ? Math.min(DUEL_TURN_CAP, Math.ceil(hp / pressure)) : DUEL_TURN_CAP;

    const movesFirst = target ? this.actsFirst(me, target.out, target.foe, this.bestHit(target.foe, me.mon)) : false;
    const koChance = foes.reduce((best, foe) => {
      const out = this.bestHit(me, foe.mon);
      return Math.max(best, out ? koOdds(out, foe.mon.currentHp) : 0);
    }, 0);
    // Several foes can each land the KO: chance that at least one does.
    const koRisk = 1 - incoming.reduce((survive, x) => survive * (1 - koOdds(x.hit, hp)), 1);

    return {
      turnsToWin,
      turnsToLose,
      movesFirst,
      advantage: turnsToLose - turnsToWin + (movesFirst ? 0.5 : -0.5),
      koChance,
      koRisk,
    };
  }

  /** Whether `me` using `mine` acts before `foe` using `theirs` (priority bracket first, then Speed). */
  actsFirst(me: MatchupMon, mine: HitEstimate | null, foe: MatchupMon, theirs: HitEstimate | null): boolean {
    const myPrio = mine?.priority ?? 0;
    const foePrio = theirs?.priority ?? 0;
    if (myPrio !== foePrio) return myPrio > foePrio;
    return this.speed(me) > this.speed(foe);
  }

  private hitCount(move: Move): number {
    const mh = this.calc.multihit(move);
    if (!mh) return 1;
    if (typeof mh === 'number') return mh;
    return mh[0] === 2 && mh[1] === 5 ? MEAN_2_TO_5_HITS : (mh[0] + mh[1]) / 2;
  }
}

/** Chance (0-1) that one use of the move deals at least `hp`: hit chance × share of the roll range that reaches it. */
export function koOdds(hit: HitEstimate, hp: number): number {
  if (hp <= 0) return 1;
  if (hit.charges || hit.max < hp) return 0;
  const rollShare = hit.min >= hp ? 1 : (hit.max - hp) / Math.max(1, hit.max - hit.min);
  return hit.chance * rollShare;
}
