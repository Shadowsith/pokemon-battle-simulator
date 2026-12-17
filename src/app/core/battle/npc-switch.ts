import type { Boosts } from '../models/pokemon.model';
import { DuelEstimate, MatchupEstimator, MatchupMon, koOdds } from './npc-matchup';

/** One reserve the NPC could send in: its party index and how it would fight. */
export interface SwitchCandidate extends MatchupMon {
  idx: number;
}

/** Everything the switch decision for one active Pokémon looks at. */
export interface SwitchContext {
  estimator: MatchupEstimator;
  /** The active Pokémon (moves = what it may use this turn, so a Choice lock counts). */
  user: MatchupMon;
  /** The living foes on the field. */
  foes: readonly MatchupMon[];
  /** Reserves the request offers (empty when trapped). */
  candidates: readonly SwitchCandidate[];
  /** Turns since this position last switched voluntarily (Infinity = never). */
  turnsSinceSwitch: number;
  /** The user hides behind a Substitute (switching would throw it away). */
  hasSubstitute: boolean;
  rng: () => number;
}

/** Why the NPC switches (or not): the numbers behind the decision, for tests and debugging. */
export interface SwitchVerdict {
  /** Party index to switch to, or null to stay and act. */
  to: number | null;
  reason:
    | 'no-reserves'
    | 'substitute'
    | 'can-ko'
    | 'cooldown'
    | 'winning'
    | 'sacrifice'
    | 'no-better-option'
    | 'held-on'
    | 'switch';
  stay?: DuelEstimate;
  /** Gain of the best candidate over staying (in duel turns). */
  gain?: number;
}

/** Turns after a voluntary switch before the same position may switch again. */
export const SWITCH_COOLDOWN = 2;
/** At or below this HP share the active Pokémon is kept in to do what it can. */
export const SACRIFICE_HP = 0.25;
/** A KO chance this high this turn keeps the Pokémon in (if it acts first or survives). */
export const KO_STAY_CHANCE = 0.6;
/** How much better (in duel turns) a reserve must look before the NPC switches. */
export const SWITCH_GAIN = 2;
/** A reserve must still hold this HP share after taking the hit on the way in. */
export const MIN_ENTRY_HP = 0.3;
/** Flat cost of a switch: the lost tempo and the chance the foe switches too. */
const SWITCH_COST = 0.5;
/** Value of one stat stage the active Pokémon would lose (or shed) by leaving. */
const BOOST_STAGE_VALUE = 0.5;

/**
 * Decides whether an NPC's active Pokémon should leave the field this turn
 * and for whom, and who comes in after a faint / Baton Pass / pivot. A
 * voluntary switch has to pay off clearly, so the NPC does not dance in and
 * out:
 *
 * 1. Stay when a foe can be KO'd this turn (a super-effective hit, a foe on
 *    low HP) and the user acts first or survives the reply.
 * 2. Stay for {@link SWITCH_COOLDOWN} turns after a voluntary switch.
 * 3. Stay when the user wins the duel anyway (more turns to lose than to win).
 * 4. Stay at low HP: the Pokémon is worth more spending its last move than
 *    as a sacrifice that costs a healthy reserve a free hit.
 * 5. Otherwise compare every reserve: it takes the foes' predicted attack on
 *    the way in (the best move against the current user), must survive it
 *    comfortably and then win its own duel; the switch happens only when it
 *    beats staying by {@link SWITCH_GAIN} turns (boosts the user would lose
 *    count against it), and even then with a chance, so it is not exploitable.
 */
