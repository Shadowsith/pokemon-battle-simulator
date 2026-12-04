/**
 * The "Masters-8-Herausforderung": a run against the eight Masters of the
 * anime's World Coronation Series finale, fought in the order they were
 * knocked out of the Masters Eight Tournament — Leon the Monarch in the
 * penultimate fight, Red (in Ash's place, with Ash's team) as the final
 * champion (docs/masters-eight-concept.md). The app's dex is Gen 1–6, so the
 * Gen 8 team members fight as Gen 6 stand-ins (see the fight files).
 */

import type { RunMember, RunMon, RunRegion } from '../trainer-run.model';
import { ALAIN, IRIS, LANCE, STEVEN } from './masters-eight-fights-1-4';
import { CYNTHIA, DIANTHA } from './masters-eight-fights-5-6';
import { LEON, RED } from './masters-eight-fights-7-8';

export { ALAIN, IRIS, LANCE, STEVEN } from './masters-eight-fights-1-4';
export { CYNTHIA, DIANTHA } from './masters-eight-fights-5-6';
export { LEON, RED } from './masters-eight-fights-7-8';

/** One opponent Pokémon; {@link animeNote} names the anime species of a stand-in. */
export interface MasterMon extends RunMon {
  /** Gen 8 species this Pokémon stands in for ("im Anime: Rillaboom"). */
  animeNote?: string;
}

/** One of the eight Masters; see {@link RunMember}. */
export interface MasterMember extends RunMember {
  /** The Master's six Pokémon; Gen 8 species fight as annotated Gen 6 stand-ins. */
  team: MasterMon[];
  /** World Coronation Series rank (Delion 1 … Rot 8). */
  rank: number;
  /** The Master's home generation; picks the fight's music theme. */
  gen: number;
  /**
   * Indices into {@link RunMember.team} of the three Pokémon the Master used
   * in the anime quarterfinal (kept for an optional 3 vs 3 setting).
   */
  quarterTeam: number[];
}

/** The Masters fight in one fixed order, so the run has a single region. */
export type MastersEightRegion = RunRegion<MasterMember>;

export const MASTERS_EIGHT_REGION: MastersEightRegion = {
  id: 'masters',
  gen: 6,
  label: 'Masters 8',
  available: true,
  members: [ALAIN, LANCE, IRIS, STEVEN, DIANTHA, CYNTHIA, LEON, RED]
};

/** The Masters region, the only one this mode has. */
export function mastersEightRegion(id: string): MastersEightRegion | undefined {
  return id === MASTERS_EIGHT_REGION.id ? MASTERS_EIGHT_REGION : undefined;
}
