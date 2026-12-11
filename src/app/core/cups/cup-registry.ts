import type { CupRuleset } from './cup-ruleset';
import {
  CUP_REGIONS,
  ExpertsCup,
  JuniorCup,
  LegendaryCup,
  MonoCup,
  NaturalCup,
  RegionCup,
  RandomCup,
  RisingCup,
} from './rulesets';

/** Every playable cup, in list order. A new ruleset is one entry here. */
export const CUP_RULESETS: readonly CupRuleset[] = [
  new JuniorCup(),
  new RisingCup(),
  new ExpertsCup(),
  new NaturalCup(),
  new LegendaryCup(),
  new MonoCup(),
  new RandomCup(),
  ...CUP_REGIONS.map((r) => new RegionCup(r)),
];

export function rulesetById(id: string): CupRuleset | undefined {
  return CUP_RULESETS.find((r) => r.id === id);
}
