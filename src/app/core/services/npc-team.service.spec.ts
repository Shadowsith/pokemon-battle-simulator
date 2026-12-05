import { TestBed } from '@angular/core/testing';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import type { MoveInfo, SpeciesInfo } from '../models/team.model';
import { NATURE_IDS } from '../models/nature.model';
import { DexDataService } from './dex-data.service';
import { NpcTeamService } from './npc-team.service';

const MOVES: Record<string, MoveInfo> = {
  flamethrower: { name: 'Flammenwurf', type: 'Fire', category: 'spec', bp: 90, pp: 15 },
  thunderbolt: { name: 'Donnerblitz', type: 'Electric', category: 'spec', bp: 90, pp: 15 },
  icebeam: { name: 'Eisstrahl', type: 'Ice', category: 'spec', bp: 90, pp: 10 },
  surf: { name: 'Surfer', type: 'Water', category: 'spec', bp: 90, pp: 15 },
  earthquake: { name: 'Erdbeben', type: 'Ground', category: 'phys', bp: 100, pp: 10 },
  crunch: { name: 'Knirscher', type: 'Dark', category: 'phys', bp: 80, pp: 15 },
};
const ALL = Object.keys(MOVES);

const sp = (num: number, id: string, extra: Partial<SpeciesInfo> = {}): SpeciesInfo => ({
  num,
  id,
  name: id,
  types: ['Normal'],
  fullyEvolved: true,
  evoStage: 1,
  ...extra,
});

const SPECIES: SpeciesInfo[] = [
  sp(1, 'bulbasaur', { fullyEvolved: false }),
  sp(4, 'charmander', { fullyEvolved: false }),
  sp(144, 'articuno', { legendary: true }),
  sp(145, 'zapdos', { legendary: true }),
  sp(146, 'moltres', { legendary: true }),
  sp(128, 'tauros'),
  sp(131, 'lapras'),
];

class FakeDex {
  species = async () => SPECIES;
  moves = async () => MOVES;
  legalMoves = async () => ALL;
  /** Only Lapras learns three strong attacks "by itself". */
  naturalMoves = async (id: string) =>
    id === 'lapras' ? ['surf', 'icebeam', 'thunderbolt'] : ['surf'];
}

describe('NpcTeamService cup options', () => {
  let svc: NpcTeamService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) }),
        { provide: DexDataService, useClass: FakeDex },
      ],
    });
    svc = TestBed.inject(NpcTeamService);
  });

  it('honours the species filter and lets unevolved Pokémon in', async () => {
    const team = await svc.generate(2, {
      fullyEvolvedOnly: false,
      speciesFilter: (s) => !s.fullyEvolved,
    });
    expect(team.map((m) => m.dexId).sort()).toEqual([1, 4]);
  });

  it('hands out Evolith to a Pokémon that can still evolve, once per team', async () => {
    const team = await svc.generate(2, {
      fullyEvolvedOnly: false,
      speciesFilter: (s) => !s.fullyEvolved,
      preferEviolite: true,
    });
    expect(team.filter((m) => m.item === 'eviolite').length).toBe(1);
  });

  it('caps legendaries per team and can override the legendaries setting', async () => {
    for (let i = 0; i < 5; i++) {
      const team = await svc.generate(4, { legendaries: true, maxLegendaries: 1 });
      expect(team.length).toBe(3); // Tauros, Lapras and one bird
      expect(team.filter((m) => [144, 145, 146].includes(m.dexId)).length).toBe(1);
    }
    const legends = await svc.generate(3, {
      legendaries: true,
      speciesFilter: (s) => !!s.legendary,
    });
    expect(legends.length).toBe(3);
  });

  it('rolls movesets from the natural learnset only', async () => {
    const team = await svc.generate(6, { learnset: 'natural', minDamaging: 3 });
    expect(team.map((m) => m.dexId)).toEqual([131]);
    expect(team[0].moves.map((m) => m.showdownId).sort()).toEqual([
      'icebeam',
      'surf',
      'thunderbolt',
    ]);
  });

  it('keeps the plain roll unchanged without cup options', async () => {
    const team = await svc.generate(6);
    expect(team.every((m) => SPECIES.find((s) => s.num === m.dexId)?.fullyEvolved)).toBe(true);
  });

  it('gives every NPC the neutral nature unless randomNatures is on', async () => {
    const plain = await svc.generate(4);
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.every((m) => m.nature === 'serious')).toBe(true);

    const rolled = await svc.generate(6, { randomNatures: true });
    expect(rolled.length).toBeGreaterThan(0);
    for (const m of rolled) expect(NATURE_IDS).toContain(m.nature);
  });
});
