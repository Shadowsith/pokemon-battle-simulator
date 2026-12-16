import {
  BATTLE_STATS_VERSION,
  applyRecord,
  applyRun,
  bucketTotals,
  emptyStats,
  emptyTally,
  sanitizeBattleStats,
  switchesByType,
  topBy,
  typeComboKey,
  type BattleRecord,
} from './battle-stats.model';

function record(over: Partial<BattleRecord> = {}): BattleRecord {
  const tally = emptyTally();
  tally.mons['6'] = { uses: 2, hits: 3, switches: 1 };
  tally.combos['Fire/Flying'] = { uses: 2, hits: 3, switches: 1 };
  tally.moveTypes['Fire'] = { uses: 4, hits: 3 };
  tally.moves['flamethrower'] = { uses: 4, hits: 3 };
  tally.items['potion'] = 1;
  return { kind: 'npc', won: true, team: { id: 't1', name: 'Kanto' }, challenge: 'cup:mono', tally, ...over };
}

describe('battle stats model', () => {
  it('names type combinations in dex order with capitalised types', () => {
    expect(typeComboKey(['fire', 'flying'])).toBe('Fire/Flying');
    expect(typeComboKey(['water'])).toBe('Water');
  });

  it('adds a battle to the total, its team and its challenge', () => {
    let d = applyRecord(emptyStats(), record());
    d = applyRecord(d, record({ won: false, kind: 'pvp', challenge: null }));
    expect(d.total.npc).toEqual({ won: 1, lost: 0 });
    expect(d.total.pvp).toEqual({ won: 0, lost: 1 });
    expect(bucketTotals(d.total)).toEqual({ won: 1, lost: 1, total: 2 });
    expect(d.total.tally.mons['6']).toEqual({ uses: 4, hits: 6, switches: 2 });
    expect(d.total.tally.items['potion']).toBe(2);
    expect(d.total.teams['t1']).toEqual(
      jasmine.objectContaining({ name: 'Kanto', battles: 2, hits: 6, npc: { won: 1, lost: 0 }, pvp: { won: 0, lost: 1 } }),
    );
    expect(bucketTotals(d.byTeam['t1']).total).toBe(2);
    expect(bucketTotals(d.byChallenge['cup:mono']).total).toBe(1);
  });

  it('does not change the stats it is given', () => {
    const before = emptyStats();
    applyRecord(before, record());
    expect(before.total.npc.won).toBe(0);
  });

  it('counts finished runs per challenge', () => {
    let d = applyRun(emptyStats(), 'gyms', true);
    d = applyRun(d, 'gyms', false);
    d = applyRun(d, 'gyms', false);
    expect(d.runs['gyms']).toEqual({ won: 1, lost: 2 });
  });

  it('round-trips through JSON and repairs broken fields', () => {
    const d = applyRecord(emptyStats(), record());
    expect(sanitizeBattleStats(JSON.parse(JSON.stringify(d)))).toEqual(d);
    const broken = sanitizeBattleStats({ version: BATTLE_STATS_VERSION, total: { npc: { won: -3, lost: 'x' } } });
    expect(broken.total.npc).toEqual({ won: 0, lost: 0 });
    expect(sanitizeBattleStats({ version: 999 }).total.npc.won).toBe(0);
    expect(sanitizeBattleStats(null).byTeam).toEqual({});
  });

  it('ranks the largest values first and leaves zeros out', () => {
    const ranked = topBy({ a: 3, b: 0, c: 5, d: 3 }, (n) => n, 2);
    expect(ranked).toEqual([
      { key: 'c', value: 5 },
      { key: 'a', value: 3 },
    ]);
  });

  it('splits switched-out type combinations into single types', () => {
    expect(
      switchesByType({
        'Fire/Flying': { uses: 1, hits: 0, switches: 2 },
        Fire: { uses: 1, hits: 0, switches: 1 },
        Water: { uses: 1, hits: 0, switches: 0 },
      }),
    ).toEqual({ Fire: 3, Flying: 2 });
  });
});
