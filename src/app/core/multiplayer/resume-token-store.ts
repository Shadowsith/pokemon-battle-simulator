/**
 * Persistence of the online session bits (plan online-server.md, W3-B): the
 * room's `resumeToken` (from the room's `welcome`) plus the device's client
 * id, so a dropped connection — or a page reload — can reattach the seat.
 *
 * The store itself is pure and framework-free; the platform binding (the
 * browser's per-tab session store in web builds, the platform preference
 * store on native) is injected as a {@link TokenStorage}, so specs run
 * against a fake and the binding lives in the client-only environment files.
 */

/** Key-value storage the online bits persist in (injected; see environment.ts). */
export interface TokenStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** In-memory fallback: nothing survives a reload, but several tabs stay separate. */
export class MemoryTokenStorage implements TokenStorage {
  private readonly values = new Map<string, string>();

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

/** The stored reattach data of the one room this device sits in (M1: one room per player). */
export interface StoredRoom {
  code: string;
  resumeToken: string;
}

const ROOM_KEY = 'pbsim.online.room';
const CLIENT_KEY = 'pbsim.online.clientId';

/** Random id for the online connection (never `Math.random`; crypto only). */
function randomId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `oc-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export class ResumeTokenStore {
  constructor(private readonly storage: TokenStorage = new MemoryTokenStorage()) {}

  // Why the resumeToken lives in sessionStorage (REVIEW-OS-A-security #6, no
  // change): it is per-tab and cleared on close, it only reattaches a game
  // seat (no account, nothing of value), and a WebSocket token has no
  // HttpOnly option. The app has no XSS sinks for it (no innerHTML of remote
  // data); on native, Capacitor Preferences replaces the binding later.

  /** Remembers the room and its seat token (overwrites any previous room). */
  saveRoom(code: string, resumeToken: string): void {
    this.storage.set(ROOM_KEY, JSON.stringify({ code, resumeToken }));
  }

  /** The stored room, or null when none was saved or the record is unreadable. */
  loadRoom(): StoredRoom | null {
    const raw = this.storage.get(ROOM_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { code?: unknown; resumeToken?: unknown };
      if (typeof parsed.code !== 'string' || typeof parsed.resumeToken !== 'string') return null;
      return { code: parsed.code, resumeToken: parsed.resumeToken };
    } catch {
      return null; // a corrupted record is as good as none
    }
  }

  /** The room is over (left, closed, finished): forget its token. */
  clearRoom(): void {
    this.storage.remove(ROOM_KEY);
  }

  /** The stable client id of this device (created on first use, then kept). */
  clientId(): string {
    const stored = this.storage.get(CLIENT_KEY);
    if (stored) return stored;
    const id = randomId();
    this.storage.set(CLIENT_KEY, id);
    return id;
  }
}
