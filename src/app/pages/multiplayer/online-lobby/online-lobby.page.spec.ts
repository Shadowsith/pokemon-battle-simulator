import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, discardPeriodicTasks, tick } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Router } from '@angular/router';
import { DexDataService } from '../../../core/services/dex-data.service';
import { SettingsService } from '../../../core/services/settings.service';
import { TeamService } from '../../../core/services/team.service';
import { SessionService } from '../../../core/multiplayer/session.service';
import { LanguageService } from '../../../core/services/language.service';
import type { SavedTeam } from '../../../core/models/team.model';
import { OnlineLobbyPage } from './online-lobby.page';
import { ONLINE_SESSION } from './online-session.api';
import { FakeLanguageService, FakeOnlineSession, lobbyPlayer, lobbyRoom } from './online-lobby.testing';

describe('OnlineLobbyPage', () => {
  let fixture: ComponentFixture<OnlineLobbyPage>;
  let online: FakeOnlineSession;
  let navigateByUrl: jasmine.Spy;
  let narrow: boolean;

  const legalTeam: SavedTeam = {
    id: 't-legal',
    name: 'Legal',
    pokemon: [
      { speciesNum: 6, speciesId: 'charizard', name: 'Glurak', types: ['fire', 'flying'], moves: ['flamethrower'] },
    ],
  };

  beforeEach(() => {
    online = new FakeOnlineSession();
    narrow = false;
    spyOn(window, 'matchMedia').and.callFake(
      (query: string) =>
        ({
          matches: query.includes('width') ? narrow : false,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList
    );
    navigateByUrl = jasmine.createSpy('navigateByUrl').and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: ONLINE_SESSION, useValue: online },
        { provide: LanguageService, useValue: new FakeLanguageService() },
        {
          provide: SessionService,
          useValue: {
            phase: signal('idle'),
            hasPendingBattle: () => false,
          } as unknown as SessionService,
        },
        {
          provide: SettingsService,
          useValue: {
            trainerAvatar: signal('red'),
            trainerArtwork: signal(false),
          } as unknown as SettingsService,
        },
        { provide: Router, useValue: { navigateByUrl } },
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
    fixture = TestBed.createComponent(OnlineLobbyPage);
  });

  function render(): HTMLElement {
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('connects on init when offline and adopts the profile', fakeAsync(() => {
    online.status.set('offline');
    online.profile.set({ name: 'Ash', avatarId: 'blue' });
    render();
    tick();
    expect(online.calls.connect).toBe(1);
    expect(fixture.componentInstance.profileName()).toBe('Ash');
    expect(fixture.componentInstance.profileAvatar()).toBe('blue');
    discardPeriodicTasks();
  }));

  it('does not connect again when the service is already online', fakeAsync(() => {
    render();
    tick();
    expect(online.calls.connect).toBe(0);
    discardPeriodicTasks();
  }));

  it('reflects lobby deltas from the service in the player and room lists', fakeAsync(() => {
    online.players.set([lobbyPlayer({ id: 'p-1', name: 'Anna' })]);
    render();
    tick();
    let el = render();
    expect(el.querySelectorAll('.ol-player').length).toBe(1);
    expect(el.querySelectorAll('.ol-room').length).toBe(0);

    // The service applied a delta: one more player, one open room.
    online.players.set([
      lobbyPlayer({ id: 'p-1', name: 'Anna' }),
      lobbyPlayer({ id: 'p-2', name: 'Bob' }),
    ]);
    online.openRooms.set([lobbyRoom({ code: 'AB2CD3' })]);
    el = render();
    expect(el.querySelectorAll('.ol-player').length).toBe(2);
    expect(el.querySelectorAll('.ol-room').length).toBe(1);
    discardPeriodicTasks();
  }));

  it('shows both columns wide and switches tabs on narrow phones', fakeAsync(() => {
    online.players.set([lobbyPlayer({ id: 'p-1', name: 'Anna' })]);
    online.openRooms.set([lobbyRoom({ code: 'AB2CD3' })]);
    let el = render();
    tick();
    expect(el.querySelector('.ol-players-col') ?? el.querySelectorAll('.ol-col')[0]).toBeDefined();
    expect(el.querySelectorAll('.ol-col')[0].classList).not.toContain('hidden');
    expect(el.querySelectorAll('.ol-col')[1].classList).not.toContain('hidden');

    narrow = true;
    fixture.componentInstance.narrow.set(true);
    el = render();
    expect(el.querySelectorAll('.ol-col')[0].classList).not.toContain('hidden');
    expect(el.querySelectorAll('.ol-col')[1].classList).toContain('hidden');

    (el.querySelectorAll('.ol-narrow-tabs button')[1] as HTMLButtonElement).click();
    el = render();
    expect(el.querySelectorAll('.ol-col')[0].classList).toContain('hidden');
    expect(el.querySelectorAll('.ol-col')[1].classList).not.toContain('hidden');
    discardPeriodicTasks();
  }));

  it('creates a room with the validated team and shows the code', fakeAsync(() => {
    render();
    tick();
    const buttons = Array.from(render().querySelectorAll('.ol-actions ion-button')) as HTMLElement[];
    buttons[1].click(); // Raum erstellen
    render(); // the dialog's team pick starts validating
    tick(); // the strict validation settles
    render(); // confirm becomes enabled
    (render().querySelector('.cb-btn.primary') as HTMLButtonElement).click();
    tick(); // the page handler awaits createRoom

    expect(online.calls.createdRooms.length).toBe(1);
    expect(online.calls.createdRooms[0].opts).toEqual({
      mode: 'pvp-1v1',
      format: 'singles',
      visibility: 'public',
    });
    expect(online.calls.createdRooms[0].team).toEqual(legalTeam.pokemon);
    expect(fixture.componentInstance.roomCode()).toBe('AB2CD3');
    expect(render().querySelector('.ol-note')?.textContent).toContain('onlineLobby.roomCreated');
    discardPeriodicTasks();
  }));

  it('joins by code with the validated team', fakeAsync(() => {
    render();
    tick();
    const buttons = Array.from(render().querySelectorAll('.ol-actions ion-button')) as HTMLElement[];
    buttons[2].click(); // Mit Code beitreten
    render(); // the dialog's team pick starts validating
    tick(); // the strict validation settles
    render();

    // Typing happens in the ion-input; drive it through the dialog component.
    const dialog = fixture.debugElement.query((n) => n.name === 'app-join-code-dialog');
    expect(dialog).withContext('join dialog open').toBeDefined();
    dialog.componentInstance.onCodeInput({ detail: { value: 'xy9zw7' } } as unknown as Event);
    render();
    (render().querySelector('.cb-btn.primary') as HTMLButtonElement).click();
    tick(); // the page handler awaits joinRoom

    expect(online.calls.joinedRooms.length).toBe(1);
    expect(online.calls.joinedRooms[0].code).toBe('XY9ZW7');
    expect(online.calls.joinedRooms[0].team).toEqual(legalTeam.pokemon);
    expect(fixture.componentInstance.dialog()).toBeNull();
    discardPeriodicTasks();
  }));

  it('opens the join sheet with the room code from the list', fakeAsync(() => {
    online.openRooms.set([lobbyRoom({ code: 'AB2CD3' })]);
    render();
    tick();
    (render().querySelector('.ol-room ion-button') as HTMLElement).click();
    render();
    tick();
    render();
    expect(fixture.componentInstance.dialog()).toBe('code');
    expect(fixture.componentInstance.joinPresetCode()).toBe('AB2CD3');
    expect(render().querySelector('.ol-code-preset')?.textContent?.trim()).toBe('AB2CD3');
    discardPeriodicTasks();
  }));

  it('queues a random battle and cancels the search', fakeAsync(() => {
    render();
    tick();
    const buttons = Array.from(render().querySelectorAll('.ol-actions ion-button')) as HTMLElement[];
    buttons[0].click(); // Zufallskampf
    render(); // the dialog's team pick starts validating
    tick(); // the strict validation settles
    render();
    (render().querySelector('.cb-btn.primary') as HTMLButtonElement).click();
    expect(online.calls.queues.length).toBe(1);
    expect(online.calls.queues[0]).toEqual({
      mode: 'pvp-1v1',
      format: 'singles',
      team: legalTeam.pokemon,
    });

    online.queue.set({ mode: 'pvp-1v1', format: 'singles', since: Date.now(), prompt: false });
    render();
    (render().querySelector('.ol-search-banner ion-button') as HTMLElement).click();
    expect(online.calls.leaveQueue).toBe(1);
    discardPeriodicTasks();
  }));

  it('answers the 3-minute prompt with keepSearching', fakeAsync(() => {
    online.queue.set({ mode: 'pvp-1v1', format: 'singles', since: Date.now(), prompt: true });
    render();
    tick();
    const prompt = render().querySelector('.ol-search-prompt') as HTMLElement;
    expect(prompt).not.toBeNull();
    (prompt.querySelector('ion-button') as HTMLElement).click();
    expect(online.calls.keepSearching).toBe(1);
    discardPeriodicTasks();
  }));

  it('saves the edited profile and shows the last error of the service', fakeAsync(() => {
    render();
    tick();
    fixture.componentInstance.profileName.set('Misty');
    fixture.componentInstance.profileAvatar.set('misty');
    fixture.componentInstance.saveProfile();
    expect(online.calls.profiles).toEqual([{ name: 'Misty', avatarId: 'misty' }]);

    online.lastError.set({ key: 'onlineLobby.error.noConnection' });
    const el = render();
    expect(el.querySelector('.ol-error')?.textContent).toContain('onlineLobby.error.noConnection');
    discardPeriodicTasks();
  }));

  it('navigates to the battle page when a joined match starts', fakeAsync(() => {
    const sessionDouble = TestBed.inject(SessionService) as unknown as {
      phase: { set: (v: string) => void };
      hasPendingBattle: () => boolean;
    };
    render();
    tick();
    sessionDouble.phase.set('battle');
    sessionDouble.hasPendingBattle = () => true;
    render();
    expect(navigateByUrl).toHaveBeenCalledWith('/battle');
    discardPeriodicTasks();
  }));

  it('navigates back to the main menu', fakeAsync(() => {
    render();
    tick();
    const back = Array.from(
      render().querySelectorAll('ion-button[expand="block"]')
    ).pop() as HTMLElement;
    back.click();
    expect(navigateByUrl).toHaveBeenCalledWith('/start');
    discardPeriodicTasks();
  }));
});