export class NpcSwitchAdvisor {
  /** The voluntary switch for this turn, if any. */
  decide(ctx: SwitchContext): SwitchVerdict {
    if (!ctx.candidates.length || !ctx.foes.length) return { to: null, reason: 'no-reserves' };
    if (ctx.hasSubstitute) return { to: null, reason: 'substitute' };
    const est = ctx.estimator;
    const stay = est.duel(ctx.user, ctx.foes);

    if (stay.koChance >= KO_STAY_CHANCE && (stay.movesFirst || stay.koRisk < 0.5)) {
      return { to: null, reason: 'can-ko', stay };
    }
    if (ctx.turnsSinceSwitch < SWITCH_COOLDOWN) return { to: null, reason: 'cooldown', stay };
    if (stay.advantage >= 0) return { to: null, reason: 'winning', stay };
    if (ctx.user.mon.currentHp / ctx.user.mon.maxHp <= SACRIFICE_HP) return { to: null, reason: 'sacrifice', stay };

    const boostCost = BOOST_STAGE_VALUE * offensiveStages(ctx.user.mon.boosts);
    let best: { idx: number; gain: number } | null = null;
    for (const cand of ctx.candidates) {
      const after = this.entryHp(ctx, cand);
      if (after === null) continue;
      const duel = est.duel(cand, ctx.foes, after);
      if (duel.advantage <= 0) continue;
      const gain = duel.advantage - stay.advantage - SWITCH_COST - boostCost;
      if (!best || gain > best.gain) best = { idx: cand.idx, gain };
    }
    if (!best || best.gain < SWITCH_GAIN) return { to: null, reason: 'no-better-option', stay, gain: best?.gain };
    // The clearer the gain, the surer the switch (50 % at the threshold, at most 90 %).
    const chance = Math.min(0.9, 0.5 + 0.15 * (best.gain - SWITCH_GAIN));
    if (ctx.rng() >= chance) return { to: null, reason: 'held-on', stay, gain: best.gain };
    return { to: best.idx, reason: 'switch', stay, gain: best.gain };
  }

  /**
   * The reserve to send in after a faint, Baton Pass or pivot: the best duel
   * against the foes on the field (it comes in without taking a hit), then
   * the higher KO chance, then the higher HP share. -1 when `options` is empty.
   */
  bestReplacement(estimator: MatchupEstimator, options: readonly SwitchCandidate[], foes: readonly MatchupMon[]): number {
    let best: { idx: number; key: number[] } | null = null;
    for (const cand of options) {
      const hpShare = cand.mon.maxHp > 0 ? cand.mon.currentHp / cand.mon.maxHp : 0;
      let key = [0, 0, hpShare];
      if (foes.length) {
        const d = estimator.duel(cand, foes);
        key = [d.advantage, d.koChance, hpShare];
      }
      if (!best || compareKeys(key, best.key) > 0) best = { idx: cand.idx, key };
    }
    return best?.idx ?? -1;
  }

  /**
   * HP the reserve keeps after the foes' predicted attacks (each foe's best
   * move against the current user, the strongest fully, the others at half
   * weight), or null when it would not come in safely: a likely KO on entry
   * or less than {@link MIN_ENTRY_HP} of its HP left.
   */
  private entryHp(ctx: SwitchContext, cand: SwitchCandidate): number | null {
    const est = ctx.estimator;
    const hits = ctx.foes
      .map((foe) => {
        const predicted = est.bestHit(foe, ctx.user.mon);
        return predicted ? est.hit(foe.mon, cand.mon, predicted.move) : null;
      })
      .filter((h): h is NonNullable<typeof h> => !!h)
      .sort((a, b) => b.expected - a.expected);
    if (hits.some((h) => koOdds(h, cand.mon.currentHp) >= 0.5)) return null;
    const taken = hits.reduce((sum, h, i) => sum + h.expected * (i === 0 ? 1 : 0.5), 0);
    const left = cand.mon.currentHp - taken;
    return left > 0 && left / cand.mon.maxHp >= MIN_ENTRY_HP ? left : null;
  }
}

/** Net offensive stages (Attack, Sp. Atk, Speed) the Pokémon would lose by leaving; negative stages are shed. */
function offensiveStages(b: Boosts): number {
  return Math.max(b.atk, b.spa) + b.spe;
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
