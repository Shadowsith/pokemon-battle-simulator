import { TestBed } from '@angular/core/testing';
import { GYM_REGIONS } from '../models/gym-leader.model';
import { CLASSIC_RUN_RULES } from '../models/run-recovery-rules.model';
import type { SimSummary } from '../simulator/simulation-file';
import type { SimPlan } from '../simulator/simulation.model';
import { SIM_WORKER_FACTORY, SimulationService } from './simulation.service';

const KANTO = GYM_REGIONS.find((r) => r.id === 'kanto')!;

function plan(): SimPlan {
  return {
    format: 'singles',
    variants: [{ player: KANTO.members[7].team, fights: [{ name: 'Rocko', team: KANTO.members[0].team }] }],
    rules: { recovery: CLASSIC_RUN_RULES, playerBag: null, maxItemUses: 0 },
    seed: 'svc',
    turnLimit: 300,
  };
}

function summary(runs: number): SimSummary {
  return {
    modeKey: 'simulator.mode.team',
    title: 'Rocko',
    playerTeamName: 'Giovanni',
    playerTeam: [],
    stageLabels: ['Rocko'],
    format: 'singles',
    runs,
    variants: 1,
    seed: 'svc',
  };
}

describe('SimulationService (in-page fallback)', () => {
  let svc: SimulationService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: SIM_WORKER_FACTORY, useValue: () => null }] });
    svc = TestBed.inject(SimulationService);
  });

  it('plays every run and publishes the result', async () => {
    await svc.start(plan(), summary(12));
    expect(svc.status()).toBe('done');
    expect(svc.done()).toBe(12);
    expect(svc.progress()).toBe(1);
    const r = svc.result()!;
    expect(r.stats.runs).toBe(12);
    expect(r.stats.outcomes.length).toBe(12);
    expect(r.cancelled).toBeFalse();
    expect(r.summary.title).toBe('Rocko');
  });

  it('keeps the finished runs when cancelled', async () => {
    const running = svc.start(plan(), summary(10_000));
    expect(svc.running()).toBeTrue();
    await new Promise((r) => setTimeout(r, 50));
    svc.cancel();
    await running;
    expect(svc.status()).toBe('cancelled');
    expect(svc.result()!.cancelled).toBeTrue();
    expect(svc.result()!.stats.runs).toBeLessThan(10_000);
  });
});
