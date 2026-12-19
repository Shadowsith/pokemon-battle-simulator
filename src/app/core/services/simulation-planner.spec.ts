import { TestBed } from '@angular/core/testing';
import { TranslateNoOpLoader, provideTranslateLoader, provideTranslateService } from '@ngx-translate/core';
import { rulesetById } from '../cups/cup-registry';
import type { CupDex } from '../cups/cup-ruleset';
import type { SpeciesInfo, TeamPokemon } from '../models/team.model';
import type { RunMon } from '../models/trainer-run.model';
import { defaultSimulationSetup } from '../simulator/simulation-setup';
import { SimulationPlannerService, cupEntry, tournamentPath } from './simulation-planner.service';
import { TeamService } from './team.service';

function team(n: number, strength: number): { id: string; team: RunMon[] } {
  return { id: `npc${n}`, team: [{ speciesNum: strength, speciesId: '', name: '', types: ['Normal'], moves: ['tackle'] }] };
}

describe('tournamentPath', () => {
  it('meets one opponent per round', () => {
    for (const size of [4, 8, 16]) {
      const npcs = Array.from({ length: size - 1 }, (_, i) => team(i, i + 1));
      const path = tournamentPath(npcs, (t) => t[0].speciesNum);
      expect(path.length).toBe(Math.log2(size));
      const ids = new Set(path.map((o) => o.team));
      expect(ids.size).toBe(path.length); // never the same NPC twice
    }
  });
});

describe('cupEntry', () => {
  const mk = (num: number): TeamPokemon => ({
    speciesNum: num,
    speciesId: `s${num}`,
    name: `s${num}`,
    types: ['Normal'],
    moves: ['tackle'],
  });
  const species = (num: number): SpeciesInfo => ({
    num,
    id: `s${num}`,
    name: `s${num}`,
    types: ['Normal'],
    fullyEvolved: true,
    legendary: num >= 100,
    evoStage: 2,
    evos: [],
  });
  const dex: CupDex = { species, naturalMoves: () => new Set(['tackle']) };

  it('takes the first members that are allowed together', () => {
    // Experts Cup: at most one legendary (dex >= 100 in this fake dex).
    const experts = rulesetById('experts')!;
    const entry = cupEntry(experts, [mk(100), mk(101), mk(1), mk(2)], 3, dex);
    expect(entry?.map((m) => m.speciesNum)).toEqual([100, 1, 2]);
    expect(cupEntry(experts, [mk(100), mk(101), mk(1)], 3, dex)).toBeNull();
  });

  it('returns null when the team is too small', () => {
    expect(cupEntry(rulesetById('experts')!, [mk(1)], 3, dex)).toBeNull();
  });
});

describe('SimulationPlannerService', () => {
  let planner: SimulationPlannerService;
  let teams: TeamService;

  beforeEach(() => {
    localStorage.removeItem('pbs.teams');
    TestBed.configureTestingModule({
      providers: [provideTranslateService({ loader: provideTranslateLoader(TranslateNoOpLoader) })],
    });
    planner = TestBed.inject(SimulationPlannerService);
    teams = TestBed.inject(TeamService);
  });

  it('reports a missing team and a team without moves', () => {
    expect(planner.problems(defaultSimulationSetup('missing'), null).map((p) => 'key' in p && p.key)).toEqual([
      'simulator.problem.noPlayerTeam',
    ]);
    const id = teams.createTeam('Leer');
    const setup = { ...defaultSimulationSetup(id), opponentTeamId: id };
    const keys = planner.problems(setup, null).map((p) => ('key' in p ? p.key : ''));
    expect(keys).toContain('simulator.problem.playerMoves');
  });

  it('plays opponents built in the simulator editor', async () => {
    const id = teams.createTeam('A');
    teams.addPokemon(id, { num: 6, id: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'] });
    teams.setMove(id, 0, 0, 'flamethrower');
    const setup = defaultSimulationSetup(id);
    setup.source = 'custom';
    setup.format = 'singles';
    setup.custom = {
      ...setup.custom,
      mode: 'team',
      opponentCount: 1,
      team: [{ speciesNum: 9, speciesId: 'blastoise', name: 'Turtok', types: ['Water'], moves: [] }],
    };
    expect(planner.problems(setup, null).map((p) => ('key' in p ? p.key : ''))).toContain(
      'simulator.problem.opponentMoves',
    );

    setup.custom.team[0].moves = ['surf'];
    expect(planner.problems(setup, null)).toEqual([]);
    expect(planner.formatOf(setup)).toBe('singles');

    const { plan, summary } = await planner.prepare(setup, 'seed');
    expect(summary.modeKey).toBe('simulator.mode.custom');
    expect(plan.variants.length).toBe(1);
    expect(plan.variants[0].fights[0].team.map((m) => m.speciesNum)).toEqual([9]);
  });

  it('builds a gym plan with every leader as a fight', async () => {
    const id = teams.createTeam('A');
    teams.addPokemon(id, { num: 6, id: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'] });
    teams.setMove(id, 0, 0, 'flamethrower');
    const setup = defaultSimulationSetup(id);
    setup.source = 'challenge';
    setup.challenge.kind = 'gyms';
    setup.challenge.regionId = 'kanto';
    setup.runs = 10;
    expect(planner.problems(setup, null)).toEqual([]);
    const { plan, summary } = await planner.prepare(setup, 'seed');
    const region = planner.regions('gyms').find((r) => r.id === 'kanto')!;
    expect(plan.variants.length).toBe(1);
    expect(plan.variants[0].fights.length).toBe(region.members.length);
    expect(plan.variants[0].player[0].moves).toEqual(['flamethrower']);
    expect(summary.stageLabels.length).toBe(region.members.length);
    expect(summary.modeKey).toBe('simulator.mode.gyms');
  });

  it('appends the champion to a Top-Vier plan, one variant per Kalos candidate', async () => {
    const id = teams.createTeam('A');
    teams.addPokemon(id, { num: 6, id: 'charizard', name: 'Glurak', types: ['Fire', 'Flying'] });
    teams.setMove(id, 0, 0, 'flamethrower');
    const setup = defaultSimulationSetup(id);
    setup.source = 'challenge';
    setup.challenge.kind = 'elite-four';
    setup.challenge.regionId = 'sinnoh';
    setup.runs = 10;
    const plain = await planner.prepare(setup, 'seed');
    expect(plain.plan.variants[0].fights.length).toBe(4);

    setup.challenge.champion = true;
    const withChamp = await planner.prepare(setup, 'seed');
    expect(withChamp.plan.variants.length).toBe(1);
    expect(withChamp.plan.variants[0].fights.length).toBe(5);
    expect(withChamp.summary.stageLabels[4]).toBe('Cynthia');

    setup.challenge.regionId = 'kalos';
    const kalos = await planner.prepare(setup, 'seed');
    expect(kalos.plan.variants.length).toBe(6);
    expect(kalos.summary.stageLabels[4]).toBe('Kalem / Serena');
  });
});
