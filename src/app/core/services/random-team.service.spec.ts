import { TestBed } from '@angular/core/testing';
import {
  provideTranslateLoader,
  provideTranslateService,
  TranslateNoOpLoader,
} from '@ngx-translate/core';
import { speciesAbilities } from '../models/ability.model';
import { NATURE_IDS } from '../models/nature.model';
import { MOVES_PER_POKEMON } from '../models/team.model';
import { RandomTeamService } from './random-team.service';
import { TeamService } from './team.service';

/** Real dex data (public/assets/data, served by Karma). */
describe('RandomTeamService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) })],
    });
  });

  afterEach(() => localStorage.clear());

  it('rolls members with up to 4 moves, a species ability and a nature', async () => {
    const svc = TestBed.inject(RandomTeamService);
    for (let i = 0; i < 3; i++) {
      const team = await svc.roll();
      expect(team.length).toBe(6);
      for (const m of team) {
        expect(m.speciesId).not.toBe('');
        expect(m.moves.length).toBeGreaterThan(0);
        expect(m.moves.length).toBeLessThanOrEqual(MOVES_PER_POKEMON);
        expect(speciesAbilities(m.speciesId)).toContain(m.ability!);
        expect(NATURE_IDS).toContain(m.nature!);
      }
    }
  });

  it('the spec cannot override natures, abilities or the move count', async () => {
    const team = await TestBed.inject(RandomTeamService).roll(
      { randomNatures: false, rollAbilities: false, movesPerMon: 6 },
      2
    );
    for (const m of team) {
      expect(m.moves.length).toBeLessThanOrEqual(MOVES_PER_POKEMON);
      expect(m.ability).toBeDefined();
    }
  });

  it('ensureDefault seeds exactly one active random team on empty storage', async () => {
    const svc = TestBed.inject(RandomTeamService);
    const teams = TestBed.inject(TeamService);
    await Promise.all([svc.ensureDefault(), svc.ensureDefault()]);
    expect(teams.teams().length).toBe(1);
    const team = teams.teams()[0];
    expect(team.random).toBeTrue();
    expect(team.pokemon.length).toBe(6);
    expect(teams.activeTeamId()).toBe(team.id);
    expect(teams.activeIsRandom()).toBeTrue();
    expect(teams.activeReady()).toBeTrue();
    expect(svc.rolling()).toBeFalse();
  });

  it('ensureDefault leaves existing teams alone', async () => {
    const teams = TestBed.inject(TeamService);
    const id = teams.createTeam('Mein Team');
    await TestBed.inject(RandomTeamService).ensureDefault();
    expect(teams.teams().map((t) => t.id)).toEqual([id]);
    expect(teams.activeTeamId()).toBe(id);
  });

  it('reroll keeps the flag and skips ordinary teams', async () => {
    const svc = TestBed.inject(RandomTeamService);
    const teams = TestBed.inject(TeamService);
    const id = await svc.createRandomTeam();
    await svc.reroll(id);
    expect(teams.isRandom(id)).toBeTrue();
    expect(teams.team(id)!.pokemon.length).toBe(6);

    const own = teams.createTeam('Eigenes');
    await svc.reroll(own);
    expect(teams.team(own)!.pokemon).toEqual([]);
  });
});
