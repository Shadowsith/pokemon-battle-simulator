import { TestBed } from '@angular/core/testing';
import { emptyTally } from '../stats/battle-stats.model';
import { BattleStatsService } from './battle-stats.service';

describe('BattleStatsService', () => {
  beforeEach(() => localStorage.removeItem('pbs.battleStats'));
  afterEach(() => localStorage.removeItem('pbs.battleStats'));

  const fresh = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(BattleStatsService);
  };

  it('persists battles and runs across instances', () => {
    const svc = fresh();
    svc.recordBattle({ kind: 'pvp', won: true, team: null, challenge: null, tally: emptyTally() });
    svc.recordRunStatus('cup:junior', 'won');
    svc.recordRunStatus('cup:junior', 'active'); // a run still going is not counted
    const again = fresh();
    expect(again.data().total.pvp).toEqual({ won: 1, lost: 0 });
    expect(again.data().runs['cup:junior']).toEqual({ won: 1, lost: 0 });
  });

  it('resets everything', () => {
    const svc = fresh();
    svc.recordRun('gyms', false);
    svc.reset();
    expect(svc.data().runs).toEqual({});
    expect(fresh().data().runs).toEqual({});
  });
});
