import { signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import type { SessionInfo } from './transport';
import type { TokenStorage } from './resume-token-store';

/**
 * The spectator additions of the `SessionService` (plan spectator-mode, step
 * 7), kept in their own class so the service stays small: the `spectating`
 * flag and the web guest's rejoin storage. A web spectator that reloads the
 * page rejoins as a spectator again, not as a player.
 */

/** Web guest: the join to restore after a reload (concept 6.3), with the role it had. */
export interface WebRejoin {
  info: SessionInfo;
  role: 'player' | 'spectator';
}

/** sessionStorage, so a fresh tab starts clean. */
const REJOIN_KEY = 'pbsim.webRejoin';

export class SpectatorSession {
  /**
   * Storage seam (REVIEW-OS-A-code #5): the platform binding lives in the
   * environment files (`environment.tokenStorage()`, the browser's per-tab
   * session store), so this shared file never touches the `sessionStorage`
   * global and `npm run check:shared` stays green. Specs inject a fake.
   */
  constructor(private readonly storage: TokenStorage = environment.tokenStorage()) {}

  /** This device joined the session as a spectator (read-only lobby and battle). */
  readonly spectating = signal(false);

  setRole(role: 'player' | 'spectator'): void {
    this.spectating.set(role === 'spectator');
  }

  /** Back to a fresh session: this device plays again. */
  reset(): void {
    this.spectating.set(false);
  }

  // --- web rejoin storage (a reload restores the join, concept 6.3) ----------

  saveRejoin(rejoin: WebRejoin): void {
    try {
      this.storage.set(REJOIN_KEY, JSON.stringify(rejoin));
    } catch {
      // Storage unavailable: the reload then simply rejoins by hand.
    }
  }

  loadRejoin(): WebRejoin | null {
    try {
      const raw = this.storage.get(REJOIN_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<WebRejoin> & Partial<SessionInfo>;
      // A pre-spectator build stored the plain SessionInfo: it rejoins as a player.
      if (parsed.info) return { info: parsed.info as SessionInfo, role: parsed.role === 'spectator' ? 'spectator' : 'player' };
      if (parsed.sessionId) return { info: parsed as unknown as SessionInfo, role: 'player' };
      return null;
    } catch {
      return null;
    }
  }

  /** A deliberate leave: a reload should not rejoin. */
  clearRejoin(): void {
    try {
      this.storage.remove(REJOIN_KEY);
    } catch {
      // ignore
    }
  }
}
