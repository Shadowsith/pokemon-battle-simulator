/**
 * A tiny promise wrapper around IndexedDB, so the replay store (and later
 * stores) need no new dependency. Everything degrades gracefully: without
 * IndexedDB (or when opening fails) an in-memory fallback keeps the data for
 * the session, and every method still resolves.
 *
 * Written so a second backend (e.g. Capacitor Filesystem) could implement the
 * same interface later.
 */

/** Opens (and upgrades) the database; resolves null when IndexedDB is unavailable. */
export type DbOpener = () => Promise<IDBDatabase | null>;

/** The default opener: one database, its object stores created on first open. */
function defaultOpener(name: string, version: number, stores: string[]): DbOpener {
  return () =>
    new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(name, version);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const store of stores) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
}

/** One object store of a database, as promises. */
export class IdbStore<T> {
  private readonly memory = new Map<string, T>();
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor(
    private readonly storeName: string,
    /** Injectable for tests; the default opens the named database. */
    private readonly open: DbOpener,
  ) {}

  static open<T>(dbName: string, version: number, storeNames: string[], storeName: string): IdbStore<T> {
    return new IdbStore<T>(storeName, defaultOpener(dbName, version, storeNames));
  }

  private db(): Promise<IDBDatabase | null> {
    this.dbPromise ??= this.open();
    return this.dbPromise;
  }

  private async run<R>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<R>): Promise<R | null> {
    const db = await this.db();
    if (!db) return null;
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(this.storeName, mode);
        const req = work(tx.objectStore(this.storeName));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (e) {
        reject(e);
      }
    });
  }

  async get(key: string): Promise<T | null> {
    try {
      return ((await this.run('readonly', (s) => s.get(key))) as T | null | undefined) ?? this.memory.get(key) ?? null;
    } catch {
      return this.memory.get(key) ?? null;
    }
  }

  async put(key: string, value: T): Promise<void> {
    this.memory.set(key, value);
    try {
      await this.run('readwrite', (s) => s.put(value, key));
    } catch {
      /* memory fallback keeps the value */
    }
  }

  async delete(key: string): Promise<void> {
    this.memory.delete(key);
    try {
      await this.run('readwrite', (s) => s.delete(key));
    } catch {
      /* already gone from the fallback */
    }
  }

  /** Every value in the store (newest insertion last). */
  async getAll(): Promise<T[]> {
    try {
      const all = await this.run('readonly', (s) => s.getAll() as IDBRequest<unknown[]>);
      return (all as unknown[] | null)?.filter((v): v is T => v !== undefined) ?? [...this.memory.values()];
    } catch {
      return [...this.memory.values()];
    }
  }

  /** Forgets everything (tests). */
  async clear(): Promise<void> {
    this.memory.clear();
    try {
      await this.run('readwrite', (s) => s.clear());
    } catch {
      /* fallback already cleared */
    }
  }
}
