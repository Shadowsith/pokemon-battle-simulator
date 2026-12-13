import { TestBed } from '@angular/core/testing';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { DexDataService } from '../services/dex-data.service';
import { defaultTournamentConfig, TournamentEntrant } from '../models/tournament.model';
import { HumanEntrant, TournamentService } from '../services/tournament.service';
import { SessionService } from './session.service';
import { onlineServerConfigured } from './transport';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const mon = {
  speciesNum: 6,
  speciesId: 'charizard',
  name: 'Glurak',
  types: ['Fire', 'Flying'],
  moves: ['tackle'],
  item: null,
};

describe('SessionService (BroadcastChannel dev transport)', () => {
  let a: SessionService;
  let b: SessionService;
  let c: SessionService;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'pbs.teams',
      JSON.stringify([{ id: 't1', name: 'Testteam', pokemon: [mon] }]),
    );
    localStorage.setItem('pbs.activeTeamId', 't1');
    TestBed.configureTestingModule({
      providers: [
        { provide: DexDataService, useValue: { legalMoves: async () => ['tackle'] } },
        provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) }),
      ],
    });
    a = TestBed.inject(SessionService);
    b = TestBed.runInInjectionContext(() => new SessionService());
    c = TestBed.runInInjectionContext(() => new SessionService());
  });

  afterEach(async () => {
    await Promise.allSettled([a.leave(), b.leave(), c.leave()]);
  });

  it('is available in dev builds', () => {
    expect(SessionService.available()).toBeTrue();
  });

  it('an empty serverUrl disables the online server (prod ships serverUrl: \'\')', () => {
    expect(onlineServerConfigured('')).toBeFalse();
    expect(onlineServerConfigured('   ')).toBeFalse();
    expect(onlineServerConfigured('ws://localhost:8787')).toBeTrue();
    expect(onlineServerConfigured('wss://play.example.org')).toBeTrue();
  });

  it('hosts and joins between two instances, then starts the battle', async () => {
    await a.host('pvp-1v1', 'singles');
    expect(a.phase()).toBe('lobby');
    expect(a.isHost()).toBeTrue();
    await sleep(20);
    expect(a.lobby()?.seats.length).toBe(1); // host seat, team validated
    expect(a.lobby()?.seats[0].teamPreview?.count).toBe(1);

    b.startDiscovery();
    await sleep(1200); // the host re-advertises every second
    const found = b.discovered();
    expect(found.length).toBe(1);
    expect(found[0].hostName).toBeTruthy();

    await b.join(found[0]);
    expect(b.phase()).toBe('lobby');
    expect(b.seat()).toBe(1);

    await sleep(100);
    expect(a.lobby()?.seats.length).toBe(2);
    expect(b.lobby()?.seats.length).toBe(2);

    a.setReady(true);
    b.setReady(true);
    await sleep(100);
    expect(a.canStart()).toBeTrue();

    await a.start();
    await sleep(100);
    expect(a.phase()).toBe('battle');
    expect(b.startConfig()).toBeTruthy();
    expect(b.startConfig()?.seats.length).toBe(2);
    expect(b.startConfig()?.teams[1].length).toBe(1);
  });

  it('tournament: after both local NPC matches the final starts as a battle on both devices', async () => {
    const tournaments = TestBed.inject(TournamentService);
    // Two fixed NPCs instead of rolled teams.
    spyOn(tournaments, 'rollEntrants').and.callFake(async (_cfg, humans: readonly HumanEntrant[]) => [
      ...humans.map((h): TournamentEntrant => ({ ...h, isPlayer: true, team: [], strength: 0 })),
      ...[0, 1].map(
        (i): TournamentEntrant => ({
          id: `npc${i}`,
          name: `NPC ${i}`,
          trainerId: 'lass',
          isPlayer: false,
          team: [{ speciesNum: 6, name: 'Glurak', types: ['Fire', 'Flying'], moves: ['tackle'], item: null }],
          strength: 500,
        }),
      ),
    ]);
    await a.host('tournament', 'singles', undefined, undefined, { ...defaultTournamentConfig(), size: 4 });
    b.startDiscovery();
    await sleep(1200);
    await b.join(b.discovered()[0]);
    b.setReady(true);
    await sleep(100);
    await a.start();
    await sleep(100);
    expect(a.tournamentSeat()?.kind).toBe('fight');
    expect(b.tournamentSeat()?.kind).toBe('fight');

    // Each device plays its semi-final locally: the battle page asks the session for a battle (there is none) and wins.
    for (const svc of [a, b]) {
      expect(svc.fightTournament()).toBeTrue();
      expect(svc.takeBattle()).toBeNull();
      tournaments.takePending()!.report(true);
      await sleep(100);
    }
    const final = a.tournamentSeat();
    expect(final?.kind === 'fight' && final.pvp).toBeTrue();

    // Both ask for the final: it starts, and both devices have a battle to open.
    expect(a.fightTournament()).toBeFalse();
    expect(b.fightTournament()).toBeFalse();
    await sleep(100);
    expect(a.phase()).toBe('battle');
    expect(b.startConfig()?.tournament).toEqual({ round: 1, index: 0 });
    expect(a.hasPendingBattle()).toBeTrue();
    expect(b.hasPendingBattle()).toBeTrue();
  });

  it('reports a rejection when joining a full session', async () => {
    await a.host('pvp-1v1', 'singles');
    b.startDiscovery();
    c.startDiscovery();
    await sleep(1200);
    const found = b.discovered();
    expect(found.length).toBe(1);

    await b.join(found[0]);
    await sleep(100);
    await c.join(found[0]);
    expect(c.phase()).toBe('idle');
    // known protocol errors are translated (NoOp loader in tests returns the key)
    expect(c.error()).toBe('multiplayer.error.sessionFull');
  });

  it('spectate: joins without a seat or a team and watches the battle as a spectator', async () => {
    await a.host('pvp-1v1', 'singles');
    b.startDiscovery();
    c.startDiscovery();
    await sleep(1200);
    const found = b.discovered()[0];
    expect(found.spectatable).toBeTrue();
    expect(found.spectators).toBe(0);

    await b.join(found);
    await c.spectate(found);
    expect(c.spectating()).toBeTrue();
    expect(c.seat()).toBe(-1);
    expect(c.phase()).toBe('lobby');
    await sleep(100);
    // The spectator brings no team but appears in every lobby, the host's too.
    expect(c.lobby()?.seats.length).toBe(2);
    expect(c.lobby()?.spectators?.length).toBe(1);
    expect(a.lobby()?.spectators?.length).toBe(1);
    expect(b.lobby()?.spectators?.length).toBe(1);

    b.setReady(true);
    await sleep(100);
    expect(a.canStart()).toBeTrue();
    await a.start();
    await sleep(100);
    expect(c.phase()).toBe('battle');
    expect(c.hasPendingBattle()).toBeTrue();
    const link = c.takeBattle();
    expect(link).not.toBeNull();
    expect(link!.spectator).toBeTrue();
    expect(link!.watchSide).toBe('player'); // the host seat's side by default
    expect(link!.me.seat).toBe(0);
    expect(link!.other.seat).toBe(1);
    expect(() => link!.answer('r1', { kind: 'forfeit' })).toThrow();
    link!.dispose();
  });
});
