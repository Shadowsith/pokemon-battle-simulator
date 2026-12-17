import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { LanguageService } from '../../../core/services/language.service';
import { SettingsService } from '../../../core/services/settings.service';
import { LobbyPlayerListComponent } from './lobby-player-list.component';
import { FakeLanguageService, lobbyPlayer } from './online-lobby.testing';

describe('LobbyPlayerListComponent', () => {
  let fixture: ComponentFixture<LobbyPlayerListComponent>;
  let reduced: boolean;

  beforeEach(() => {
    reduced = false;
    spyOn(window, 'matchMedia').and.callFake(
      (query: string) =>
        ({
          matches: reduced && query.includes('reduce'),
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList
    );
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: LanguageService, useValue: new FakeLanguageService() },
        {
          provide: SettingsService,
          useValue: { trainerArtwork: signal(false) } as unknown as SettingsService,
        },
      ],
    });
  });

  /** Created per test so a test can set `reduced` before the constructor reads it. */
  function create(): void {
    fixture = TestBed.createComponent(LobbyPlayerListComponent);
    fixture.componentRef.setInput('now', Date.now());
  }

  function rows(): HTMLElement[] {
    fixture.detectChanges();
    return Array.from(fixture.nativeElement.querySelectorAll('.ol-player'));
  }

  function searchSpinner(): HTMLElement {
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('.ol-search-spinner');
  }

  it('sorts the own entry first, then by name', () => {
    create();
    fixture.componentRef.setInput('players', [
      lobbyPlayer({ id: 'p-b', name: 'Zora' }),
      lobbyPlayer({ id: 'p-a', name: 'Anna' }),
      lobbyPlayer({ id: 'p-self', name: 'Ich' }),
    ]);
    fixture.componentRef.setInput('selfId', 'p-self');
    const names = rows().map((r) => r.querySelector('strong')?.textContent?.trim());
    expect(names).toEqual(['Ich', 'Anna', 'Zora']);
    expect(rows()[0].classList).toContain('self');
    expect(rows()[0].querySelector('.ol-you')).not.toBeNull();
    expect(rows()[1].querySelector('.ol-you')).toBeNull();
  });

  it('shows the status text per state and the Gast marker for guests', () => {
    create();
    fixture.componentRef.setInput('players', [
      lobbyPlayer({ id: 'p-1', name: 'Anna', status: 'room' }),
      lobbyPlayer({ id: 'p-2', name: 'Bob', status: 'battle', guest: true }),
    ]);
    const rowTexts = rows().map((r) => r.textContent ?? '');
    expect(rowTexts[0]).toContain('onlineLobby.playerStatus.room');
    expect(rowTexts[1]).toContain('onlineLobby.playerStatus.battle');
    expect(rowTexts[1]).toContain('onlineLobby.guestBadge');
  });

  it('shows the model badge of an AI player and its marked name', () => {
    create();
    fixture.componentRef.setInput('players', [
      lobbyPlayer({ id: 'p-ai', name: 'Ahsoka (AI)', ai: { model: 'Claude Opus 4.5' } }),
      lobbyPlayer({ id: 'p-human', name: 'Anna' }),
    ]);
    const [ai, human] = rows();
    const badge = ai.querySelector('.ol-ai') as HTMLElement;
    expect(badge.textContent?.trim()).toBe('Claude Opus 4.5');
    expect(badge.getAttribute('title')).toBe('KI-Spieler · Modell: Claude Opus 4.5');
    expect(ai.querySelector('strong')?.textContent).toContain('(AI)');
    expect(human.querySelector('.ol-ai')).toBeNull();
  });

  it('replaces the status with the search spinner, tooltip and aria-label', () => {
    create();
    const since = Date.now() - 42_000;
    fixture.componentRef.setInput('players', [
      lobbyPlayer({ id: 'p-1', name: 'Anna', status: 'searching', search: { mode: 'pvp-1v1', format: 'singles', since } }),
    ]);
    fixture.componentRef.setInput('now', since + 42_000);
    const row = rows()[0];
    expect(row.textContent).not.toContain('onlineLobby.playerStatus');
    const spinner = searchSpinner();
    expect(spinner).not.toBeNull();
    expect(spinner.classList).not.toContain('reduced-motion');
    expect(spinner.getAttribute('title')).toBe('Sucht Zufallskampf: PvP 1 gegen 1 · Einzel · seit 0:42');
    expect(spinner.getAttribute('aria-label')).toBe(
      'Sucht Zufallskampf: PvP 1 gegen 1 · Einzel · seit 0:42'
    );
  });

  it('opens the search info popover on a tap and closes it on the second tap', () => {
    create();
    const since = Date.now() - 5_000;
    fixture.componentRef.setInput('players', [
      lobbyPlayer({ id: 'p-1', name: 'Anna', status: 'searching', search: { mode: 'coop', format: 'doubles', since } }),
    ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ol-search-popover')).toBeNull();

    searchSpinner().click();
    fixture.detectChanges();
    const popover = fixture.nativeElement.querySelector('.ol-search-popover') as HTMLElement;
    expect(popover).not.toBeNull();
    expect(popover.textContent).toContain('Koop gegen NPC');

    searchSpinner().click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ol-search-popover')).toBeNull();
  });

  it('marks the spinner with the reduced-motion class under prefers-reduced-motion', () => {
    reduced = true;
    create();
    fixture.componentRef.setInput('players', [
      lobbyPlayer({ id: 'p-1', name: 'Anna', status: 'searching', search: { mode: 'pvp-1v1', format: 'singles', since: Date.now() } }),
    ]);
    const spinner = searchSpinner();
    expect(spinner.classList).toContain('reduced-motion');
    expect(spinner.textContent).not.toBeNull();
  });

  it('reflects a lobby delta applied by the service', () => {
    create();
    fixture.componentRef.setInput('players', [lobbyPlayer({ id: 'p-1', name: 'Anna' })]);
    expect(rows().length).toBe(1);
    // The service (double) applied a delta: one joined, one left.
    fixture.componentRef.setInput('players', [
      lobbyPlayer({ id: 'p-1', name: 'Anna' }),
      lobbyPlayer({ id: 'p-2', name: 'Bob' }),
    ]);
    expect(rows().map((r) => r.querySelector('strong')?.textContent?.trim())).toEqual([
      'Anna',
      'Bob',
    ]);
  });
});
