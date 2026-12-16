import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { DexDataService } from '../../../core/services/dex-data.service';
import { TeamService } from '../../../core/services/team.service';
import type { SavedTeam } from '../../../core/models/team.model';
import { CreateRoomDialogComponent } from './create-room-dialog.component';

describe('CreateRoomDialogComponent', () => {
  let fixture: ComponentFixture<CreateRoomDialogComponent>;
  const legalTeam: SavedTeam = {
    id: 't-legal',
    name: 'Legal',
    pokemon: [
      { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['fire', 'flying'], moves: ['flamethrower'] },
    ],
  };
  const illegalTeam: SavedTeam = {
    id: 't-bad',
    name: 'Bad',
    pokemon: [
      { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['fire', 'flying'], moves: ['surf'] },
    ],
  };

  beforeEach(() => {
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
              learnset: (speciesId: string) => (speciesId === 'charizard' ? ['flamethrower'] : []),
            }),
          } as unknown as DexDataService,
        },
      ],
    });
    fixture = TestBed.createComponent(CreateRoomDialogComponent);
  });

  function confirmButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.cb-btn.primary') as HTMLButtonElement;
  }

  function segButton(group: number, index: number): HTMLButtonElement {
    return fixture.nativeElement.querySelectorAll('.cb-segment')[group].querySelectorAll(
      '.seg-btn'
    )[index] as HTMLButtonElement;
  }

  it('emits mode, format, visibility and the validated team on confirm', fakeAsync(() => {
    const requests: unknown[] = [];
    fixture.componentInstance.confirmed.subscribe((r) => requests.push(r));
    fixture.detectChanges();
    tick();

    segButton(0, 2).click(); // Koop gegen NPC
    segButton(1, 1).click(); // Doppel
    segButton(2, 1).click(); // Privat
    fixture.detectChanges();

    confirmButton().click();
    expect(requests).toEqual([
      { mode: 'coop', format: 'doubles', visibility: 'private', team: legalTeam },
    ]);
  }));

  it('offers the 2 vs 2 mode', fakeAsync(() => {
    const requests: { mode: string }[] = [];
    fixture.componentInstance.confirmed.subscribe((r) => requests.push(r));
    fixture.detectChanges();
    tick();
    segButton(0, 1).click(); // PvP 2 gegen 2
    fixture.detectChanges();
    confirmButton().click();
    expect(requests.map((r) => r.mode)).toEqual(['pvp-2v2']);
  }));

  it('keeps confirm disabled while the picked team fails the strict validation', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    // The team pick reported an illegal team (problems listed there).
    fixture.componentInstance.onTeamPicked({ team: illegalTeam, valid: false });
    fixture.detectChanges();
    expect(confirmButton().disabled).toBeTrue();

    fixture.componentInstance.onTeamPicked({ team: legalTeam, valid: true });
    fixture.detectChanges();
    expect(confirmButton().disabled).toBeFalse();
  }));

  it('closes via the backdrop click', fakeAsync(() => {
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.sheet-overlay') as HTMLElement).click();
    expect(closed).toBe(1);
  }));
});
