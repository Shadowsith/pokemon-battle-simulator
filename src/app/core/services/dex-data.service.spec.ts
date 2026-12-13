import { DexDataService } from './dex-data.service';

/**
 * The `dexSource()` adapter of `DexDataService` (W1-A): the learnset table
 * the service already caches, exposed as the shared `DexSource` interface
 * the strict server-side team validation consumes.
 */

describe('DexDataService.dexSource', () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  /** Serves `body` as JSON for every fetch the service makes. */
  function serveJson(body: unknown, status = 200): void {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
  }

  it('adapts the loaded learnset table into a DexSource', async () => {
    serveJson({ charizard: ['flamethrower', 'airslash'], pikachu: ['thunderbolt'] });
    const dex = await new DexDataService().dexSource();
    expect(dex.learnset('charizard')).toEqual(['flamethrower', 'airslash']);
    expect(dex.learnset('pikachu')).toEqual(['thunderbolt']);
    expect(dex.learnset('missingno')).toEqual([]);
  });

  it('shares the learnset cache with legalMoves', async () => {
    serveJson({ charizard: ['flamethrower'] });
    const service = new DexDataService();
    const dex = await service.dexSource();
    globalThis.fetch = (async () => {
      throw new Error('the learnset table is fetched once and cached');
    }) as typeof fetch;
    expect(await service.legalMoves('charizard')).toEqual(['flamethrower']);
    expect(dex.learnset('charizard')).toEqual(['flamethrower']);
  });

  it('yields an empty table when the data cannot be loaded', async () => {
    serveJson({}, 404);
    const dex = await new DexDataService().dexSource();
    expect(dex.learnset('charizard')).toEqual([]);
  });
});
