import { TestBed } from '@angular/core/testing';
import { MinigameScoreService, sanitizeMinigameScores } from './minigame-score.service';

describe('MinigameScoreService', () => {
  beforeEach(() => {
    localStorage.removeItem('pbs.minigameScores');
    localStorage.removeItem('pbs.minigamePrefs');
  });

  it('keeps only the best score but counts every play and win', () => {
    const svc = TestBed.inject(MinigameScoreService);
    expect(svc.submit('dynamo', 1200, 25, false)).toBeTrue();
    expect(svc.submit('dynamo', 900, 100, true)).toBeFalse();
    const r = svc.record('dynamo')!;
    expect(r.best).toBe(1200);
    expect(r.species).toBe(25);
    expect(r.plays).toBe(2);
    expect(r.wins).toBe(1);
    expect(JSON.parse(localStorage.getItem('pbs.minigameScores')!).dynamo.best).toBe(1200);
  });

  it('a first round with 0 points is no new record', () => {
    const svc = TestBed.inject(MinigameScoreService);
    expect(svc.submit('harden', 0, 11, false)).toBeFalse();
  });

  it('sanitize drops unknown games and fixes bad fields', () => {
    const s = sanitizeMinigameScores({ nope: { best: 5 }, harden: { best: -3, species: 9999, plays: 'x' } });
    expect(Object.keys(s)).toEqual(['harden']);
    expect(s['harden'].best).toBe(0);
    expect(s['harden'].species).toBe(11);
    expect(s['harden'].plays).toBe(0);
  });

  it('remembers difficulty and species, ignoring invalid stored values', () => {
    localStorage.setItem('pbs.minigamePrefs', JSON.stringify({ difficulty: 'ultra', species: { dynamo: 1 } }));
    const svc = TestBed.inject(MinigameScoreService);
    expect(svc.prefs().difficulty).toBe('normal');
    expect(svc.prefs().species['dynamo']).toBeUndefined();
    svc.setDifficulty('hard');
    svc.setSpecies('dynamo', 25);
    expect(JSON.parse(localStorage.getItem('pbs.minigamePrefs')!)).toEqual({ difficulty: 'hard', species: { dynamo: 25 } });
  });
});
