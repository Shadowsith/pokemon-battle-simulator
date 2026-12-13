import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { DexDataService } from '../../../core/services/dex-data.service';
import { TeamService } from '../../../core/services/team.service';
import type { SavedTeam } from '../../../core/models/team.model';
import { JoinCodeDialogComponent } from './join-code-dialog.component';

describe('JoinCodeDialogComponent', () => {
  let fixture: ComponentFixture<JoinCodeDialogComponent>;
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
    fixture = TestBed.createComponent(JoinCodeDialogComponent);
  });

  function confirmButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.cb-btn.primary') as HTMLButtonElement;
  }

  function type(value: string): void {
    fixture.componentInstance.onCodeInput({ detail: { value } } as unknown as Event);
  }

  it('uppercases the code while typing and accepts a code of the server alphabet', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    type('ab2cd3');
    fixture.detectChanges();
    expect(fixture.componentInstance.code()).toBe('AB2CD3');
    expect(fixture.componentInstance.codeValid()).toBeTrue();
    expect(confirmButton().disabled).toBeFalse();
  }));

  it('rejects codes with characters outside the alphabet (O, 0, I, 1, L)', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    for (const bad of ['AB0CD3', 'AB2CDO', 'ABICD3', 'AB1CD3', 'ABLCD3', 'AB2CD']) {
      type(bad);
      expect(fixture.componentInstance.codeValid()).withContext(bad).toBeFalse();
    }
    fixture.detectChanges();
    expect(confirmButton().disabled).toBeTrue();
    expect(fixture.componentInstance.code()).toBe('AB2CD');
  }));

  it('emits the typed code with the validated team', fakeAsync(() => {
    const requests: unknown[] = [];
    fixture.componentInstance.confirmed.subscribe((r) => requests.push(r));
    fixture.detectChanges();
    tick();
    type('ab2cd3');
    fixture.detectChanges();
    confirmButton().click();
    expect(requests).toEqual([{ code: 'AB2CD3', team: legalTeam }]);
  }));

  it('shows a prefilled code from the room list instead of the input', fakeAsync(() => {
    const requests: unknown[] = [];
    fixture.componentInstance.confirmed.subscribe((r) => requests.push(r));
    fixture.componentRef.setInput('presetCode', 'XY9ZW7');
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    const preset = fixture.nativeElement.querySelector('.ol-code-preset');
    expect(preset?.textContent?.trim()).toBe('XY9ZW7');
    expect(fixture.nativeElement.querySelector('ion-input')).toBeNull();
    // The preset counts as the code; nothing had to be typed.
    expect(confirmButton().disabled).toBeFalse();
    confirmButton().click();
    expect(requests).toEqual([{ code: 'XY9ZW7', team: legalTeam }]);
  }));
});
