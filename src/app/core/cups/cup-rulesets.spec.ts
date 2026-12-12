import type { SpeciesInfo, TeamPokemon } from '../models/team.model';
import { CUP_RULESETS, rulesetById } from './cup-registry';
import type { CupDex } from './cup-ruleset';
import { MonoCup, RegionCup } from './rulesets';
import { planStages } from './cup-plan';

/** A tiny dex: just the species the tests talk about. */
const SPECIES: SpeciesInfo[] = [
  {
    num: 25,
    id: 'pikachu',
    name: 'Pikachu',
    types: ['Electric'],
    fullyEvolved: false,
    evoStage: 2,
    evos: [26],
  },
  {
    num: 26,
    id: 'raichu',
    name: 'Raichu',
    types: ['Electric'],
    fullyEvolved: true,
    evoStage: 3,
    evos: [],
  },
  {
    num: 81,
    id: 'magnemite',
    name: 'Magnetilo',
    types: ['Electric', 'Steel'],
    fullyEvolved: false,
    evoStage: 1,
    evos: [82],
  },
  {
    num: 82,
    id: 'magneton',
    name: 'Magneton',
    types: ['Electric', 'Steel'],
    fullyEvolved: false,
    evoStage: 2,
    evos: [462],
  },
  {
    num: 128,
    id: 'tauros',
    name: 'Tauros',
    types: ['Normal'],
    fullyEvolved: true,
    evoStage: 1,
    evos: [],
  },
  {
    num: 144,
    id: 'articuno',
    name: 'Arktos',
    types: ['Ice', 'Flying'],
    fullyEvolved: true,
    legendary: true,
    evoStage: 1,
    evos: [],
  },
  {
    num: 150,
    id: 'mewtwo',
    name: 'Mewtu',
    types: ['Psychic'],
    fullyEvolved: true,
    legendary: true,
    evoStage: 1,
    evos: [],
  },
  {
    num: 172,
    id: 'pichu',
    name: 'Pichu',
    types: ['Electric'],
    fullyEvolved: false,
    evoStage: 1,
    evos: [25],
  },
  {
    num: 6,
    id: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    fullyEvolved: true,
    evoStage: 3,
    evos: [],
  },
];

const dex: CupDex = {
  species: (num) => SPECIES.find((s) => s.num === num),
  naturalMoves: (id) => new Set(id === 'charizard' ? ['flamethrower', 'slash'] : []),
};

function mon(num: number, moves: string[] = []): TeamPokemon {
  const s = SPECIES.find((x) => x.num === num)!;
  return { speciesNum: num, speciesId: s.id, name: s.name, types: s.types, moves };
}

const keys = (issues: { key: string }[]) => issues.map((i) => i.key);

