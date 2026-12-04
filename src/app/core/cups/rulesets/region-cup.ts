import type { SpeciesInfo } from '../../models/team.model';
import type { NpcTeamOptions } from '../../services/npc-team.service';
import { CupIssue, CupRuleset } from '../cup-ruleset';

/** A region by the national dex range of the generation that introduced its Pokémon. */
export interface CupRegion {
  id: string;
  first: number;
  last: number;
}

export const CUP_REGIONS: readonly CupRegion[] = [
  { id: 'kanto', first: 1, last: 151 },
  { id: 'johto', first: 152, last: 251 },
  { id: 'hoenn', first: 252, last: 386 },
  { id: 'sinnoh', first: 387, last: 493 },
  { id: 'einall', first: 494, last: 649 },
  { id: 'kalos', first: 650, last: 721 },
];

/**
 * "Kanto Cup", "Johto Cup", …: only Pokémon of one region, by national dex
 * number; at most one legendary per team (docs/cups-concept.md, 2.9). NPCs
 * field the strongest form available within the region (no evolution in the
 * same dex range), never a baby Pokémon (whose evolution has a lower number).
 */
export class RegionCup extends CupRuleset {
  readonly group = 'region' as const;
  override readonly maxLegendaries = 1;

  readonly id: string;

  constructor(readonly region: CupRegion) {
    super();
    this.id = `region-${region.id}`;
  }

  inRegion(num: number): boolean {
    return num >= this.region.first && num <= this.region.last;
  }

  /** NPC pool: in the region, no evolution within the region, not a baby. */
  isRegionalFinal(s: SpeciesInfo): boolean {
    const evos = s.evos ?? [];
    return (
      this.inRegion(s.num) && !evos.some((n) => this.inRegion(n)) && !evos.some((n) => n < s.num)
    );
  }

  override opponentSpec(): NpcTeamOptions {
    return {
      fullyEvolvedOnly: false,
      maxLegendaries: 1,
      speciesFilter: (s) => this.isRegionalFinal(s),
    };
  }

  protected override speciesIssues(s: SpeciesInfo): CupIssue[] {
    return this.inRegion(s.num) ? [] : [{ key: 'cups.issue.otherRegion', speciesNum: s.num }];
  }
}
