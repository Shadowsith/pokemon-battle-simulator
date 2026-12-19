import { IdbStore } from './idb-store';

/**
 * The store's tests run in the browser Karma provides, so they use the real
 * IndexedDB; the memory-fallback path is covered through an opener that
 * resolves null (what a device without IndexedDB looks like).
 */
describe('IdbStore', () => {
  const dbName = `idb-store-spec-${Date.now()}`;

  afterEach(async () => {
    await new IdbStore<unknown>(`${dbName}-index`, async () => null).clear();
  });

  it('stores and reads values through the real IndexedDB', async () => {
    const store = IdbStore.open<{ id: string }>(dbName, 1, ['things'], 'things');
    await store.put('a', { id: 'a' });
    await store.put('b', { id: 'b' });
    expect(await store.get('a')).toEqual({ id: 'a' });
    expect(await store.getAll()).toEqual([{ id: 'a' }, { id: 'b' }]);
    await store.delete('a');
    expect(await store.get('a')).toBeNull();
  });

  it('a missing key reads as null', async () => {
    const store = IdbStore.open<unknown>(`${dbName}-empty`, 1, ['things'], 'things');
    expect(await store.get('nope')).toBeNull();
  });

  it('falls back to memory when IndexedDB is unavailable', async () => {
    const store = new IdbStore<{ id: string }>('unavailable', async () => null);
    await store.put('a', { id: 'a' });
    expect(await store.get('a')).toEqual({ id: 'a' });
    expect(await store.getAll()).toEqual([{ id: 'a' }]);
    await store.delete('a');
    expect(await store.get('a')).toBeNull();
  });

  it('clear forgets everything', async () => {
    const store = new IdbStore<{ id: string }>('fallback', async () => null);
    await store.put('a', { id: 'a' });
    await store.clear();
    expect(await store.getAll()).toEqual([]);
  });
});
