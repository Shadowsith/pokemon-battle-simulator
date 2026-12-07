import { TestBed } from '@angular/core/testing';
import { defaultCupConfig } from '../cups/cup-config';
import { rulesetById } from '../cups/cup-registry';
import type { CupStage } from '../cups/cup-run';
import type { TeamPokemon } from '../models/team.model';
import { CupRunService } from './cup-run.service';
import { DEFAULT_RUN_OPTIONS } from '../models/run-options.model';

/** Options that keep spent PP (the specs assert the carried PP). */
const CARRY_PP = { ...DEFAULT_RUN_OPTIONS, refreshPp: false };
import type { RunCarry } from './run-progress.service';

const stage = (i: number): CupStage => ({
  trainerId: 'red',
  name: `Trainer ${i}`,
  title: '',
  team: [
    {
      speciesNum: 172,
      speciesId: 'pichu',
      name: 'Pichu',
      types: ['Electric'],
      moves: ['thunderbolt'],
      item: null,
    },
  ],
  label: { key: 'cups.stage.fight', params: { n: i + 1, count: 3 } },
  champion: i === 2,
  strength: 500,
});

const entry: TeamPokemon[] = [
  {
    speciesNum: 1,
    speciesId: 'bulbasaur',
    name: 'Bisasam',
    types: ['Grass', 'Poison'],
    moves: ['tackle'],
  },
];

const carry = (): RunCarry => ({
  status: [{ major: 'psn', toxicTurns: 0, sleepTurns: 0 }],
  pp: { '0:tackle': 3 },
});

function fresh(): CupRunService {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({});
  return TestBed.inject(CupRunService);
}

describe('CupRunService', () => {
  const config = { ...defaultCupConfig(rulesetById('junior')!), teamSize: 1, stageCount: 3 };

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('starts at the first stage and fights with the chosen entry', () => {
    const svc = fresh();
    svc.startRun(config, [0, 1, 2].map(stage), entry);
    expect(svc.currentMember()?.name).toBe('Trainer 0');
    expect(svc.entryTeam()?.map((m) => m.name)).toEqual(['Bisasam']);
    expect(svc.route).toBe('/cups');
  });

  it('wins after the last stage and loses to the trainer who beat you', () => {
    const svc = fresh();
    svc.startRun(config, [0, 1, 2].map(stage), entry, CARRY_PP);
    svc.recordOutcome(true, carry());
    expect(svc.run()?.carry?.pp['0:tackle']).toBe(3);
    svc.recordOutcome(false, null);
    expect(svc.run()?.status).toBe('lost');
    expect(svc.run()?.lostTo).toBe('Trainer 1');

    svc.startRun(config, [0, 1, 2].map(stage), entry);
    for (let i = 0; i < 3; i++) svc.recordOutcome(true, carry());
    expect(svc.run()?.status).toBe('won');
  });

  it('resumes after a reload, entry included', () => {
    fresh().startRun(config, [0, 1, 2].map(stage), entry);
    const svc = fresh();
    expect(svc.ruleset()?.id).toBe('junior');
    expect(svc.run()?.stages.length).toBe(3);
    expect(svc.entryTeam()?.[0].speciesId).toBe('bulbasaur');
  });

  it('drops a stored run whose ruleset version changed or is unknown', () => {
    fresh().startRun(config, [0, 1, 2].map(stage), entry);
    const raw = JSON.parse(localStorage.getItem('pbs.cupRun')!);
    localStorage.setItem('pbs.cupRun', JSON.stringify({ ...raw, rulesetVersion: 99 }));
    expect(fresh().run()).toBeNull();
    localStorage.setItem(
      'pbs.cupRun',
      JSON.stringify({ ...raw, config: { ...raw.config, rulesetId: 'nope' } })
    );
    expect(fresh().run()).toBeNull();
  });

  it('keeps its run apart from the other challenge modes', () => {
    const svc = fresh();
    svc.startRun(config, [0, 1, 2].map(stage), entry);
    expect(localStorage.getItem('pbs.gymRun')).toBeNull();
    expect(localStorage.getItem('pbs.cupRun')).not.toBeNull();
  });
});
