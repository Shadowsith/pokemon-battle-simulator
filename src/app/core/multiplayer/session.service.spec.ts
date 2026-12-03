import { TestBed } from '@angular/core/testing';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { DexDataService } from '../services/dex-data.service';
import { SessionService } from './session.service';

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
});
