import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { LanguageService } from '../../../core/services/language.service';
import { SettingsService } from '../../../core/services/settings.service';
import type { LobbyRoom } from '../../../core/multiplayer/protocol-online';
import { LobbyRoomListComponent } from './lobby-room-list.component';
import { FakeLanguageService, lobbyRoom } from './online-lobby.testing';

describe('LobbyRoomListComponent', () => {
  let fixture: ComponentFixture<LobbyRoomListComponent>;

  beforeEach(() => {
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
    fixture = TestBed.createComponent(LobbyRoomListComponent);
    fixture.componentRef.setInput('now', 1_000_000);
    fixture.componentRef.setInput('openRooms', []);
    fixture.componentRef.setInput('runningRooms', []);
  });

  function render(): HTMLElement {
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function tabButton(index: number): HTMLButtonElement {
    return fixture.nativeElement.querySelectorAll('.ol-room-tabs button')[index] as HTMLButtonElement;
  }

  it('labels both tabs with their counts', () => {
    fixture.componentRef.setInput('openRooms', [lobbyRoom({ code: 'AB2CD3' })]);
    fixture.componentRef.setInput('runningRooms', [
      lobbyRoom({ code: 'XY9ZW7', state: 'running', startedAt: 900_000 }),
      lobbyRoom({ code: 'QW3RT5', state: 'running', startedAt: 950_000 }),
    ]);
    const el = render();
    const tabs = el.querySelectorAll('.ol-room-tabs button');
    expect(tabs[0].textContent).toContain('onlineLobby.tabs.open');
    expect(tabs[1].textContent).toContain('onlineLobby.tabs.running');
  });

  it('lists open rooms in server order (newest first) with seats and a join button', () => {
    fixture.componentRef.setInput('openRooms', [
      lobbyRoom({ code: 'AB2CD3', ownerName: 'Neu', seatsTaken: 1, seatsTotal: 2 }),
      lobbyRoom({ code: 'XY9ZW7', ownerName: 'Alt', seatsTaken: 2, seatsTotal: 4, mode: 'coop', format: 'doubles' }),
    ]);
    const el = render();
    const rows = el.querySelectorAll('.ol-room');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Neu');
    expect(rows[1].textContent).toContain('Alt');
    expect(rows[1].textContent).toContain('Koop gegen NPC');
    expect(rows[1].textContent).toContain('Doppel');
  });

  it('disables "Beitreten" on full rooms and shows the Voll marker instead', () => {
    fixture.componentRef.setInput('openRooms', [
      lobbyRoom({ code: 'FULL99', seatsTaken: 2, seatsTotal: 2, state: 'full' }),
    ]);
    const el = render();
    expect(el.querySelector('ion-button')).toBeNull();
    expect(el.textContent).toContain('onlineLobby.full');
  });

  it('emits the room on "Beitreten" so the page can open the join sheet', () => {
    const room = lobbyRoom({ code: 'AB2CD3' });
    fixture.componentRef.setInput('openRooms', [room]);
    render();
    const joined: LobbyRoom[] = [];
    fixture.componentInstance.joinRoom.subscribe((r) => joined.push(r));
    (fixture.nativeElement.querySelector('ion-button') as HTMLElement).click();
    expect(joined).toEqual([room]);
  });

  it('sorts running games by start (longest running first) and groups the participants by side', () => {
    fixture.componentRef.setInput('runningRooms', [
      lobbyRoom({
        code: 'NEW12',
        state: 'running',
        startedAt: 999_000,
        participants: [
          { playerId: 'a', name: 'Anna', avatarId: 'red', side: 'player' },
          { playerId: 'b', name: 'Bob', avatarId: 'blue', side: 'opponent' },
        ],
      }),
      lobbyRoom({
        code: 'OLD34',
        state: 'running',
        startedAt: 900_000,
        participants: [
          { playerId: 'c', name: 'Cleo', avatarId: 'red', side: 'player' },
          { playerId: 'd', name: 'Dan', avatarId: 'blue', side: 'player' },
          { playerId: 'e', name: 'NPC', avatarId: 'gary', side: 'opponent', npc: true },
        ],
      }),
    ]);
    render();
    tabButton(1).click();
    const el = render();
    const rows = el.querySelectorAll('.ol-room');
    // Longest running first: the 900k room (Cleo + Dan) before the 999k one.
    expect(rows[0].textContent).toContain('Cleo und Dan vs NPC');
    expect(rows[0].textContent).toContain('seit 1:40');
    expect(rows[1].textContent).toContain('Anna vs Bob');
  });

  it('switches between the tabs', () => {
    fixture.componentRef.setInput('openRooms', [lobbyRoom({ code: 'AB2CD3', ownerName: 'Wartend' })]);
    fixture.componentRef.setInput('runningRooms', [
      lobbyRoom({
        code: 'XY9ZW7',
        state: 'running',
        startedAt: 900_000,
        participants: [
          { playerId: 'a', name: 'Anna', avatarId: 'red', side: 'player' },
          { playerId: 'b', name: 'Bob', avatarId: 'blue', side: 'opponent' },
        ],
      }),
    ]);
    let el = render();
    expect(el.textContent).toContain('Wartend');
    expect(el.textContent).not.toContain('Anna');

    tabButton(1).click();
    el = render();
    expect(el.textContent).toContain('Anna vs Bob');
    expect(el.textContent).not.toContain('Wartend');

    tabButton(0).click();
    el = render();
    expect(el.textContent).toContain('Wartend');
  });

  it('reflects a lobby delta applied to the service signals', () => {
    fixture.componentRef.setInput('openRooms', [lobbyRoom({ code: 'AB2CD3' })]);
    expect(render().querySelectorAll('.ol-room').length).toBe(1);
    // The service double applied a roomsAdded delta.
    fixture.componentRef.setInput('openRooms', [
      lobbyRoom({ code: 'AB2CD3' }),
      lobbyRoom({ code: 'NEW99X' }),
    ]);
    expect(render().querySelectorAll('.ol-room').length).toBe(2);
  });
});
