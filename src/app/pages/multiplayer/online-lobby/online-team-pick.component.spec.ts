import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { DexDataService } from '../../../core/services/dex-data.service';
import { TeamService } from '../../../core/services/team.service';
import type { SavedTeam } from '../../../core/models/team.model';
import { OnlineTeamPickComponent, type TeamPickSelection } from './online-team-pick.component';

describe('OnlineTeamPickComponent', () => {
  let fixture: ComponentFixture<OnlineTeamPickComponent>;
  let selections: TeamPickSelection[];

  const legalTeam: SavedTeam = {
    id: 't-legal',
    name: 'Legal',
    pokemon: [
      {
        speciesNum: 6,
        speciesId: 'charizard',
        name: 'Glurak',
        types: ['fire', 'flying'],
        moves: ['flamethrower'],
      },
    ],
  };
  const illegalTeam: SavedTeam = {
    id: 't-bad',
    name: 'Bad',
    pokemon: [
      {
        speciesNum: 6,
        speciesId: 'charizard',
        name: 'Glurak',
        types: ['fire', 'flying'],
        moves: ['surf'],
      },
    ],
  };

  beforeEach(() => {
    selections = [];
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        {
          provide: TeamService,
          useValue: {
            teams: signal<SavedTeam[]>([legalTeam, illegalTeam]),
            activeTeamId: signal('t-legal'),
          } as unknown as TeamService,
        },
        {
          provide: DexDataService,
          useValue: {
            dexSource: async () => ({
              learnset: (speciesId: string) =>
                speciesId === 'charizard' ? ['flamethrower', 'airslash'] : [],
            }),
          } as unknown as DexDataService,
        },
      ],
    });
    fixture = TestBed.createComponent(OnlineTeamPickComponent);
    fixture.componentInstance.selectionChange.subscribe((s) => selections.push(s));
  });

  it('preselects the active team, validates it and reports it as valid', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    expect(fixture.componentInstance.selectedId()).toBe('t-legal');
    expect(selections).toEqual([{ team: legalTeam, valid: true }]);
    expect(fixture.nativeElement.querySelector('.ol-team-problems')).toBeNull();
  }));

  it('rejects an illegal team with the German reasons and never reports it valid', fakeAsync(() => {
    fixture.componentInstance.select({ detail: { value: 't-bad' } } as unknown as Event);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(selections).toEqual([{ team: illegalTeam, valid: false }]);
    const problems = fixture.nativeElement.querySelectorAll('.ol-team-problems li');
    expect(problems.length).toBe(1);
    expect(problems[0].textContent).toContain('Glurak kann Surfer nicht erlernen.');
  }));

  it('keeps the confirm-gating signal invalid while the problems are shown', fakeAsync(() => {
    fixture.componentInstance.select({ detail: { value: 't-bad' } } as unknown as Event);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(selections[selections.length - 1]?.valid).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('onlineLobby.team.problems');

    fixture.componentInstance.select({ detail: { value: 't-legal' } } as unknown as Event);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(selections[selections.length - 1]).toEqual({ team: legalTeam, valid: true });
    expect(fixture.nativeElement.querySelector('.ol-team-problems')).toBeNull();
  }));

  it('rejects a team with more moves than the builder allows', fakeAsync(() => {
    const crowded: SavedTeam = {
      id: 't-crowd',
      name: 'Crowd',
      pokemon: [
        {
          speciesNum: 6,
          speciesId: 'charizard',
          name: 'Glurak',
          types: ['fire', 'flying'],
          moves: ['flamethrower', 'airslash', 'dragonclaw', 'earthquake', 'roar'],
        },
      ],
    };
    (TestBed.inject(TeamService) as unknown as { teams: { set: (t: SavedTeam[]) => void } }).teams.set(
      [crowded]
    );
    fixture.componentInstance.select({ detail: { value: 't-crowd' } } as unknown as Event);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(selections[selections.length - 1]?.valid).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('mehr als 4');
  }));

  it('reports no valid team while none exists', fakeAsync(() => {
    (TestBed.inject(TeamService) as unknown as { teams: { set: (t: SavedTeam[]) => void } }).teams.set(
      []
    );
    fixture.detectChanges();
    tick();
    expect(selections[selections.length - 1]).toEqual({ team: null, valid: false });
    expect(fixture.nativeElement.textContent).toContain('onlineLobby.team.none');
  }));
});
