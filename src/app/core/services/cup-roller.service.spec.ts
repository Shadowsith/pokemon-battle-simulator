import { TestBed } from '@angular/core/testing';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { defaultCupConfig } from '../cups/cup-config';
import { CUP_RULESETS, rulesetById } from '../cups/cup-registry';
import { MOVE_LIBRARY } from '../models/move.model';
import { CupRollerService } from './cup-roller.service';
import { DexDataService } from './dex-data.service';
import { NpcPokemon, NpcTeamService } from './npc-team.service';

const politoed: NpcPokemon = {
  dexId: 186,
  name: 'Quaxo',
  types: ['Water'],
  moves: MOVE_LIBRARY.filter((m) => m.showdownId === 'surf'),
  item: 'leftovers',
  nature: 'modest',
  ability: 'drizzle',
};

describe('CupRollerService rollMons mapping', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) }),
        { provide: NpcTeamService, useValue: { generate: async (n: number) => Array(n).fill(politoed) } },
        { provide: DexDataService, useValue: { species: async () => [{ num: 186, id: 'politoed' }] } },
      ],
    });
  });

  it('keeps the rolled nature and ability', async () => {
    const config = { ...defaultCupConfig(rulesetById('random')!), teamSize: 1 };
    const team = await TestBed.inject(CupRollerService).rollEntry(config);
    expect(team).toEqual([
      {
        speciesNum: 186,
        speciesId: 'politoed',
        name: 'Quaxo',
        types: ['Water'],
        moves: ['surf'],
        item: 'leftovers',
        nature: 'modest',
        ability: 'drizzle',
      },
    ]);
  });
});

/** Real dex data (public/assets/data, served by Karma): every cup, sizes 3 and 6. */
describe('CupRollerService rollRandomEntry', () => {
  const ROLLS_PER_CUP = 20;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) })],
    });
  });

  for (const ruleset of CUP_RULESETS) {
    for (const teamSize of [3, 6]) {
      it(`${ruleset.id}, ${teamSize} Pokémon: a legal rolled entry`, async () => {
        const roller = TestBed.inject(CupRollerService);
        const dex = await roller.dex();
        const config = { ...defaultCupConfig(ruleset), teamSize };
        for (let i = 0; i < ROLLS_PER_CUP; i++) {
          const team = await roller.rollRandomEntry(config);
          expect(team.length).toBe(teamSize);
          expect(ruleset.teamIssues(team, dex)).toEqual([]);
          for (const m of team) {
            expect(m.moves.length).toBeLessThanOrEqual(4);
            expect(m.nature).toBeDefined();
          }
        }
      });
    }
  }
});
