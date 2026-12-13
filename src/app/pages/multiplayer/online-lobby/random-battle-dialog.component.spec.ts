import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { DexDataService } from '../../../core/services/dex-data.service';
import { LanguageService } from '../../../core/services/language.service';
import { TeamService } from '../../../core/services/team.service';
import type { SavedTeam } from '../../../core/models/team.model';
import { RandomBattleDialogComponent } from './random-battle-dialog.component';
import { FakeLanguageService } from './online-lobby.testing';

describe('RandomBattleDialogComponent', () => {
  let fixture: ComponentFixture<RandomBattleDialogComponent>;
  const legalTeam: SavedTeam = {
    id: 't-legal',
    name: 'Legal',
    pokemon: [
      { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['fire', 'flying'], moves: ['flamethrower'] },
    ],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: LanguageService, useValue: new FakeLanguageService() },
        {
          provide: TeamService,
          useValue: {
            teams: signal<SavedTeam[]>([legalTeam]),
            activeTeamId: signal('t-legal'),
          } as unknown as TeamService,
        },
        {
          provide: DexDataService,
          useValue: {
            dexSource: async () => ({
              learnset: (speciesId: string) => (speciesId === 'charizard' ? ['flamethrower'] : []),
            }),
          } as unknown as DexDataService,
        },
      ],
    });
    fixture = TestBed.createComponent(RandomBattleDialogComponent);
  });

  function searching(): HTMLElement {
    return fixture.nativeElement.querySelector('.ol-searching') as HTMLElement;
  }

  it('shows the live searching count of the chosen mode / format', fakeAsync(() => {
    fixture.componentRef.setInput('queueCounts', { 'pvp-1v1/singles': 2, 'pvp-1v1/doubles': 5 });
    fixture.detectChanges();
    tick();
    expect(searching().textContent).toContain('2 suchen gerade');

    const formats = fixture.nativeElement.querySelectorAll('.cb-segment')[1];
    (formats.querySelectorAll('.seg-btn')[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(searching().textContent).toContain('5 suchen gerade');

    // The queueCounts moved (a delta arrived): the label follows live.
    fixture.componentRef.setInput('queueCounts', { 'pvp-1v1/doubles': 7 });
    fixture.detectChanges();
    expect(searching().textContent).toContain('7 suchen gerade');
  }));

  it('emits the queue choice with the validated team', fakeAsync(() => {
    const requests: unknown[] = [];
    fixture.componentInstance.confirmed.subscribe((r) => requests.push(r));
    fixture.componentRef.setInput('queueCounts', { 'coop/doubles': 1 });
    fixture.detectChanges();
    tick();

    const modes = fixture.nativeElement.querySelectorAll('.cb-segment')[0];
    (modes.querySelectorAll('.seg-btn')[1] as HTMLButtonElement).click();
    const formats = fixture.nativeElement.querySelectorAll('.cb-segment')[1];
    (formats.querySelectorAll('.seg-btn')[1] as HTMLButtonElement).click();
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.cb-btn.primary') as HTMLButtonElement).click();
    expect(requests).toEqual([{ mode: 'coop', format: 'doubles', team: legalTeam }]);
  }));

  it('shows 0 searching when the queue is empty', fakeAsync(() => {
    fixture.componentRef.setInput('queueCounts', {});
    fixture.detectChanges();
    tick();
    expect(searching().textContent).toContain('0 suchen gerade');
  }));
});
