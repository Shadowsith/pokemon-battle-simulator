import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import type { TeamPokemon } from '../../core/models/team.model';
import { DexDataService } from '../../core/services/dex-data.service';
import { RandomTeamService } from '../../core/services/random-team.service';
import { TeamFileService } from '../../core/services/team-file.service';
import { TeamService } from '../../core/services/team.service';
import { TeamsPage } from './teams.page';

/**
 * The W4-B marker in the saved-team list: the strict online check runs over
 * every saved team, and only a team with problems gets the badge — a legal
 * team must not be marked (an empty problem list is still an entry the
 * template would render).
 */
describe('TeamsPage legality marker', () => {
  const mon = (moves: string[]): TeamPokemon => ({
    speciesNum: 6,
    speciesId: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    moves,
  });

  /** Saves one team and renders the list, with the async check run to completion. */
  function renderSavedTeam(name: string, pokemon: TeamPokemon[]): TeamsPage {
    const teams = TestBed.inject(TeamService);
    teams.importTeams([{ team: { name, pokemon }, mode: 'new' }]);
    const fixture = TestBed.createComponent(TeamsPage);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService(),
        {
          provide: DexDataService,
          useValue: {
            species: async () => [],
            moves: async () => ({}),
            legalMoves: async () => [],
            dexSource: async () => ({
              learnset: (speciesId: string) =>
                speciesId === 'charizard' ? ['flamethrower', 'airslash'] : [],
            }),
          } as unknown as DexDataService,
        },
        { provide: TeamFileService, useValue: {} as TeamFileService },
        {
          provide: RandomTeamService,
          useValue: { rolling: () => false } as unknown as RandomTeamService,
        },
      ],
    });
  });

  it('leaves a legal team unmarked', fakeAsync(() => {
    const page = renderSavedTeam('Legal', [mon(['flamethrower'])]);
    expect(page.illegal().size).toBe(0);
  }));

  it('marks an illegal team with the German reasons', fakeAsync(() => {
    const page = renderSavedTeam('Illegal', [mon(['surf'])]);
    expect([...page.illegal().values()]).toEqual([['Glurak kann Surfer nicht erlernen.']]);
  }));
});
