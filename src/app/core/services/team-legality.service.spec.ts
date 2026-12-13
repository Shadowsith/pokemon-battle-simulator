import { TestBed } from '@angular/core/testing';
import type { TeamPokemon } from '../models/team.model';
import { TeamLegalityService } from './team-legality.service';

/**
 * The strict check W4-B shows next to teams outside the online lobby: the
 * service wraps `DexDataService.dexSource()` once and runs the shared strict
 * validator per team.
 */
describe('TeamLegalityService', () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const mon = (moves: string[]): TeamPokemon => ({
    speciesNum: 6,
    speciesId: 'charizard',
    name: 'Glurak',
    types: ['Fire', 'Flying'],
    moves
  });

  /** Serves `table` as the learnset JSON for every fetch the service makes. */
  function serveLearnsets(table: Record<string, string[]>): void {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(table), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })) as typeof fetch;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  it('reports no problems for a legal saved team', async () => {
    serveLearnsets({ charizard: ['flamethrower', 'airslash'] });
    const service = TestBed.inject(TeamLegalityService);
    expect(await service.problems([mon(['flamethrower'])])).toEqual([]);
  });

  it('reports the German problems of an illegal saved team', async () => {
    serveLearnsets({ charizard: ['flamethrower'] });
    const service = TestBed.inject(TeamLegalityService);
    const problems = await service.problems([mon(['surf'])]);
    expect(problems.map((p) => p.reason)).toEqual(['Glurak kann Surfer nicht erlernen.']);
    expect(problems[0].index).toBe(0);
  });

  it('fetches the learnset table once and caches it', async () => {
    serveLearnsets({ charizard: ['flamethrower'] });
    const service = TestBed.inject(TeamLegalityService);
    await service.dexSource();
    globalThis.fetch = (async () => {
      throw new Error('the learnset table is fetched once and cached');
    }) as typeof fetch;
    expect(await service.problems([mon(['flamethrower'])])).toEqual([]);
  });
});
