import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ReplayStoreService } from './replay-store.service';
import { TeamFileService } from './team-file.service';
import { SavedReplay } from '../replay/replay.model';
import { parseReplayFile, toReplayFile } from '../replay/replay-file';

/** A minimal but complete replay, as a finished recording would build it. */
function replay(id: string): SavedReplay {
  return {
    id,
    name: `Replay ${id}`,
    createdAt: new Date(Number(id) * 1000).toISOString(),
    app: { version: '1.4.0', build: 'web' },
    header: {
      mode: 'random',
      format: 'singles',
      viewer: { side: 'player', seat: null, role: 'player' },
      trainers: {
        player: { name: 'Glurak', avatarId: 'red' },
        opponent: { name: 'Siegfried', avatarId: 'lance' },
      },
      seed: 'seed-1',
      protocol: 6,
    },
    events: [{ seq: 1, call: null, patch: { format: 'singles', phase: 'intro' } }],
    summary: {
      outcome: 'win',
      rounds: 12,
      durationMs: 90_000,
      playerTeam: [6],
      opponentTeam: [149],
      truncated: false,
      bytes: 0,
    },
  };
}

describe('ReplayStoreService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: TeamFileService, useValue: { save: jasmine.createSpy('save') } },
      ],
    });
  });

  it('saves, lists newest first, loads, renames and removes', async () => {
    const store = TestBed.inject(ReplayStoreService);
    await store.save(replay('1'));
    await store.save(replay('2'));

    const list = await store.list();
    expect(list.map((e) => e.id)).toEqual(['2', '1']); // newest first
    expect(list[0].name).toBe('Replay 2');

    const loaded = await store.load('1');
    expect(loaded!.events).toEqual(replay('1').events);

    await store.rename('1', 'Umbenannt');
    expect((await store.load('1'))!.name).toBe('Umbenannt');

    await store.remove('1');
    expect(await store.load('1')).toBeNull();
    expect((await store.list()).map((e) => e.id)).toEqual(['2']);
  });

  it('imports a valid file and flags a duplicate without saving it again', async () => {
    const store = TestBed.inject(ReplayStoreService);
    const first = await store.import(toReplayFile(replay('3')));
    expect(first.duplicate).toBeFalse();
    expect(await store.exists('3')).toBeTrue();

    const second = await store.import(toReplayFile(replay('3')));
    expect(second.duplicate).toBeTrue();
  });

  it('a duplicate can be saved as a copy under a fresh id', async () => {
    const store = TestBed.inject(ReplayStoreService);
    await store.import(toReplayFile(replay('4')));
    const copy = await store.saveCopy(replay('4'));
    expect(copy.id).not.toBe('4');
    expect(await store.exists(copy.id)).toBeTrue();
  });

  it('a stored replay exports as a file that parses back to the same replay', async () => {
    const store = TestBed.inject(ReplayStoreService);
    await store.save(replay('5'));

    await store.export('5');
    const files = TestBed.inject(TeamFileService) as unknown as { save: jasmine.Spy };
    expect(files.save).toHaveBeenCalledOnceWith(
      jasmine.stringMatching(/^replay-replay-5-\d{4}-\d{2}-\d{2}\.crply$/),
      jasmine.any(String),
      'replay.shareTitle',
    );
    const [, json] = files.save.calls.mostRecent().args;
    const parsed = parseReplayFile(json as string);
    expect(parsed.id).toBe('5');
    expect(parsed.events).toEqual(replay('5').events);
  });
});
