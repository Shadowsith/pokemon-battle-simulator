import { MemoryTokenStorage, ResumeTokenStore, type StoredRoom, type TokenStorage } from './resume-token-store';

/** A controllable stand-in for the platform storage of the resume token. */
class FakeStorage implements TokenStorage {
  readonly values = new Map<string, string>();
  brokenJson = false;

  get(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  set(key: string, value: string): void {
    this.values.set(key, value);
  }

  remove(key: string): void {
    this.values.delete(key);
  }
}

describe('ResumeTokenStore', () => {
  it('keeps a room in memory by default (nothing persists across stores)', () => {
    const store = new ResumeTokenStore();
    store.saveRoom('AB2CD3', 'tok-1');
    expect(store.loadRoom()).toEqual({ code: 'AB2CD3', resumeToken: 'tok-1' });
    // A second store (a fresh page without a platform storage) starts empty.
    expect(new ResumeTokenStore().loadRoom()).toBeNull();
  });

  it('persists through the injected storage and clears on demand', () => {
    const storage = new FakeStorage();
    const store = new ResumeTokenStore(storage);
    store.saveRoom('XYZ98K', 'tok-2');
    // The raw record went into the platform storage …
    expect(storage.values.size).toBe(1);
    // … and a second store on the same storage reads it (a reload).
    expect(new ResumeTokenStore(storage).loadRoom()).toEqual({ code: 'XYZ98K', resumeToken: 'tok-2' });
    store.clearRoom();
    expect(store.loadRoom()).toBeNull();
    expect(storage.values.has('pbsim.online.room')).toBe(false);
  });

  it('treats a corrupted record as no room', () => {
    const storage = new FakeStorage();
    storage.set('pbsim.online.room', '{"code":"AB2CD3');
    expect(new ResumeTokenStore(storage).loadRoom()).toBeNull();
    storage.set('pbsim.online.room', '{"code":42,"resumeToken":"tok"}');
    expect(new ResumeTokenStore(storage).loadRoom()).toBeNull();
  });

  it('creates a stable client id once and keeps it', () => {
    const storage = new FakeStorage();
    const store = new ResumeTokenStore(storage);
    const first = store.clientId();
    const second = store.clientId();
    expect(first).toMatch(/^oc-[0-9a-f]{16}$/);
    expect(second).toBe(first);
    // Another store on the same storage (a reload) keeps the same id.
    expect(new ResumeTokenStore(storage).clientId()).toBe(first);
  });

  it('memory storage isolates every instance', () => {
    const a = new MemoryTokenStorage();
    a.set('k', 'v');
    expect(new MemoryTokenStorage().get('k')).toBeNull();
    expect(a.get('k')).toBe('v');
    a.remove('k');
    expect(a.get('k')).toBeNull();
  });

  it('overwrites the previous room (one open room per player)', () => {
    const store = new ResumeTokenStore();
    store.saveRoom('AAAAAA', 'tok-a');
    store.saveRoom('BBBBBB', 'tok-b');
    const room: StoredRoom | null = store.loadRoom();
    expect(room).toEqual({ code: 'BBBBBB', resumeToken: 'tok-b' });
  });
});
