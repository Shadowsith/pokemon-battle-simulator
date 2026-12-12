import { TestBed } from '@angular/core/testing';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import type { MoveInfo, SpeciesInfo } from '../models/team.model';
import { NATURE_IDS } from '../models/nature.model';
import { speciesAbilities } from '../models/ability.model';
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

/** Random Cup moves: weak plain attacks, a weak attack with an effect, many status moves. */
const RANDOM_MOVES: Record<string, MoveInfo> = {
  ...MOVES,
  tackle: { name: 'Tackle', type: 'Normal', category: 'phys', bp: 50, pp: 35 },
  pound: { name: 'Klaps', type: 'Normal', category: 'phys', bp: 40, pp: 35 },
  scratch: { name: 'Kratzer', type: 'Normal', category: 'phys', bp: 40, pp: 35 },
  ember: { name: 'Glut', type: 'Fire', category: 'spec', bp: 40, pp: 25 },
  quickattack: { name: 'Ruckzuckhieb', type: 'Normal', category: 'phys', bp: 40, pp: 30 },
  growl: { name: 'Heuler', type: 'Normal', category: 'status', bp: 0, pp: 40 },
  leer: { name: 'Silberblick', type: 'Normal', category: 'status', bp: 0, pp: 30 },
  swordsdance: { name: 'Schwerttanz', type: 'Normal', category: 'status', bp: 0, pp: 20 },
  toxic: { name: 'Toxin', type: 'Poison', category: 'status', bp: 0, pp: 10 },
  protect: { name: 'Schutzschild', type: 'Normal', category: 'status', bp: 0, pp: 10 },
};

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

  it('rolls random movesets: at most two status moves, no weak plain attacks', async () => {
    const dex = TestBed.inject(DexDataService) as unknown as FakeDex;
    dex.moves = async () => RANDOM_MOVES;
    dex.legalMoves = async () => Object.keys(RANDOM_MOVES);
    const status = new Set(['growl', 'leer', 'swordsdance', 'toxic', 'protect']);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const team = await svc.generate(7, {
        fullyEvolvedOnly: false,
        moveRoll: 'random',
        movesPerMon: 4,
      });
      expect(team.length).toBeGreaterThanOrEqual(5); // unevolved ones are in too
      for (const m of team) {
        const ids = m.moves.map((mv) => mv.showdownId);
        expect(ids.length).toBe(4);
        expect(new Set(ids).size).toBe(4);
        expect(ids.filter((id) => status.has(id)).length).toBeLessThanOrEqual(2);
        expect(ids).not.toContain('pound');
        expect(ids).not.toContain('scratch');
        ids.forEach((id) => seen.add(id));
      }
    }
    // Weak attacks with an extra effect and 50-power moves stay in the pool.
    expect(seen.has('ember')).toBe(true);
    expect(seen.has('quickattack')).toBe(true);
    expect(seen.has('tackle')).toBe(true);
  });

  it('gives every NPC the neutral nature unless randomNatures is on', async () => {
    const plain = await svc.generate(4);
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.every((m) => m.nature === 'serious')).toBe(true);

    const rolled = await svc.generate(6, { randomNatures: true });
    expect(rolled.length).toBeGreaterThan(0);
    for (const m of rolled) expect(NATURE_IDS).toContain(m.nature);
  });

  it('leaves the ability unset unless rollAbilities is on', async () => {
    const plain = await svc.generate(4);
    expect(plain.every((m) => m.ability === undefined)).toBe(true);

    const rolled = await svc.generate(4, { rollAbilities: true });
    expect(rolled.length).toBeGreaterThan(0);
    for (const m of rolled) {
      const id = SPECIES.find((s) => s.num === m.dexId)!.id;
      expect(speciesAbilities(id)).withContext(id).toContain(m.ability!);
    }
  });

  it('gives Swift Swim once the team has a rain setter', async () => {
    const dex = TestBed.inject(DexDataService) as unknown as FakeDex;
    const kingdra = sp(230, 'kingdra', { types: ['Water', 'Dragon'] });
    dex.species = async () => [kingdra];
    for (let i = 0; i < 10; i++) {
      const [alone] = await svc.generate(1, { rollAbilities: true });
      expect(alone.ability).not.toBe('swiftswim');
    }
    dex.species = async () => [kingdra, sp(186, 'politoed', { types: ['Water'] })];
    for (let i = 0; i < 10; i++) {
      const team = await svc.generate(2, { rollAbilities: true });
      expect(team.find((m) => m.dexId === 186)?.ability).toBe('drizzle');
      expect(team.find((m) => m.dexId === 230)?.ability).toBe('swiftswim');
    }
  });
});
