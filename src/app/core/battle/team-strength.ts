import type { StatsTable } from '@pkmn/sim';

/**
 * A party's strength for instant NPC results and "best of N" rolls: the sum of
 * each Pokémon's level-100 stat line (tournament and cups use the same number).
 */
export function teamStrength(
  team: readonly { speciesNum: number }[],
  statLine: (num: number) => StatsTable | null
): number {
  return team.reduce((sum, mon) => {
    const s = statLine(mon.speciesNum);
    return sum + (s ? s.hp + s.atk + s.def + s.spa + s.spd + s.spe : 0);
  }, 0);
}