describe('cup rulesets', () => {
  it('registers every cup once', () => {
    const ids = CUP_RULESETS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'junior',
      'rising',
      'experts',
      'natural',
      'legendary',
      'mono',
      'random',
      'region-kanto',
      'region-johto',
      'region-hoenn',
      'region-sinnoh',
      'region-einall',
      'region-kalos',
    ]);
  });

  it('Junior Cup: first stage that can still evolve', () => {
    const r = rulesetById('junior')!;
    expect(r.monIssues(mon(172), dex)).toEqual([]);
    expect(keys(r.monIssues(mon(25), dex))).toEqual(['cups.issue.notFirstStage']);
    expect(keys(r.monIssues(mon(128), dex))).toEqual(['cups.issue.notFirstStage']); // never evolves
    const spec = r.opponentSpec({ index: 0, count: 3, champion: false }, null!);
    expect(spec.fullyEvolvedOnly).toBe(false);
    expect(spec.preferEviolite).toBe(true);
    expect(spec.speciesFilter!(SPECIES[7])).toBe(true);
    expect(spec.speciesFilter!(SPECIES[0])).toBe(false);
  });

  it('Rising Cup: exactly one pre-evolution', () => {
    const r = rulesetById('rising')!;
    expect(r.monIssues(mon(25), dex)).toEqual([]);
    expect(r.monIssues(mon(82), dex)).toEqual([]);
    expect(keys(r.monIssues(mon(26), dex))).toEqual(['cups.issue.notSecondStage']);
    expect(keys(r.monIssues(mon(172), dex))).toEqual(['cups.issue.notSecondStage']);
  });

  it('Experts Cup: everything allowed, at most one legendary', () => {
    const r = rulesetById('experts')!;
    expect(r.teamIssues([mon(150), mon(6)], dex)).toEqual([]);
    expect(keys(r.teamIssues([mon(150), mon(144)], dex))).toEqual([
      'cups.issue.tooManyLegendaries',
      'cups.issue.tooManyLegendaries',
    ]);
    const team = [mon(150), mon(144), mon(6)];
    expect(r.hasValidSelection(team, 2, dex)).toBe(true);
    expect(r.hasValidSelection(team, 3, dex)).toBe(false);
    expect(r.opponentSpec({ index: 0, count: 3, champion: false }, null!).maxLegendaries).toBe(1);
  });

  it('Natural Cup: only level-up / evolution moves', () => {
    const r = rulesetById('natural')!;
    expect(r.monIssues(mon(6, ['flamethrower', 'slash']), dex)).toEqual([]);
    const issues = r.monIssues(mon(6, ['flamethrower', 'earthquake']), dex);
    expect(issues).toEqual([{ key: 'cups.issue.notNatural', speciesNum: 6, moveId: 'earthquake' }]);
    expect(r.opponentSpec({ index: 0, count: 3, champion: false }, null!).learnset).toBe('natural');
  });

  it('Legendary Cup: legendaries only, no species twice', () => {
    const r = rulesetById('legendary')!;
    expect(keys(r.monIssues(mon(6), dex))).toEqual(['cups.issue.notLegendary']);
    expect(keys(r.teamIssues([mon(150), mon(150)], dex))).toEqual(['cups.issue.duplicate']);
    expect(r.hasValidSelection([mon(150), mon(150), mon(144)], 2, dex)).toBe(true);
    expect(r.hasValidSelection([mon(150), mon(150), mon(6)], 2, dex)).toBe(false);
    expect(r.opponentSpec({ index: 0, count: 3, champion: false }, null!).legendaries).toBe(true);
  });

  it('Random Cup: rolled team for the player too, any stage, random moves', () => {
    const r = rulesetById('random')!;
    expect(r.rollsEntry).toBe(true);
    expect(r.hasValidSelection([], 6, dex)).toBe(true);
    const spec = r.opponentSpec({ index: 0, count: 3, champion: false }, null!);
    expect(spec.fullyEvolvedOnly).toBe(false);
    expect(spec.moveRoll).toBe('random');
    expect(spec.movesPerMon).toBe(4);
    expect(r.entrySpec()).toEqual(spec);
    expect(rulesetById('experts')!.rollsEntry).toBe(false);
    expect(rulesetById('experts')!.entrySpec()).toBeNull();
  });

  it('Mono Cup: the team shares a primary or secondary type', () => {
    const r = rulesetById('mono')!;
    // Raichu (Electric) + Magneton (Electric/Steel): Electric is shared.
    expect(r.teamIssues([mon(26), mon(82)], dex)).toEqual([]);
    // Arktos (Ice/Flying) + Glurak (Fire/Flying): the secondary type counts.
    expect(r.teamIssues([mon(144), mon(6)], dex)).toEqual([]);
    expect(keys(r.teamIssues([mon(26), mon(6)], dex))).toEqual(['cups.issue.noSharedType']);
    expect(keys(r.teamIssues([mon(26), mon(82), mon(128)], dex))).toEqual([
      'cups.issue.noSharedType',
    ]);
    expect(r.teamIssues([mon(128)], dex)).toEqual([]);
    expect(r.teamIssues([], dex)).toEqual([]);
    const team = [mon(26), mon(82), mon(6), mon(144), mon(128)];
    expect(r.hasValidSelection(team, 2, dex)).toBe(true); // Electric or Flying pair
    expect(r.hasValidSelection(team, 3, dex)).toBe(false);
    expect(r.hasValidSelection([mon(128), mon(6)], 1, dex)).toBe(true);
    expect(r.hasValidSelection([mon(128), mon(6)], 2, dex)).toBe(false);
  });

  it('Mono Cup: every NPC team gets its own type, distinct across the run', () => {
    const r = new MonoCup(() => 0.5);
    // One stage per type: every type once, so exactly the specs of Glurak's
    // two types (Fire, Flying) accept it, and only Electric accepts Pikachu.
    const specs = r.opponentSpecs(planStages({ stageCount: 18, champion: false }), null!);
    expect(specs.length).toBe(18);
    expect(specs.filter((s) => s.speciesFilter!(SPECIES[8])).length).toBe(2);
    expect(specs.filter((s) => s.speciesFilter!(SPECIES[0])).length).toBe(1);
    // Past 18 stages the types start over.
    const more = r.opponentSpecs(planStages({ stageCount: 20, champion: false }), null!);
    expect(more.filter((s) => s.speciesFilter!(SPECIES[0])).length).toBeGreaterThanOrEqual(1);
    expect(r.opponentSpec().speciesFilter).toBeDefined();
  });

  it('Region Cups: by dex number, NPCs field the strongest form within the region', () => {
    const kanto = rulesetById('region-kanto') as RegionCup;
    const johto = rulesetById('region-johto') as RegionCup;
    expect(kanto.monIssues(mon(25), dex)).toEqual([]);
    expect(keys(kanto.monIssues(mon(172), dex))).toEqual(['cups.issue.otherRegion']);
    expect(kanto.isRegionalFinal(SPECIES[3])).toBe(true); // Magneton: Magnezone is from Sinnoh
    expect(kanto.isRegionalFinal(SPECIES[2])).toBe(false); // Magnetilo evolves within Kanto
    expect(johto.isRegionalFinal(SPECIES[7])).toBe(false); // Pichu: a baby, never rolled
    expect(keys(kanto.teamIssues([mon(150), mon(144)], dex))).toContain(
      'cups.issue.tooManyLegendaries'
    );
  });

  it('randomEntrySpec: the entry roll if the cup has one, else a regular stage roll', () => {
    const cfg = { stageCount: 3, champion: true } as never;
    const random = rulesetById('random')!;
    expect(random.randomEntrySpec(cfg)).toEqual(random.entrySpec()!);
    expect(rulesetById('experts')!.randomEntrySpec(cfg).maxLegendaries).toBe(1);
    expect(rulesetById('natural')!.randomEntrySpec(cfg).learnset).toBe('natural');
    expect(rulesetById('mono')!.randomEntrySpec(cfg).speciesFilter).toBeDefined();
  });
});
