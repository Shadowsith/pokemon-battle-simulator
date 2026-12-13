import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import type { CupDex, CupRuleset } from '../../../core/cups/cup-ruleset';
import type { TeamPokemon } from '../../../core/models/team.model';
import { DexDataService } from '../../../core/services/dex-data.service';
import { CupTeamPickComponent } from './cup-team-pick.component';

/**
 * The W4-B marker in the cup team pick: the picked-from team is checked with
 * the shared strict validator; the marker shows for an illegal team and not
 * for a legal one, and never blocks picking (cups run offline).
 */
describe('CupTeamPickComponent', () => {
  const mon = (moves: string[]): TeamPokemon => ({
    speciesNum: 6,
    speciesId: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    moves,
  });

  /** A permissive ruleset: no cup issues, so only the online check can report. */
  const ruleset = {
    monIssues: () => [],
    teamIssues: () => [],
  } as unknown as CupRuleset;
  const cupDex = {} as CupDex;

  function create(): ComponentFixture<CupTeamPickComponent> {
    const fixture = TestBed.createComponent(CupTeamPickComponent);
    fixture.componentRef.setInput('ruleset', ruleset);
    fixture.componentRef.setInput('dex', cupDex);
    fixture.componentRef.setInput('size', 1);
    return fixture;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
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
  });

  it('shows no marker for a legal team', fakeAsync(() => {
    const fixture = create();
    fixture.componentRef.setInput('team', [mon(['flamethrower'])]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(fixture.componentInstance.onlineProblems()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.online-illegal')).toBeNull();
  }));

  it('shows the marker with the German reasons for an illegal team', fakeAsync(() => {
    const fixture = create();
    fixture.componentRef.setInput('team', [mon(['surf'])]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(fixture.componentInstance.onlineProblems()).toEqual([
      'Glurak kann Surfer nicht erlernen.',
    ]);
    const badge = fixture.nativeElement.querySelector('.online-illegal');
    expect(badge).not.toBeNull();
    // No translations are loaded here, so the pipe leaves the key visible —
    // the German reasons themselves are asserted on the signal above.
    expect(badge.getAttribute('title')).toContain('teamLegality.illegalTooltip');
    expect(badge.getAttribute('aria-label')).toContain('teamLegality.illegalTooltip');
  }));

  it('re-checks when the team changes and keeps picking possible for an illegal team', fakeAsync(() => {
    const fixture = create();
    fixture.componentRef.setInput('team', [mon(['surf'])]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    const cell = fixture.nativeElement.querySelector('.pick-cell') as HTMLButtonElement;
    expect(cell).not.toBeNull();
    expect(cell.disabled).toBeFalse(); // offline cups allow illegal teams

    fixture.componentRef.setInput('team', [mon(['flamethrower'])]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(fixture.componentInstance.onlineProblems()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.online-illegal')).toBeNull();
  }));
});
