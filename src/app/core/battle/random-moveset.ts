import { Dex } from '@pkmn/sim';

/** A damaging move below this power is ignored by the random roll unless it has an extra effect. */
export const WEAK_MOVE_BP = 50;
/** At most this many status moves per randomly rolled Pokémon. */
export const MAX_RANDOM_STATUS = 2;

/** Gen 6 move data, the same values the team builder shows. */
const GEN6 = Dex.forGen(6);

type DexMove = ReturnType<typeof GEN6.moves.get>;

/**
 * Whether a damaging move does anything besides plain damage: a secondary
 * effect, stat changes, recoil / drain, several hits, priority, a raised
 * crit rate, never missing, variable or fixed damage, trapping, switching, …
 */
export function hasExtraEffect(m: DexMove): boolean {
  return !!(
    m.secondary ||
    m.secondaries?.length ||
    m.self ||
    m.selfBoost ||
    m.drain ||
    m.recoil ||
    m.hasCrashDamage ||
    m.multihit ||
    m.priority ||
    (m.critRatio ?? 1) > 1 ||
    m.willCrit ||
    m.accuracy === true ||
    m.ohko ||
    m.damage ||
    m.damageCallback ||
    m.basePowerCallback ||
    m.onBasePower ||
    m.volatileStatus ||
    m.sideCondition ||
    m.selfSwitch ||
    m.forceSwitch ||
    m.heal ||
    m.status ||
    m.boosts ||
    m.onHit ||
    m.onAfterHit ||
    m.onDamage ||
    m.selfdestruct ||
    m.breaksProtect ||
    m.ignoreDefensive ||
    m.overrideOffensivePokemon ||
    m.overrideOffensiveStat ||
    m.overrideDefensiveStat ||
    m.onModifyMove ||
    m.onModifyType ||
    m.onTry ||
    m.onTryHit ||
    m.onAfterMoveSecondarySelf ||
    m.stealsBoosts ||
    m.thawsTarget ||
    m.sleepUsable ||
    m.condition ||
    m.flags?.['charge'] ||
    m.flags?.['recharge']
  );
}

/**
 * Random Cup rule: a damaging move with less than 50 power and no extra
 * effect (Tackle-like: Pfund, Kratzer, Rankenhieb, Aquaknarre, …) is never
 * rolled. Moves of variable power (base power 0) count as having an effect.
 */
export function isIgnoredWeakMove(id: string): boolean {
  const m = GEN6.moves.get(id);
  if (!m?.exists || m.category === 'Status') return false;
  if (!m.basePower || m.basePower >= WEAK_MOVE_BP) return false;
  return !hasExtraEffect(m);
}

/** One legal move the random roll may pick, already split by kind. */
export interface RandomMoveCandidate {
  id: string;
  status: boolean;
}

/**
 * A completely random moveset (Random Cup): `count` distinct moves drawn from
 * the candidates, with at most {@link MAX_RANDOM_STATUS} status moves. The
 * caller filters the candidates (e.g. drops weak plain attacks); `random`
 * defaults to Math.random so tests can pass a seeded source.
 */
export function rollRandomMoveset(
  candidates: readonly RandomMoveCandidate[],
  count: number,
  random: () => number = Math.random
): string[] {
  const pool = candidates.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const out: string[] = [];
  let status = 0;
  for (const c of pool) {
    if (out.length >= count) break;
    if (out.includes(c.id)) continue;
    if (c.status) {
      if (status >= MAX_RANDOM_STATUS) continue;
      status++;
    }
    out.push(c.id);
  }
  return out;
}
