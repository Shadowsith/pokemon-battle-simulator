import { MAX_SPECTATORS, SpectatorRoster } from './spectator-roster';

describe('SpectatorRoster', () => {
  it('adds spectators, lists them and removes them by peer', () => {
    const roster = new SpectatorRoster();
    expect(roster.add('p1', { name: 'Zoe', avatarId: 'blue' })).toBeTrue();
    expect(roster.add('p2', { name: 'Max', avatarId: 'red', clientId: 'cl-2' })).toBeTrue();
    expect(roster.count).toBe(2);
    expect(roster.has('p1')).toBeTrue();
    expect(roster.peers()).toEqual(['p1', 'p2']);
    expect(roster.list()).toEqual([
      { name: 'Zoe', avatarId: 'blue', connected: true },
      { name: 'Max', avatarId: 'red', connected: true }
    ]);
    expect(roster.remove('p1')).toBeTrue();
    expect(roster.remove('p1')).toBeFalse();
    expect(roster.count).toBe(1);
  });

  it(`rejects a ${MAX_SPECTATORS + 1}. spectator (cap ${MAX_SPECTATORS})`, () => {
    const roster = new SpectatorRoster();
    for (let i = 1; i <= MAX_SPECTATORS; i++) {
      expect(roster.add(`p${i}`, { name: `Z${i}`, avatarId: 'blue' })).toBeTrue();
    }
    expect(roster.count).toBe(MAX_SPECTATORS);
    expect(roster.add('p9', { name: 'Zu viel', avatarId: 'red' })).toBeFalse();
    expect(roster.has('p9')).toBeFalse();
    // A leaving spectator frees its place again.
    expect(roster.remove('p3')).toBeTrue();
    expect(roster.add('p9', { name: 'Zu viel', avatarId: 'red' })).toBeTrue();
  });

  it('a reconnecting device replaces its own stale entry instead of taking a second place', () => {
    const roster = new SpectatorRoster();
    roster.add('p1', { name: 'Zoe', avatarId: 'blue', clientId: 'cl-1' });
    roster.add('p2', { name: 'Max', avatarId: 'red', clientId: 'cl-2' });
    // The same device comes back on a new connection.
    expect(roster.add('p3', { name: 'Zoe', avatarId: 'blue', clientId: 'cl-1' })).toBeTrue();
    expect(roster.count).toBe(2);
    expect(roster.peers()).toEqual(['p2', 'p3']); // the stale entry was replaced in place
    expect(roster.list().map((s) => s.name)).toEqual(['Max', 'Zoe']);
  });

  it('reattach moves a known spectator to its new peer; an unknown clientId is null', () => {
    const roster = new SpectatorRoster();
    roster.add('p1', { name: 'Zoe', avatarId: 'blue', clientId: 'cl-1' });
    const moved = roster.reattach('cl-1', 'p2');
    expect(moved?.name).toBe('Zoe');
    expect(roster.peers()).toEqual(['p2']);
    expect(roster.has('p1')).toBeFalse();
    expect(roster.reattach('cl-x', 'p3')).toBeNull();
    expect(roster.count).toBe(1);
  });

  it('a second hello of the same peer starts the entry over', () => {
    const roster = new SpectatorRoster();
    roster.add('p1', { name: 'Zoe', avatarId: 'blue' });
    expect(roster.add('p1', { name: 'Zoe Neu', avatarId: 'red' })).toBeTrue();
    expect(roster.count).toBe(1);
    expect(roster.list()).toEqual([{ name: 'Zoe Neu', avatarId: 'red', connected: true }]);
  });
});
