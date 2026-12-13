import { SpectatorSession } from './spectator-session';
import type { SessionInfo } from './transport';

const info: SessionInfo = {
  sessionId: 's1',
  transport: 'lan',
  hostName: 'Host',
  mode: 'pvp-1v1',
  format: 'singles',
  maxSeats: 2,
  advertisedAt: 1,
  spectatable: true,
  spectators: 1,
};

describe('SpectatorSession', () => {
  beforeEach(() => sessionStorage.clear());

  it('drives the spectating signal by role and resets with the session', () => {
    const s = new SpectatorSession();
    expect(s.spectating()).toBeFalse();
    s.setRole('spectator');
    expect(s.spectating()).toBeTrue();
    s.reset();
    expect(s.spectating()).toBeFalse();
  });

  it('keeps the rejoin role across a reload (a fresh instance reads the same storage)', () => {
    const joined = new SpectatorSession();
    expect(joined.loadRejoin()).toBeNull();
    joined.setRole('spectator');
    joined.saveRejoin({ info, role: 'spectator' });

    // A page reload: a fresh instance reads what the last page stored.
    const reloaded = new SpectatorSession();
    const rejoin = reloaded.loadRejoin();
    expect(rejoin?.info.sessionId).toBe('s1');
    expect(rejoin?.role).toBe('spectator');

    reloaded.clearRejoin(); // a deliberate leave
    expect(new SpectatorSession().loadRejoin()).toBeNull();
  });

  it('falls back to the player role for a pre-spectator payload (a plain SessionInfo)', () => {
    sessionStorage.setItem('pbsim.webRejoin', JSON.stringify(info));
    const rejoin = new SpectatorSession().loadRejoin();
    expect(rejoin?.info.sessionId).toBe('s1');
    expect(rejoin?.role).toBe('player');
  });

  it('tolerates a corrupted payload', () => {
    sessionStorage.setItem('pbsim.webRejoin', '{not json');
    expect(new SpectatorSession().loadRejoin()).toBeNull();
  });
});
